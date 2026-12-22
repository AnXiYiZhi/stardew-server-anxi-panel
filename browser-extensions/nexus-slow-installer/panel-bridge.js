(() => {
  const PANEL_SOURCE = "ANXI_PANEL_NEXUS_INSTALL";
  const EXTENSION_SOURCE = "ANXI_NEXUS_INSTALLER";
  const panelPostFlights = createSingleflightRegistry();
  let config = DEFAULT_CONFIG;
  let allowed = false;
  let initError = "";
  let registeredInstanceId = "";
  let registration = 0;

  function sameOriginAsPanel(panelBaseUrl) {
    try {
      const panelUrl = new URL(normalizePanelBaseUrl(panelBaseUrl));
      const pageUrl = new URL(window.location.href);
      return panelUrl.origin === pageUrl.origin;
    } catch {
      return false;
    }
  }

  function panelRemoteInstallEndpoint(instanceId) {
    const resolvedInstanceId = encodeURIComponent(instanceId || DEFAULT_CONFIG.instanceId);
    return `/api/instances/${resolvedInstanceId}/mods/remote/install`;
  }

  async function verifyPanelPage() {
    const response = await fetch("/api/auth/me", {
      method: "GET",
      credentials: "include",
      headers: {
        "X-Anxi-Nexus-Installer": "0.1.9"
      }
    });
    if (!response.ok) {
      throw new Error(`panel auth check returned HTTP ${response.status}`);
    }
    const body = await response.json();
    if (!body || !body.user || typeof body.user.username !== "string") {
      throw new Error("current page did not return a panel user");
    }
    return body.user;
  }

  async function registerCurrentPanel(instanceId) {
    await verifyPanelPage();
    const response = await chrome.runtime.sendMessage({
      type: "REGISTER_PANEL",
      panelBaseUrl: window.location.origin,
      instanceId: instanceId || DEFAULT_CONFIG.instanceId
    });
    if (!response || !response.ok) {
      throw new Error(response && response.error ? response.error : "extension did not save panel address");
    }
    return response.config || null;
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw new Error(`panel request timed out after ${Math.round(timeoutMs / 1000)} seconds`);
      }
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  function panelPostFlightKey(payload, url) {
    const requestId = String((payload && payload.requestId) || "").trim();
    if (requestId) {
      return JSON.stringify([payload.panelBaseUrl, payload.instanceId, requestId]);
    }
    const instanceId = String((payload && payload.instanceId) || DEFAULT_CONFIG.instanceId || "stardew");
    const mod = payload && payload.mod ? payload.mod : {};
    const modId = Number(mod.modId || 0);
    const fileId = Number(payload && payload.fileId ? payload.fileId : 0);
    if (modId > 0 && fileId > 0) {
      return `${instanceId}:mod:${modId}:file:${fileId}`;
    }
    try {
      const parsed = new URL(url);
      return `${instanceId}:url:${parsed.hostname.toLowerCase()}${parsed.pathname}`;
    } catch {
      return `${instanceId}:url:${String(url || "").split("?")[0]}`;
    }
  }

  async function postRemoteInstallFromPanel(payload) {
    if (!registeredInstanceId || payload?.panelBaseUrl !== window.location.origin ||
        payload.instanceId !== registeredInstanceId) {
      throw new Error("面板或世界已切换，已阻止提交，请返回发起安装的页面");
    }
    const url = String((payload && payload.url) || "").trim();
    if (!isNexusArchiveDownloadUrl(url)) {
      throw new Error("missing Nexus CDN ZIP download url");
    }
    const requestId = String((payload && payload.requestId) || "").trim();
    const flight = panelPostFlights.run(panelPostFlightKey(payload || {}, url), async () => {
      const headers = {
        "Content-Type": "application/json",
        "X-Anxi-Nexus-Installer": "0.1.9"
      };
      if (requestId) {
        headers["Idempotency-Key"] = requestId;
      }
      const response = await fetchWithTimeout(panelRemoteInstallEndpoint(payload && payload.instanceId), {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          url,
          mod: payload && payload.mod ? payload.mod : undefined,
          expectedVersion: normalizeNexusExpectedVersion(payload && payload.expectedVersion),
          nexusFileId: Number(payload && payload.fileId ? payload.fileId : 0),
          replaceUniqueId: payload && payload.operation === "update"
            ? String(payload.replaceUniqueId || "").trim()
            : undefined
        })
      }, 30000);

      let body = null;
      const text = await response.text();
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = { raw: text };
        }
      }

      if (!response.ok) {
        const message = body && body.error && body.error.message
          ? body.error.message
          : `panel returned HTTP ${response.status}`;
        const code = body && body.error && body.error.code ? ` (${body.error.code})` : "";
        throw new Error(`${message}${code}`);
      }

      return body || {};
    });
    return await flight.promise;
  }

  async function sendToBackground(type, data) {
    if (type === "PING") {
      const current = ++registration;
      registeredInstanceId = "";
      const instanceId = data.instanceId || data.payload?.instanceId || DEFAULT_CONFIG.instanceId;
      const nextConfig = await registerCurrentPanel(instanceId);
      if (current !== registration || nextConfig?.instanceId !== instanceId ||
          nextConfig.panelBaseUrl !== window.location.origin) {
        throw new Error("面板或世界已切换，请重新检测扩展");
      }
      config = { ...DEFAULT_CONFIG, ...nextConfig };
      registeredInstanceId = instanceId;
      allowed = true;
      initError = "";
      return { ok: true, config };
    }
    if (["START_BATCH_INSTALL", "GET_BATCH_STATUS", "CLEAR_STATE"].includes(type)) {
      const instanceId = data.instanceId || data.payload?.instanceId;
      if (!registeredInstanceId && instanceId) await sendToBackground("PING", { instanceId });
      if (!instanceId || instanceId !== registeredInstanceId) {
        throw new Error("面板世界与安装批次不一致，请重新检测扩展");
      }
      const scope = { panelBaseUrl: window.location.origin, instanceId };
      if (type === "START_BATCH_INSTALL") {
        return chrome.runtime.sendMessage({ type, payload: { ...data.payload, ...scope } });
      }
      return chrome.runtime.sendMessage({ type, batchId: data.batchId || "", ...scope });
    }
    return { ok: false, error: "unsupported_message" };
  }

  async function init() {
    try {
      const configResponse = await chrome.runtime.sendMessage({ type: "GET_CONFIG" });
      config = configResponse && configResponse.config ? configResponse.config : DEFAULT_CONFIG;
      allowed = sameOriginAsPanel(config.panelBaseUrl);
      if (!allowed) {
        initError = `panel origin mismatch: page=${window.location.origin}, extension=${normalizePanelBaseUrl(config.panelBaseUrl)}`;
      }
    } catch (error) {
      initError = error && error.message ? error.message : String(error);
    }

    window.addEventListener("message", (event) => {
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const data = event.data || {};
      if (data.source !== PANEL_SOURCE || !data.type || !data.requestId) {
        return;
      }
      const forward = () => {
        void sendToBackground(data.type, data)
          .then((response) => {
            window.postMessage({
              source: EXTENSION_SOURCE,
              type: `${data.type}_RESULT`,
              requestId: data.requestId,
              ok: Boolean(response && response.ok),
              batch: response && response.batch,
              config: response && response.config,
              state: response && response.state,
              error: response && response.error ? response.error : ""
            }, window.location.origin);
          })
          .catch((error) => {
            window.postMessage({
              source: EXTENSION_SOURCE,
              type: `${data.type}_RESULT`,
              requestId: data.requestId,
              ok: false,
              error: error && error.message ? error.message : String(error)
            }, window.location.origin);
          });
      };

      if (data.type === "PING") {
        forward();
        return;
      }

      if (!allowed) {
        window.postMessage({
          source: EXTENSION_SOURCE,
          type: `${data.type}_RESULT`,
          requestId: data.requestId,
          ok: false,
          error: initError || "panel bridge is not allowed on this page"
        }, window.location.origin);
        return;
      }

      forward();
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!allowed) {
        if (message && message.type === "PANEL_REMOTE_INSTALL") {
          sendResponse({ ok: false, error: initError || "panel bridge is not allowed on this page" });
        }
        return false;
      }
      if (message && message.type === "PANEL_REMOTE_INSTALL") {
        void postRemoteInstallFromPanel(message.payload || {})
          .then((result) => sendResponse({ ok: true, result }))
          .catch((error) => sendResponse({
            ok: false,
            error: error && error.message ? error.message : String(error)
          }));
        return true;
      }
      if (message?.type === "BATCH_STATUS_UPDATE" && registeredInstanceId &&
          message.batch?.instanceId === registeredInstanceId && message.batch.panelBaseUrl === window.location.origin) {
        window.postMessage({
          source: EXTENSION_SOURCE,
          type: "BATCH_STATUS_UPDATE",
          batch: message.batch || null
        }, window.location.origin);
      }
      return false;
    });

    window.postMessage({
      source: EXTENSION_SOURCE,
      type: "BRIDGE_READY",
      ok: allowed,
      error: initError
    }, window.location.origin);
  }

  void init();
})();
