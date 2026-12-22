# Stardew Anxi Nexus Installer 0.1.9

## 更新扩展与多世界安装

1. 在面板下载当前扩展包并解压到原扩展目录，在 Chrome 或 Edge 的扩展管理页点“重新加载”。首次安装可直接加载已解压的目录。
2. 刷新面板与 Nexus 页面，在目标世界的 Mod 页面重新检测扩展。旧版本缺少世界绑定信息，不能继续发起新的批量安装。
3. 批量安装固定使用发起时的面板来源、标签页和世界。请保留该标签页。另开标签页管理其它世界不会改变已创建批次的目标。
4. 如果原页已切换世界或扩展提示目标冲突，先回到原世界核对任务记录。只重新发起还未提交的项目，避免重复安装。

## 早期单文件测试流程（NEXUS-EXT-3）

1. 面板和 Nexus 需要在同一个浏览器里提前登录，面板用户必须是管理员，服务器需要停服。
2. 在面板 Mods 下载页点击 Nexus 搜索结果的“一键安装”，页面会同页跳转到 Nexus Mod 文件页并带上 `anxi_auto=1`。
3. 扩展会自动进入下载流程，获取 `supporter-files.nexus-cdn.com/*.zip` 临时链接后，右下角只保留“提交到面板”按钮。
4. 点击提交后，扩展调用面板现有 `POST /api/instances/:id/mods/remote/install` 接口创建任务，并立刻跳回 `/instances/:id/jobs?jobId=...` 查看任务日志。

默认面板地址现在是 `http://127.0.0.1:5173`，正式部署或本机后端端口不同时，请在扩展弹窗里改成实际面板地址。

## 扩展说明

本目录是一个可手动加载的 Chrome / Edge Manifest V3 扩展，用来测试免费 Nexus 用户的“慢速下载 -> 面板远程安装”链路。

## 它做什么

1. 在 `nexusmods.com` 的 Mod 文件下载页识别 `file_id`。
2. 可自动点击 `Slow download`。
3. 等浏览器开始下载 `supporter-files.nexus-cdn.com/*.zip?...`。
4. 取消浏览器本地下载。
5. 把临时 ZIP 链接提交给面板已有接口：

```text
POST /api/instances/:id/mods/remote/install
```

请求体：

```json
{
  "url": "https://supporter-files.nexus-cdn.com/....zip?...",
  "mod": {
    "modId": 1348,
    "name": "",
    "version": "2.9.1",
    "nexusUrl": "https://www.nexusmods.com/stardewvalley/mods/1348?tab=files&file_id=145986"
  },
  "expectedVersion": "2.9.1",
  "nexusFileId": 145986,
  "replaceUniqueId": "Pathoschild.ContentPatcher"
}
```

`replaceUniqueId` 只在管理员从已安装列表发起一键更新时出现；普通一键安装会省略该字段。更新模式下 `mod.modId`、`expectedVersion` 和 `nexusFileId` 都必须存在且有效，面板不会把缺少精确 Nexus 目标的请求降级成覆盖安装。

扩展同时发送当前安装动作的稳定请求标识：

```http
Idempotency-Key: <requestId>
X-Anxi-Nexus-Installer: 0.1.8
```

同一次捕获产生的自动提交、手动提交、下载事件和页面重新注入会复用同一个 `requestId`。面板如果已经为该标识创建任务，会返回原 `jobId`，不会再启动第二个安装任务；重新选择文件或开始新的安装动作会生成新标识。

## 安装测试

1. 打开 Chrome / Edge 的扩展管理页。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择本目录：`browser-extensions/nexus-slow-installer`。
5. 点扩展图标，填写：
   - 面板地址，例如 `https://panel.example.com` 或 `http://127.0.0.1:8080`
   - 实例 ID，默认 `stardew`
6. 在同一个浏览器里登录面板管理员账号。
7. 确认服务器处于停止状态。
8. 在同一个浏览器里登录 Nexus。
9. 打开 Nexus 的文件下载页，扩展会开始捕获并尝试点击 `Slow download`。

## 注意事项

- 第一版复用面板的登录 Cookie。面板 session 是 HttpOnly Cookie，扩展通过 `credentials: "include"` 发请求；如果云端部署的浏览器策略导致 Cookie 没有带上，会看到 401/403。产品化时建议新增扩展专用 token 接口。
- 扩展只把完整 CDN 链接发给面板，不把完整链接写入状态；状态里会脱敏 `md5/expires/user_id/key`。
- 面板后端仍负责校验 ZIP、解压和导入 Mod。扩展不直接写服务器文件。
- 当前 manifest 为了测试云端/本地面板地址，临时使用了 `http://*/*` 和 `https://*/*` host 权限；正式发布前应收窄为用户配置的面板域名加 Nexus 域名。
# NEXUS-REQ-1

- Nexus 出现 “Additional files required” 弹窗时，扩展会自动点击弹窗里的 `Download` 按钮继续下载流程。
- 这个自动点击只在扩展已经开始捕获时启用，并且只匹配包含前置提示文案的弹窗容器，避免误点普通页面按钮。

# NEXUS-MODPAGE-DL-1 适配 Nexus 新版下载入口（0.1.1）

- Nexus 改版后，Mod 页头部的下载按钮从 `Manual download` 变成短标签 `Manual`（旁边是 `Vortex`，位于 `Download:` 下方），点击后对**有依赖的 Mod**会先弹出 `Download mod file` 模态框，框内才是真正的 `Manual download`；对**无依赖的 Mod**则可能直接进入下载。旧扩展只匹配 `Manual download` 文案，导致在 Mod 页报“未找到 Manual download 按钮”。
- 主路径改为**直接拼链接**：在 Mod 页先用 `findFileIdOnPage()` 从页面 DOM（仅限当前 Mod 的链接/`data-file-id`）恢复 `file_id`，直接走 `generateNexusDownloadUrl()` 拿临时 ZIP 链接，跳过点按钮和模态框。
- 兜底路径：Mod 页没有暴露 `file_id`（或直接生成失败）时，才回退到点击 `Manual`（短按钮）→ 等 `Download mod file` 模态框出现 → 点模态里的 `Manual download` 进入下载页；`findManualDownloadButton` 收紧为严格匹配 `manual download`，新增 `findShortManualButton` 匹配短 `Manual`，两步点击带 4 秒节流避免重复弹窗。
- 交付提醒：面板下载扩展接口会核对实例缓存 ZIP 与内置源码的 manifest 版本；版本不一致时会自动重新打包，无需手动删除缓存。

# NEXUS-MODPAGE-DL-2 Shadow DOM 与 data-tracking 匹配（0.1.2）

- 0.1.1 的按钮匹配仍按可见文案（`manual`/短 `Manual`）在 `document.querySelectorAll` 里找，Nexus 部分改版页面把下载控件渲染进 Web Component（shadow root），文案匹配也可能撞上无关按钮。
- 新增 `deepQueryAll()`，遍历 `document` 及所有打开的 shadow root 做选择器匹配；`findFileIdOnPage()`、`findManualDownloadControl()` 都改用它。
- 新增 `findManualDownloadControl()`：优先按 Nexus 自带的 `data-tracking*="Download"` 属性分类下载控件，用 `manual` 关键字排除 `vortex`/`mod manager`，再按控件是否已带 `file_id` 排序；找不到才回退到旧的文案匹配 `findManualDownloadButton`/`findShortManualButton` 逻辑（已从两步点击模型改为统一的“控件是否带 file_id”判断）。
- 新增 `openNexusFileList()` + `waitForFileIdOnPage()`：`file_id` 未就绪时主动点击/跳转到文件列表页，并轮询（含 `MutationObserver`）等待 Nexus 异步渲染出 `file_id`，超时 20 秒才回退到点击流程，避免旧版在文件列表尚未加载时误判"未找到"。
- 交付提醒同上：更新到 0.1.2 后，实例目录已有的 ZIP 缓存 manifest 版本仍是 `0.1.1`，会被后端版本感知逻辑判定为过期并自动重新打包，无需手动清缓存。

# NEXUS-EXT-IDEMPOTENCY-1 重复提交幂等（0.1.3）

- `START_CAPTURE` 为每次安装动作生成并持久化 `requestId`；同一已知 Mod/file 或同一批量项的活动 capture 在页面重新注入、扩展 service worker 重启或提交响应丢失后继续复用。选择同一 Mod 的另一个 `fileId` 会生成新标识；无法证明 fileId 相同的两个独立手动动作也不会合并。
- `background.js` 与 `panel-bridge.js` 使用只覆盖进行中请求的 singleflight。Promise 在异步 POST 启动前登记，成功或失败后立即释放；失败不会缓存五分钟，也不会阻止用户重试。
- 两条 POST 路径都发送 `Idempotency-Key`。面板在 SQLite 中把它与 `mod_remote_install + instance` 原子绑定，重复请求返回 `202 { jobId, deduped: true }`；因此扩展内存丢失也不会重复建任务。
- 提交网络失败时 capture 保持可重试，且沿用原 `requestId`；已经明确创建任务后开始新的安装动作才会轮换标识。

# NEXUS-EXT-LATEST-1 精确安装最新版本（0.1.5）

- 新面板批量目标携带 Nexus 当前元数据中的 `expectedVersion`；扩展把它拼到 Nexus 页面地址的 `anxi_version` 参数中并跨页面跳转保留。兼容旧 Panel：字段缺失时仍打开 Nexus，并从当前文件页版本标题补出目标；页面也无法确认版本时才失败。两种路径都不会修改带签名的 Nexus CDN ZIP 链接。
- 文件列表存在多个历史版本或隐藏重复 DOM 时，扩展只接受自身文件行文本精确匹配目标版本的 `file_id`。找不到目标版本时立即把批量项标成失败，不再退回第一个旧文件。
- 提交面板时独立发送 `expectedVersion` 和 `nexusFileId`。面板下载完成后、导入前读取 ZIP 内的 SMAPI `manifest.json`；没有任何 manifest 匹配目标版本就拒绝安装，因此旧包不会覆盖现有 Mod。

# NEXUS-EXT-MOD-UPDATE-1 已安装 Mod 一键更新（0.1.6）

- 已安装列表的管理员“一键更新”继续复用同一批量进度和 CDN 捕获链；更新目标额外携带 `operation=update` 与精确 `replaceUniqueId`，两条 POST 路径统一提交 `replaceUniqueId`，不会实现第二套表单或让扩展直接写服务器文件。
- 面板后台先完整下载 ZIP，并同时核对 Nexus 目标版本、SMAPI `UniqueID` 与单 Mod 包约束；全部通过后才备份旧目录、保留旧 `config.json`、换入新版。换入或安装时间持久化失败会恢复旧目录，已禁用的 Mod 更新后仍保持禁用。
- 聚合安装包、缺少独立 Nexus ID、服务器运行中、非管理员或扩展未连通时按钮不可用，并在入口说明原因；这些情况仍可使用“查看更新页”手动处理。

# NEXUS-EXT-BATCH-SEQUENTIAL-1 批量页面串行捕获（0.1.7）

- 真实 Chrome 的“本体 + 缺失前置”批次发现：并发打开多个 Nexus 后台页时，页面捕获状态可能交叉，使本体沿用前置的 `file_id`。面板的 manifest 版本校验会安全拒绝，但批次无法完成。
- 扩展现在只打开批次首项；其 CDN 链接成功提交给 Panel 后，才打开下一项。依赖的 `file_id`、版本和自动化参数不会进入本体页面，失败项也不会继续打开后续目标。
- 回归固定 Content Patcher `2.9.1/file_id=160463` 后再打开 Mod `4626` 的 `1.2.11` 页面，断言任一时刻只有一个活动捕获页，第二项 URL 不含前置的 `file_id`。

# NEXUS-EXT-LEGACY-SLOW-1 旧版文件页 ZIP 续接（0.1.8）

- 真实 Chrome 验证发现，部分旧 Nexus 文件会在扩展已锁定正确 `file_id` 后进入独立的免费慢速下载中间页；旧回退逻辑会再次寻找 `Manual download`，停在可见的 `Slow download` 按钮前。
- 内容脚本现在优先识别已出现的 `mod-file-download` 组件或 `Slow download` 控件，并直接复用扩展触发与下载事件捕获链，不再回到文件发现流程形成循环。
- 批次仍保持 0.1.7 的串行约束；这个续接只处理当前活动项，不改变版本、`file_id`、批次项或更新目标身份。远程安装的现有安全契约只接受 `.zip`；Nexus 返回 `.rar/.7z` 时不得把页面跳转或浏览器下载冒充 Panel 安装成功，也不得绕过后端格式校验。
