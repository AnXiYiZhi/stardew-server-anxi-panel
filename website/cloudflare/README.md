# 官网与反馈中心

这里包含根路径官网、反馈后台、GitHub Release 通知和 QQ 回调的源码。静态页面位于 [website/docs/](website/docs/)，Worker 入口为 [src/worker.mjs](src/worker.mjs)。[GitHub Pages](../README.md) 单独构建。

## 本地验证

在本目录使用 Node.js 22.13 或更新版本和 npm。两个锁文件分别对应 Worker 工具链与 VitePress。

```sh
npm ci
npm --prefix website ci
npm test
npm run bundle
```

测试用 Miniflare 启动隔离的 Worker 和 SQLite Durable Object，模拟外部请求。打包先构建静态站，再调用 `cf build`。只检查文档时可运行 `npm run build`。要预览反馈接口，首次运行 `npm run setup:local` 生成本地专用凭据，再运行 `npm start`。本地凭据文件已忽略，不能用作生产配置。

## 构建和发布边界

- [cloudflare.config.ts](cloudflare.config.ts) 提供示例身份、静态资源绑定、SQLite 对象和定时任务。[wrangler.config.ts](wrangler.config.ts) 指定静态目录。模板不配置账号或正式域名。发布前由维护者核对目标 Worker 名称、域名和已有对象命名空间。已有服务要沿用原有的 `FeedbackHub` 存储以及 `GUARD`、`ADMIN_HASH` 两项保密绑定。
- `SITE_ORIGIN` 控制 Markdown 和问答索引的公开来源，`SITE_BASE` 默认使用根路径。仅在需要公开社群入口时同时提供 `SITE_GROUP_NUMBER` 和 `SITE_GROUP_LINK`，它们会出现在浏览器和公开索引中。未提供时保留反馈中心入口。
- 更新版本时同步首页、更新日志、安装说明、`website/installer.json` 和正式 Release 的 `run.sh`。构建会核对脚本摘要、脚本换行和文档版本。
- `scripts/github-releases.mjs` 是单独运行的维护工具。它需要 GitHub CLI、`FEEDBACK_ORIGIN` 指定的 HTTPS 站点源和 `FEEDBACK_SECRET_FILE` 指向的仓库外私密文件。注册会写 GitHub Webhook，手动同步会向反馈服务发送请求。日常测试和构建均不执行这些操作。

## 恢复范围

Git 仓库可重新构建页面和程序。反馈记录、管理员状态、通知队列与 QQ 绑定由 Durable Object 保存。恢复已有站点前应先核对持久数据、原有保密绑定、路由和回调设置。创建新的空对象不会带回原站数据。请勿提交运行数据、用户反馈、群链接、凭据或本机部署配置。
