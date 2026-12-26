# AnxiPanel 的两个站点

| 站点 | 源码 | 在仓库根目录构建 | 发布目录 |
| --- | --- | --- | --- |
| [GitHub Pages](https://anxiyizhi.github.io/stardew-server-anxi-panel/) | [docs/](docs/) | `npm --prefix website run docs:build` | `website/docs/.vitepress/dist` |
| [官网和反馈中心](https://anxipanel.cc.cd/) | [cloudflare/](cloudflare/) | `npm --prefix website/cloudflare run bundle` | Worker 与 `website/cloudflare/website/docs/.vitepress/dist` |

Pages 使用仓库子路径，首次构建先执行 `npm --prefix website ci`。现有 [Pages 工作流](../.github/workflows/docs.yml) 监听 `website/**`，因此仅修改官网也可能触发 Pages 重建。工作流只上传第一行的静态目录，不会发布 Worker。

官网从域名根路径提供文档、问答索引、安装脚本和反馈 API。见[官网构建与恢复说明](cloudflare/README.md)。两个站点各自安装依赖。更新共有的文档时请核对两份正文、版本号和下载地址，保留各站的导航与站内链接。
