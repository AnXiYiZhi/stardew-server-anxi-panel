import { DurableObject } from 'cloudflare:workers'
import { Buffer } from 'node:buffer'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { FeedbackStore, categories, kinds, states, digest, sourcePattern } from './store.mjs'
import { handleQQ } from './qq.mjs'
import { serveHome } from './knowledge.mjs'
import { checkReleases, initialNotices, probePermission, publicNotifications, queueRelease } from './notify.mjs'
import { parseRelease, repository } from './releases.mjs'

const random = n => randomBytes(n).toString('hex')
const hmac = (guard, value) => createHmac('sha256', guard).update(value).digest('hex')
const json = (data, status = 200, extra = {}) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }
})
const fail = (error, status = 400) => json({ error }, status)
const success = { ok: true }
const unauthorized = () => fail('请登录管理后台。', 401)
const text = v => typeof v === 'string' ? v.trim() : ''
const validCode = c => typeof c === 'string' && /^[a-f0-9]{32}$/.test(c)
const validId = id => Number.isSafeInteger(id) && id > 0
const sessionSeconds = 12 * 3600

async function readBody(req, maxSize) {
  if (req.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') return
  if (!req.body || Number(req.headers.get('content-length')) > maxSize) return
  const reader = req.body.getReader()
  try {
    const parts = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxSize) { reader.cancel().catch(() => {}); return }
      parts.push(value)
    }
    return Buffer.concat(parts, size)
  } catch { return }
  finally { reader.releaseLock() }
}

function parseJSON(bytes) {
  try {
    const result = JSON.parse(bytes.toString('utf8'))
    if (result && typeof result === 'object' && !Array.isArray(result)) return result
  } catch { return }
}

async function stretch(guard, password, salt) {
  const key = await crypto.subtle.importKey('raw', Buffer.from(hmac(guard, password), 'hex'), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: Buffer.from(salt, 'hex')
  }, key, 256)
  return Buffer.from(bits).toString('hex')
}

async function vault(guard, data, decrypt = false) {
  const key = await crypto.subtle.importKey('raw', Buffer.from(hmac(guard, 'qq:secret:v1'), 'hex'), 'AES-GCM', false, ['encrypt', 'decrypt'])
  if (decrypt) {
    const bytes = Buffer.from(data, 'base64')
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12))
    return Buffer.from(plain).toString('utf8')
  }
  const iv = randomBytes(12)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(data))
  return Buffer.concat([iv, Buffer.from(encrypted)]).toString('base64')
}

export class FeedbackHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.store = new FeedbackStore(ctx.storage)
    if (!this.store.get('since')) this.store.tick()
    this.buckets = new Map()
  }

  daily(now) { this.store.tick(now) }

  async pollReleases(confirmVersion = '', active = () => true) {
    if (this.pollingReleases) return
    this.pollingReleases = true
    try {
      await checkReleases({
        read: () => this.qq(), write: q => this.setQQ(q),
        decrypt: secret => vault(this.env.GUARD, secret, true), active
      }, fetch, confirmVersion)
    } finally { this.pollingReleases = false }
  }

  limit(req, key, max) {
    // Short-lived, bounded counters. No IP addresses are written to storage.
    const now = Date.now()
    const id = hmac(this.env.GUARD, key + ':' + (req.headers.get('CF-Connecting-IP') || 'local'))
    let bucket = this.buckets.get(id)
    if (!bucket || bucket.expires <= now) {
      if (this.buckets.size >= 8192) this.buckets.delete(this.buckets.keys().next().value)
      bucket = { count: 0, expires: now + 60000 }
      this.buckets.set(id, bucket)
    }
    return ++bucket.count > max
  }

  async verify(password, record) {
    if (typeof password !== 'string' || !password || password.length > 128) return false
    const { salt, hash } = record ? JSON.parse(record) : { hash: this.env.ADMIN_HASH }
    const actual = salt ? await stretch(this.env.GUARD, password, salt) : hmac(this.env.GUARD, password)
    return timingSafeEqual(Buffer.from(hash), Buffer.from(actual)) && record === this.store.get('password')
  }

  sessions() {
    return JSON.parse(this.store.get('sessions') || '[]').filter(s => s.until > Date.now())
  }

  qq() { return JSON.parse(this.store.get('qq') || '{}') }
  setQQ(conf) { this.store.set('qq', JSON.stringify(conf)) }

  publicQQ(origin) {
    const q = this.qq()
    return { configured: !!q.secret, bound: !!q.groupId, appId: q.appId || '', stage: q.stage || 'stopped',
      callbackUrl: origin + '/api/qq/events', lastAt: q.lastAt || 0,
      notifications: publicNotifications(q),
      diagnostics: q.groupId ? null : q.diagnostics || null,
      bindCode: q.expiresAt > Date.now() ? q.bindCode : '', expiresAt: q.expiresAt || 0 }
  }

  async acceptRelease(req) {
    if (req.method !== 'POST') return fail('请求方式不正确。', 405)
    const signature = req.headers.get('X-Hub-Signature-256') || ''
    if (!/^sha256=[a-f0-9]{64}$/.test(signature)) return fail('签名无效。', 403)
    const raw = await readBody(req, 512 * 1024)
    if (!raw) return fail('请检查请求格式和内容长度。')
    const key = hmac(this.env.GUARD, 'anxipanel/github-release-webhook/v1/1276792179')
    if (!timingSafeEqual(Buffer.from(hmac(key, raw), 'hex'), Buffer.from(signature.slice(7), 'hex'))) {
      return fail('签名无效。', 403)
    }
    const body = parseJSON(raw)
    const repo = body?.repository
    if (repo?.id !== 1276792179 || repo.full_name !== repository || repo.private !== false) {
      return fail('仓库不匹配。', 403)
    }
    const event = req.headers.get('X-GitHub-Event')
    const sync = !event && req.headers.get('X-Anxi-Event') === 'sync' && body.action === 'sync'
    if (!sync && (event !== 'release' || !['published', 'released'].includes(body.action))) return json(success)
    const queued = queueRelease(this.qq(), parseRelease(body.release), sync ? 'sync' : 'webhook')
    if (queued) {
      this.setQQ(queued)
      // Acknowledge GitHub promptly. The durable queue survives a busy poll.
      if (sync) await this.pollReleases()
      else this.ctx.waitUntil(this.pollReleases())
    }
    return json(success)
  }

  async acceptQQ(req) {
    const conf = this.qq()
    if (!conf.secret) return fail('机器人尚未接入。', 503)
    // The encrypted credential has a fresh nonce on each connect. Reject callbacks
    // that raced a disconnect, a new binding code or a different configuration.
    const current = () => {
      const q = this.qq()
      return q.secret === conf.secret ? q : null
    }
    return handleQQ(req, {
      appId: conf.appId, appSecret: await vault(this.env.GUARD, conf.secret, true),
      groupId: conf.groupId, status: conf.stage, bindCode: conf.expiresAt > Date.now() ? conf.bindCode : '',
      onDiagnostic: (reason, event) => {
        const q = current()
        if (!q || q.groupId || q.bindCode !== conf.bindCode) return
        const at = Date.now()
        const prev = q.diagnostics
        // During binding, keep only a reason enum and time. Avoid replacing a useful
        // group diagnostic with chatter or unauthenticated retries.
        if (prev && at - prev.at < 30000 && (event === 'unknown' || reason === 'unrelated' ||
            (reason === 'mismatch' && (prev.reason === 'wrong_code' || prev.reason === 'expired')))) return
        if (prev?.reason === reason && prev.event === event && at - prev.at < 2000) return
        this.setQQ({ ...q, diagnostics: { at, reason, event } })
      },
      onBind: groupId => {
        const q = current()
        if (!q || q.groupId || !q.bindCode || q.bindCode !== conf.bindCode || q.expiresAt <= Date.now()) return false
        this.setQQ({ ...q, groupId, expiresAt: 0, bindCode: '', stage: 'ready', lastAt: Date.now(), diagnostics: null })
        return true
      },
      onStatus: stage => {
        const q = current()
        if (q && q.stage !== stage) this.setQQ({ ...q, stage })
      },
      onPermission: (allowed, at) => {
        const q = current()
        if (!q?.groupId || q.groupId !== conf.groupId || at < (q.probe?.permissionAt || 0)) return
        this.setQQ({ ...q, permission: allowed, probe: { permission: allowed ? 'allowed' : 'denied', permissionAt: at } })
      },
      onMessage: event => {
        const q = current()
        if (q?.groupId && q.groupId === conf.groupId) {
          this.store.addQQ(event)
          if (!q.lastAt || Date.now() - q.lastAt > 30000) this.setQQ({ ...q, lastAt: Date.now() })
        }
      }
    })
  }

  async fetch(req) {
    try { return await this.route(req) }
    catch { return fail('暂时无法处理请求，请稍后再试。', 500) }
  }

  async route(req) {
    const url = new URL(req.url)
    const path = url.pathname.slice('/api/'.length)
    const get = req.method === 'GET'
    if (get && path === 'health') return json(success)
    if (!this.env.GUARD || !this.env.ADMIN_HASH) return fail('服务配置未完成。', 503)
    if (path === 'github/releases') return this.acceptRelease(req)
    if (path === 'qq/events') return this.acceptQQ(req)
    if (!get && req.method !== 'POST') return fail('请求方式不正确。', 405)
    if (!get && req.headers.get('Origin') !== url.origin) return fail('请从本站提交。', 403)
    const max = { login: 10, 'admin/password': 10, feedback: 8, lookup: 30 }[path]
    if (typeof max === 'number' && this.limit(req, path, max)) return fail('操作过于频繁，请一分钟后再试。', 429)
    const body = get ? {} : parseJSON(await readBody(req, 16384))
    if (!body) return fail('请检查请求格式和内容长度。')
    if (!get && path === 'feedback') {
      const { code, category, kind } = body
      const title = text(body.title), description = text(body.description), from = text(body.from)
      if (!validCode(code) || !categories.includes(category) || !kinds.includes(kind) ||
        title.length < 2 || title.length > 80 || description.length < 5 || description.length > 1500 ||
        (from && !sourcePattern.test(from))) return fail('请检查分类、标题和详细说明。')
      this.store.addWeb({ title, description, category, kind, from, code })
      return json(success)
    }
    if (!get && path === 'lookup') {
      if (!validCode(body.code)) return fail('查询码格式不正确。')
      const issue = this.store.lookup(body.code)
      return issue ? json({ issue }) : fail('未找到这条反馈，请核对查询码。', 404)
    }

    const secure = url.protocol === 'https:'
    const name = secure ? '__Host-anxi' : 'anxi-local'
    const cookie = token => ({ 'Set-Cookie': name + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      (token ? sessionSeconds : 0) + (secure ? '; Secure' : '') })
    const token = (req.headers.get('Cookie') || '').split(/;\s*/).find(v => v.startsWith(name + '='))?.slice(name.length + 1)
    const hash = token && digest(token)
    const active = () => !!hash && this.sessions().some(s => s.hash === hash)
    if (get && path === 'session') return json({ loggedIn: active() })
    if (!get && path === 'login') {
      const record = this.store.get('password')
      if (!await this.verify(body.password, record) || this.store.get('password') !== record) return fail('管理口令不正确。', 401)
      const fresh = random(32)
      const sessions = this.sessions().filter(s => s.hash !== hash).slice(-4)
      sessions.push({ hash: digest(fresh), until: Date.now() + sessionSeconds * 1000 })
      this.store.set('sessions', JSON.stringify(sessions))
      return json(success, 200, cookie(fresh))
    }
    if (!get && path === 'logout') {
      if (active()) this.store.set('sessions', JSON.stringify(this.sessions().filter(s => s.hash !== hash)))
      return json(success, 200, cookie(''))
    }
    if (!path.startsWith('admin/')) return fail('接口不存在。', 404)
    if (!active()) return unauthorized()
    if (!get && path === 'admin/password') {
      if (text(body.password).length < 12 || body.password.length > 128 || body.password === body.current)
        return fail('请设置与当前口令不同的 12–128 位口令。')
      if (!await this.verify(body.current, this.store.get('password'))) return fail('当前口令不正确。')
      const salt = random(16)
      const next = await stretch(this.env.GUARD, body.password, salt)
      if (!active()) return unauthorized()
      this.ctx.storage.transactionSync(() => {
        this.store.set('password', JSON.stringify({ salt, hash: next }))
        this.store.set('sessions', '[]')
      })
      return json(success, 200, cookie(''))
    }
    if (get && path === 'admin/summary') return json({ ...this.store.summary(), qq: this.publicQQ(url.origin) })
    if (!get && path === 'admin/import-history') {
      const result = this.store.importHistory(body)
      return result.error ? fail(result.error) : json({ ok: true, ...result })
    }
    if (!get && path === 'admin/earlier') {
      if (!validId(body.at) || !validId(body.id)) return fail('请刷新列表后重试。')
      return json(this.store.page(body.at, body.id))
    }
    if (!get && path === 'admin/update') {
      if (!validId(body.id) || !states.includes(body.status) || typeof body.reply !== 'string' || body.reply.length > 1000)
        return fail('请检查处理状态和回复内容。')
      return this.store.update(body.id, body.status, body.reply.trim()) ? json(success) : fail('反馈不存在。', 404)
    }
    if (!get && path === 'admin/delete') {
      if (!validId(body.id)) return fail('请检查反馈编号。')
      return this.store.deleteIssue(body.id) ? json(success) : fail('反馈不存在。', 404)
    }
    if (!get && path === 'admin/report') {
      if (!['day', 'week'].includes(body.period)) return fail('请选择日报或周报。')
      return json({ report: this.store.report(body.period) })
    }
    if (path === 'admin/qq') {
      if (!get) {
        let q = this.qq()
        if (body.action === 'disconnect') this.setQQ({})
        else if (['enableReleases', 'disableReleases', 'probePermission', 'sendVersion', 'retryReleaseCheck'].includes(body.action)) {
          if (!q.groupId || !q.secret) return fail('请先绑定 QQ 群。')
          if (body.action === 'retryReleaseCheck') {
            if (!q.notices?.generation || !q.notices.checkError) return fail('没有待重试的版本检查。', 409)
            if (this.pollingReleases || this.limit(req, 'qq-admin-check', 6)) return fail('检查中或操作频繁，请稍后再试。', 429)
            // Retry the enabled cron, never accept a version, recipient or message from the caller.
            await this.pollReleases('', active)
            if (!active()) return unauthorized()
          } else if (body.action === 'sendVersion') {
            if (!q.notices?.generation || !q.notices.recent?.includes(body.version))
              return fail('请核对要发送的正式版本。', 409)
            if (q.notices.reserved?.includes(body.version)) return fail('该版本已提交给 QQ，不能重复发送。', 409)
            if (this.pollingReleases || this.limit(req, 'qq-current-version', 3)) return fail('检查中或操作频繁，请稍后再试。', 429)
            await this.pollReleases(body.version, active)
            if (!active()) return unauthorized()
            const state = this.qq().notices
            if (state?.generation !== q.notices.generation || state.lastVersion !== body.version)
              return fail('未确认发送结果，请刷新查看最近一次通知。', 409)
          } else if (body.action === 'disableReleases') {
            this.setQQ({ ...q, notices: { ...q.notices, generation: undefined, pending: undefined } })
          } else {
            if (this.limit(req, 'qq-admin-check', 6)) return fail('请稍后再试。', 429)
            const probing = body.action === 'probePermission'
            if (!probing && q.notices?.generation) return fail('正式版通知已经开启。', 409)
            let result
            try {
              result = probing
                ? await probePermission(q, secret => vault(this.env.GUARD, secret, true))
                : await initialNotices(random(16))
            } catch { return fail('暂时无法核对 GitHub 正式版本，通知未开启，请稍后重试。', 502) }
            const live = this.qq()
            if (!active()) return unauthorized()
            if (live.secret !== q.secret || live.groupId !== q.groupId ||
                JSON.stringify(live.notices) !== JSON.stringify(q.notices) ||
                live.probe?.permissionAt !== q.probe?.permissionAt) return fail('状态已变化，请刷新后重试。', 409)
            if (probing) {
              const known = ['allowed', 'denied'].includes(result.permission)
              this.setQQ({ ...live, permission: known ? result.permission === 'allowed' : undefined,
                probe: { ...result, permissionAt: Date.now() } })
            } else this.setQQ({ ...live, notices: { ...live.notices, ...result, checkError: false, checkFailure: undefined } })
          }
        } else {
          if (body.action === 'connect' && !q.secret) {
            if (!/^\d{5,24}$/.test(text(body.appId)) || typeof body.appSecret !== 'string' ||
              !/^[!-~]{12,256}$/.test(body.appSecret)) return fail('请检查机器人凭据。')
            const secret = await vault(this.env.GUARD, body.appSecret)
            if (!active()) return unauthorized()
            if (this.qq().secret) return fail('已配置机器人，请先解绑。')
            q = { appId: body.appId.trim(), secret, stage: 'connecting' }
          } else if (body.action !== 'renew' || !q.secret || q.groupId) return fail('当前无法执行此操作。')
          this.setQQ({ ...q, bindCode: '绑定-' + random(5), expiresAt: Date.now() + 600000, diagnostics: null })
        }
      }
      return json({ qq: this.publicQQ(url.origin) })
    }
    return fail('接口不存在。', 404)
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url)
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      url.protocol = 'https:'
      return Response.redirect(url.href, 308)
    }
    if (url.pathname.startsWith('/api/')) return ctx.exports.FeedbackHub.getByName('anxipanel').fetch(req)
    if (url.pathname === '/' && (req.method === 'GET' || req.method === 'HEAD')) return serveHome(req, env.ASSETS)
    return env.ASSETS.fetch(req)
  },
  async scheduled(event, env, ctx) {
    const hub = ctx.exports.FeedbackHub.getByName('anxipanel')
    if (event.cron === '0 18 * * *') await hub.daily(event.scheduledTime)
    else if (event.cron === '7,22,37,52 * * * *') await hub.pollReleases()
  }
}
