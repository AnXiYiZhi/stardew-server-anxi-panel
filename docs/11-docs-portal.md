# 文档门户网站建设方案

## 两站源码目录

GitHub Pages 的文档仍在 [website/docs](../website/docs/)，正式站及反馈中心位于 [website/cloudflare](../website/cloudflare/)。[两站构建说明](../website/README.md) 列出了依赖、路径与发布范围。以后同步新版说明时，在同一个提交中核对两套文档和正式站安装脚本摘要。复制静态站点不能恢复反馈中心的数据。

## 2026-12-25 v0.8.8 公开文档

- [主仓库文档 78e9bcc7c](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/commit/78e9bcc7cdd5e137333c8a38978248c2583d04e0) 已通过 [Pages 51806127569](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/51806127569) 发布。中英文 README、官网、安装和升级指南已更新。安装页不提供邀请码入口，新世界由管理员在世界设置打开显示，再停服并从总览授权。
- 正式站按基线 `885559ed8` 合并 22 份公开文档，保留两处独立 FAQ 提示和下载说明。同步问答摘要及安装脚本版本。官网 99 项测试、构建、预演通过，15:23:35 UTC 从 Worker `a5070432` 切换到 `41a84ea5`，接收全部流量。部署前确认线上脚本与本地打包代码一致，部署后脚本 ETag、处理器、运行参数与绑定名称一致。独立站 README 已记录下次同步基线。
- [官网](https://anxipanel.cc.cd/changelog) 与 [GitHub Pages](https://anxiyizhi.github.io/stardew-server-anxi-panel/changelog.html) 首条均为 v0.8.8，链接指向同一 [GitHub Release](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.8)。正式站在缓存未命中和命中时均正确。核对两站 5 个部署及升级入口、官网对应 Markdown、问答索引、世界设置和首次登录说明等 20 个地址，均返回 200 且命中预期内容。官网 `/api/health` 正常。线上 `run.sh` 与 v0.8.8 附件和官网校验文件一致，SHA256 为 `408b9788d9dc9c2eb8d35198263669f1ada587c201f6157fe020c180b39bf78e`。
- Chrome 桌面 1440 和手机 390 宽度检查两站首页、更新日志、世界设置和升级指南，16 组正文及布局检查通过，未发现水平溢出。首轮只读测试拦截 Cloudflare 统计 POST，使 4 组出现测试环境控制台报错。保留原记录，仅对该统计请求使用本地响应，续验 4 组通过。未向统计服务发送数据。

## 2026-12-22 v0.8.7 公开文档

- [GitHub Release](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.7)、README、首页、更新日志、升级指南、部署指南、三种安装示例和 FAQ 已同步。说明面板更新、检查组件和确认影响范围各自的作用。v0.8.6 仍保留原版修复记录，相关链接改指 `#v0-8-6`。
- 主线 `4e336c2daa401bffae852935bb426cf917dcef80` 构建通过。[Pages 51112054571](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/51112054571) 在 16:38:32 至 16:39:19 UTC 完成，部署 `8764863722` 成功，线上 11 项检查通过。[兼容性检查](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/51112054570)通过。
- 正式站按上次同步的 `35bc552c023f` 合并八份文档，另改四份教程里的历史链接。独立站 80 项测试、构建和部署预演通过。16:39:32 UTC，Worker `anxipanel-feedback` 从 `ba34788f` 切换到 `76c76afe`，新版本接收全部流量。脚本 ETag、处理器、运行配置和绑定名称一致。已将独立项目 README 的同步基线更新至上述文档提交。
- [正式站](https://anxipanel.cc.cd/changelog)首次命中旧缓存。随后直接访问原地址，缓存命中时也已显示 v0.8.7。与 [Pages](https://anxiyizhi.github.io/stardew-server-anxi-panel/changelog.html) 比对首条和 GitHub 链接。正式站 21 个地址均返回 200，桌面 1841 和手机 390 宽度下目录与正文一致，未见横向溢出。`/faq/` 现在转入 `/blog/`，在问答中分别打开升级步骤和 Nexus 问题，确认前者指向当前升级流程、后者链接到正确的历史修复。

## 2026-12-22 v0.8.6 公开文档

- [GitHub Release v0.8.6](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.6) 已公开。回读确认中文正文、升级清单和四个下载文件正确，保留 `minimumUpdaterVersion=0.7.3`、`blocked=false` 以及原有提醒和确认要求。GitHub latest 仍指向旧版准备版本。
- [官网更新日志](https://anxiyizhi.github.io/stardew-server-anxi-panel/changelog.html) 记录全员开菜单停表、存档与玩家文件保护、多世界和升级恢复。首页、README、部署示例、更新和 FAQ 的当前版本为 0.8.6，保留历史日志与 0.8.5 上传入口修复的最低版本说明。服务器控制、Mod 与存档手册补上生效条件、扩展 0.1.9、重新导出玩家同步包和回档后的启动存档选择。
- 文档提交 `5ed06050e62da80d14981b8b77ff0dd427895a0c` 的 [Pages 51052128703](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/51052128703) 在 UTC 12:01:07–12:02:05 完成，用时 58 秒。部署 `8757272397` 回读状态为 success。执行 `npm --prefix website run docs:build`，对构建产物和线上首页、更新日志、升级指南、三份手册、三种部署示例、FAQ 与部署指南共 11 页核对可见正文、版本、命令和链接，线上均为 HTTP 200。官网快速安装页的 GitHub 下载链接返回 200，下载内容与正式 tag 中的 `deploy/run.sh` 字节摘要一致。未执行安装，也未操作桌面浏览器。
- 官网提交的[兼容性工作流 51052128721](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/51052128721) 于 UTC 12:01:07–12:09:13 通过，覆盖 Control 契约、后端、前端和隔离 Docker 集成。GitHub 公开发布页也已通过 HTTP 核对正文和官网链接。

## 2026-12-20 AnxiPanel 教程博客

- 官网提交 `003a17c552b83b2ce6a4b2e87ad34684524ae529` 的 [Pages 部署](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/50608975705) 成功，UTC 09:42:14–09:42:55。官网首页与博客均返回 HTTP 200。线上 1440 和 390 宽度用「原房主 Steam64」搜索并打开老存档教程，返回列表成功。9 篇正文、25 条站内链接及 2 个锚点通过线上核对，16 个宽度无横向溢出。
- [教程首页](https://anxiyizhi.github.io/stardew-server-anxi-panel/blog/) 接入现有 Pages，官网首页和原文档 URL 保持不变。复用 hlpe 的首页、搜索、收藏、图标、卡片预览及内容加载逻辑，继续使用本仓 VitePress 依赖。文章使用官网阅读布局。来源工程和它的本机依赖无需随站点部署。
- 新教程放在 `website/docs/blog/<分类目录>/<英文短名>.md`。参考 `blog/start/deploy.md`，填写 `title`、`kind`、`description`、`example`、`keywords` 和 `cover`，正文写同名一级标题，首个二级标题作为预览步骤。分类由 `kind` 聚合，封面编号决定默认顺序，允许同类文章复用插图。站内引用使用相对 Markdown 链接，发布后保持文章路径稳定，收藏按路径记录在本机浏览器。
- `website/docs/.vitepress/theme/blog/covers.webp` 是本次用内置图像生成工具制作的九宫格，保存在组件目录，构建自动生成哈希。样式中的 `data-cover` 从左到右、从上到下取 1–9，对应部署、安装、邀请、存档、Mod、更新、面板访问、Steam 授权和连线。后续换图时注意构图、裁切边缘和悬停展开起点。
- 验证使用 `npm --prefix website run docs:build` 与 `npm --prefix website run docs:preview`。Chrome 检查 320–1792 像素的 16 个宽度和 25 条正文链接。另在 1440、390、320 三种宽度分别从官网进入博客，核对 9 篇教程标题、摘要、目录跳转、快速滚动返回、搜索、收藏刷新、取消收藏与预览，终轮无控制台异常。960–1119 像素的官网导航已收紧间距，为有侧栏的页面保留右侧菜单。

## 2026-11-16 v0.8.5 公开文档

- README、首页及当前部署/更新/FAQ 示例同步到 `v0.8.5`；历史更新日志与 `v0.8.4` 安装重试能力的最低版本说明保留。首页和新增版本日志说明 Junimo `.140` 在桌面/移动端的上传误禁用修复，并说明未知版本、组件不匹配的拦截继续保留。
- 安装手册补充初装完成后直接导入已有存档的步骤：导入前由面板准备并校验运行组件，无需先启动空世界。公开文档提交 `2e76600742a3a882ea3d50c8a662b8139dcca77f` 的 Pages workflow `43848575303` 于 UTC `10:24:39–10:25:18` 成功，耗时 39 秒，deployment `7821359181` 状态为 success；[官网](https://anxiyizhi.github.io/stardew-server-anxi-panel/) 已部署。此次未额外运行本地官网构建或浏览器验收。
- [Release v0.8.5](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.5) 于 UTC `10:18:18` 公开（Release ID `446878197`），正式 workflow `43846117614` 于 `10:08:26–10:18:23` 成功，用时 9 分 57 秒。候选 `43842022819` 的提交为 `1bcc13b4fa5a25e0d01ca6e5b7b5304d8b02a115`、构建时间 `2026-11-16T09:41:34Z`，正式三仓版本与 `latest` 均为 `sha256:c24cd96cd928b84308cabc30b927e32d5d679a71740703f74ad33440be1350db`，正式冒烟通过。

## 2026-11-16 v0.8.4 公开文档

- README、首页及当前部署/更新/FAQ 入口同步到 `v0.8.4`。更新日志补充失败安装重试、更新中心待安装入口和首次启动前的范围预检修复，安装手册同步实际按钮「重试安装」与「修改凭据并重试」。历史版本条目保留。
- 正式工作流 `43839290307` 首次运行成功，Release 于 UTC `09:25:08` 公开，三仓版本与 `latest` 的 digest 一致且正式冒烟通过。公开文档随提交 `1bcc13b4fa5a25e0d01ca6e5b7b5304d8b02a115` 部署，Pages workflow `43842022717` 成功；已完成文案和链接静态核对，未执行额外本地官网构建及浏览器验收。[Release v0.8.4](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.4)

## 2026-11-12 v0.8.3 和 v0.8.2 发布说明

- 对照 81 个正式 GitHub Release，补齐官网缺少的 `v0.8.2` 和 `v0.8.3`。前者记录已达目标的游戏组跳过迁移及升级状态显示修复，后者记录全新安装和 Steam 校验恢复原版启动器后的 SMAPI 修复。首页、部署、升级、FAQ 和 README 的当前版本与安装示例同步到 `v0.8.3`。
- 两版 GitHub Release 的可见正文同步官网变更。回读确认各版的注解 tag、四个附件及嵌入升级策略字节一致，旧版仍从 GitHub latest Release 获得 `v0.7.3` 准备版。[v0.8.2](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.2) · [v0.8.3](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.3)
- VitePress 1.6.4 本地构建用时 6.01 秒，生成及线上 8 页内容核对通过。官网提交 `8b59bf7bb3042da6f11255e2eb9d5df16262505c` 由现有 Pages 手动入口发布，构建 20 秒、部署 11 秒。线上确认 81 个版本条目、最新版本顺序、首页更新日志链接、`v0.8.3` 安装示例及 `v0.7.3` 准备版路径。[Pages 部署](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/43202127031) · [官网更新日志](https://anxiyizhi.github.io/stardew-server-anxi-panel/changelog.html)

## 2026-10-27：073 → 080 升级说明准备

- `website/docs/maintain/update.md` 按当前更新策略重写，`deploy/nas.md` 与 `guide/deploy.md` 同步入口：旧版先完成 `v0.7.3`，后续从游戏库/世界列表/实例版本入口打开统一更新中心，阅读提示、预检范围、明确确认后再执行 `v0.8.0` 游戏组升级。说明停服、备份、事务恢复、Auth `.140-anxi.1`、第三方 Mod 兼容性和升级后检查。
- 明确 GitHub latest Release 保持 `v0.7.3`，073+ 从正式 Release 列表选择可达版本；Docker latest 独立随正式镜像提升。脚本先更新自身、旧版显式更新到073，之后交给 Web；NAS 也遵守相同顺序。
- 首页与 changelog 在073正式发布前继续展示当前正式版072。073/080的阶段文案与发布后补丁保存在任务证据目录 `E:\task-evidence\panel-release-20261027`，仅在对应版本完成正式门禁后应用，避免官网提前宣布未发布版本。正式候选与工程证明的边界见 `docs/09-image-build.md`。
- 构建入口仍为 `npm --prefix website run docs:build`（执行前核对当前 scripts）；既有 `.github/workflows/docs.yml` 在main的 `website/**` 变更后自动构建并部署GitHub Pages。生成HTML、线上首页/更新日志/升级指引和实际链接的验收结果待本次正式发布完成后回填。

## 2026-09-19：官网展示 v0.7.2

- 官网首页 release/摘要与 changelog 同步 v0.7.2，说明直连配置、认证/总览/响应式改进以及素材/构建减负，链接正式 Release；v0.7.1 作为历史版本保留。页底继续复用 frontmatter.release。
- 正式候选、升级/回滚、自动 tag、三仓提升和发布后独立核验已完成，详细证据见 docs/09-image-build.md 顶部。本次官网为发布后文档更新，不触发同 digest 候选重建或移动 tag。
- 本地 docs:build 6.34s 通过；生成 HTML 精确核对 `.home-note strong` 为 v0.7.2、页底实际更新链接、changelog 最新/历史标题顺序及四项更新正文。静态路由与生成文件映射分别核验；完整构建日志和内容证据在 output/v072-release-20260919。
- 提交 `69e251353027d90d0ec85624fff3a5aa7163d455` 的 [Pages 35430460046](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/35430460046) build/deploy 全成功。线上首页与实际页底 href `/stardew-server-anxi-panel/changelog` 请求均成功，精确页底 v0.7.2、更新标题顺序 v0.7.2/v0.7.1 和四项正文复验通过。此处为生成/上线 HTML 内容验收，没有另行声称视觉或浏览器交互测试；本轮未改变页面样式和交互。

## 2026-09-18：v0.7.1 页底版本与遗漏说明修正

- 页底 CURRENT RELEASE 复用首页 frontmatter.release，避免另一个硬编码版本漏更新；摘要同步本版内容。changelog 与 GitHub Release 增补未进入世界玩家的占位记录问题，文案按已发布 driver 的行为描述列表/人数/事件过滤和完成创建后的恢复显示。
- 本地 docs:build 6.83s 通过；Browser plugin not available，使用现有 Playwright/Chrome 在 1440×900、390×844 完成首页页底 → 查看本次更新 → 新修复说明的真实点击。版本、正文、无框架覆盖层、无控制台错误/警告、无横向溢出及截图检查通过。脚本与截图保留于系统临时目录 anxi-v071-doc-fix-20260918；随后按同一流程复核 Pages 上线。
- 提交 `ffd04266b743abd7604df481a4ae16396aa5539b` 的 [Pages 35313305569](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/35313305569) build/deploy 成功（21s / 9s）。同一脚本对线上桌面和手机重复真实点击，页底精确为 v0.7.1、首页无旧版本、更新日志包含玩家占位修复说明，标题顺序、控制台、框架覆盖层及横向尺寸均通过；GitHub Release 同步文案后已回读核验。本地 4631 预览已停止并确认监听清零。

## 2026-09-17：官网展示 v0.7.1

- 更新 `website/docs/changelog.md` 与首页 release/摘要，完整说明性能优化、三级资源监控、安装失败解释、VNC 继承及桌面/手机体验；v0.7.0 保留为历史版本。
- Node 24 Alpine、独立 node_modules/dist/cache 卷执行 npm ci 和 docs:build 通过，VitePress 构建 10.14 秒；生成 HTML 的首页版本、changelog v0.7.1/v0.7.0 顺序及四项更新正文断言通过，三个测试卷已按归属清理。
- 官网提交 `ec0253bac563004835efced566982725bd3f4597` 的 [Pages 35239660559](https://github.com/AnXiYiZhi/stardew-server-anxi-panel/actions/runs/35239660559) 构建与部署成功（build 20s / deploy 19s）。线上首页与从实际 href 解析的 `/changelog.html` 均 HTTP 200，v0.7.1 最新版本、v0.7.0 历史顺序及四项更新正文全部命中。本轮仅更新文档与官网，没有触发候选重建，没有移动 tag 或改变正式 digest。

## 2026-09-05：官网展示 v0.7.0

- `website/docs/changelog.md` 置顶 v0.7.0，说明游戏库、多世界管理、安装授权和状态恢复，链接正式 Release；v0.6.1 保留为历史版本。
- `website/docs/index.md` 的 release、版本入口和 CURRENT RELEASE 同步为 v0.7.0。现有主题与页面结构保持一致。
- Node 24 Alpine、独立依赖/产物卷的 VitePress production build 通过（6.61s）；提交 `64b8443b43e0e58fd453972003e35464bcec52ad` 的 Pages `33965514760` 构建/部署成功。线上首页与 `/changelog.html` HTTP 200，正文确认 v0.7.0 为最新；本地构建 HTML 确认版本顺序 v0.7.0/v0.6.1。两个测试卷已按归属清理，本轮为正文与构建验证。

本文档规划 `stardew-server-anxi-panel` 的公开文档门户网站：面向普通终端用户（部署/使用面板的人），风格对标 [Miracle SDV 文档站](https://docs.miraclesses.top/quick-start/install.html) 和 [JunimoServer 文档站](https://stardew-valley-dedicated-server.github.io/server/admins/quick-start/installation.html)（两者均为 VitePress 构建）。

状态：**既有正式官网继续上线，使用原 Hero、联机邀请卡、六入口、QQ 群入口和导航；官网版本内容已更新为 v0.7.2。既有响应式布局与首屏留白保持一致**。

## 2026-08-23：官网展示 v0.5.12

- 首页 frontmatter、版本入口摘要和 `CURRENT RELEASE` 从 v0.5.11 切换到 v0.5.12；更新日志置顶新增新建存档农场山洞三选一、仅作用于精确新建事务、已有/导入存档不改写和双重落盘复核说明，v0.5.11 保留为历史条目。
- 用户可见文案来自已发布 `v0.5.12` GitHub Release、`docs/06-integration.md` 和 `docs/09-image-build.md`；只修改公开 Markdown、门户长期文档和本次执行错误记录，不改变主题、CSS、依赖、Panel API、镜像、tag、digest 或 Release 资产。
- VitePress production build 3.58 秒通过；应用内 Browser 在本地 1280×720 与 390×844 从首页真实点击到 `/changelog.html`，首页/日志均命中 v0.5.12，日志顺序为 v0.5.12/v0.5.11，root/body 无横向溢出，framework overlay 与 console warn/error 为 0。
- 官网提交 `209123388196dd782d42ca2443046c5e90836185` 的 Pages `32625481060`（build 18 秒、deploy 10 秒）与 Compatibility `32625481058`（2 分 46 秒）全部成功，只触发这两条 workflow。线上首页和 changelog 有界 HTTP 均为 200；应用内 Browser 在 1280×720 与 390×844 再次从首页真实点击到 changelog，版本、顺序、山洞选择与作用域文案、横向溢出、framework overlay 和当前站点 console warn/error 全部通过。没有触发候选重建、移动 `v0.5.12` 或改变已发布镜像 digest。

## 2026-08-15：官网展示 v0.4.18

- 首页 frontmatter、版本入口摘要和 `CURRENT RELEASE` 从 v0.4.17 切换到 v0.4.18；更新日志置顶新增停服空 Compose 首次导入、Control-only 缺失 JunimoServer 与旧人工事务恢复、共享确认框和最近控制命令分页，v0.4.17 保留为历史条目。
- 内容来自已发布 `v0.4.18` GitHub Release 和 `docs/09-image-build.md` 的不可变候选/三仓/正式镜像证据；只改公开 Markdown 与长期文档，不改变主题、CSS、依赖、Panel API、镜像、tag、digest 或 Release 资产。
- VitePress production build 2.96 秒通过。应用内 Browser 在本地 1440×900 与 390×844 从首页真实点击到 `/changelog.html`；首页和日志均命中 v0.4.18，日志顺序为 v0.4.18/v0.4.17/v0.4.16，三组正文完整，root/body `scrollWidth == clientWidth`、framework overlay 和 console warn/error 均为 0。
- docs-only 提交 `09601de0d9b9064b88a56d091678194a65c333cd` 的 Pages `31886032569` 与 Compatibility `31886032526` 全部成功且没有候选 workflow。线上公开站点在 1440×900/390×844 再次从首页真实点击到 changelog，版本顺序、Compose/JunimoServer/确认框/每页 3 条正文、两页横向溢出、overlay 和 console 均通过；没有重建镜像或移动既有 tag。

## 2026-08-15：官网展示 v0.4.17

- 首页 frontmatter、版本入口摘要和 `CURRENT RELEASE` 从 v0.4.16 切换到 v0.4.17；更新日志置顶新增认证服务 `/health` 验收、安装完成后首次上传状态机和“社区中心收集包”文案修正，v0.4.16 保留为历史条目。
- 内容来源为已发布 GitHub Release 与 `docs/09-image-build.md` 的不可变发布证据；只修改公开 Markdown 与长期文档，不改主题、CSS、依赖、Panel API、镜像、tag 或 Release。
- VitePress production build 5.90 秒通过；应用内 Browser 在本地及线上 1440×900/390×844 从首页真实点击到 `/changelog.html`，首页 v0.4.17、日志 v0.4.17/v0.4.16/v0.4.15 顺序和三项正文全部命中，root/body 横向溢出、framework overlay、console error/warn 均为 0。发布提交 `94db6f6066120cba903204e6fe1e47d40e06cc95` 的 Pages `31871879333`（build 22 秒、deploy 10 秒）与 Compatibility `31871879299`（1 分 43 秒）成功；没有触发候选重建。

## 2026-08-14：官网补齐 v0.4.15 并展示 v0.4.16

- 首页 frontmatter、版本入口摘要和 `CURRENT RELEASE` 切换为 v0.4.16；更新日志在 v0.4.14 前补入 v0.4.16 与遗漏的 v0.4.15，内容与两版 GitHub Release 的用户可见变更保持一致。
- v0.4.15 说明 Nexus 安装幂等、存档导入自动解绑、无存档实例首次上传及 nanoid 安全补丁；v0.4.16 说明历史运行组件失败状态收敛、仅隐藏 `FarmhouseStack` 且兼容旧配置，以及游戏日回档悬停详情。
- 只修改公开文档内容，没有改主题组件、样式、依赖、Panel API 或发布镜像。VitePress production build 5.63 秒通过；应用内 Browser 在 1440×900 和 390×844 从首页真实点击到 `/changelog.html`，首页 v0.4.16、日志 v0.4.16/v0.4.15/v0.4.14 顺序和两版功能正文全部命中，root/body 横向溢出、framework overlay、console error/warn 均为 0。GitHub v0.4.15/v0.4.16 Release 正文已同步，均保持正式非草稿状态、原发布时间和四项附件。
- 发布提交 `2df79f939a014e12ddf8d952e019fd1320691f22` 的 Pages workflow `31802129359` 成功（build 20 秒、deploy 38 秒），Compatibility `31802129284` 成功（1 分 44 秒）。线上首页带 cache-bust 实际显示 v0.4.16，点击后精确进入 `/changelog.html`；1440×900 与 390×844 再次命中两版正文与正确顺序，root/body 横向溢出、overlay、console error/warn 均为 0。

## 2026-08-13：Windows 部署独立专页（completed，未发布）

- 新增 `deploy/windows`，放在侧栏 `deploy/nas` 之后、端口页之前；把原系统要求页的 Windows + Docker Desktop 段落扩展为 9 个章节，覆盖支持边界、WSL2、Docker Desktop Linux containers/WSL Integration、Docker 验证、WSL 数据目录、一键部署、访问端口、日常维护和常见问题。
- `deploy/requirements` 删除 Windows H2、命令和配置块，只在下一步保留独立专页链接；quick-start、部署安装、首页、README 与内部新手指南同步指向新页。技术边界依据 Microsoft WSL 安装文档和 Docker Desktop Windows/WSL2 官方建议，没有修改产品代码、脚本或镜像。
- VitePress production build 3.96 秒通过。应用内 Browser 在 1440×900/390×844 验证侧栏精确顺序、NAS→Windows 点击、新页 9 个章节、root/body 零横向溢出、零 overlay 与零 console warn/error；系统要求页 H2 集合已无 Windows，正文无 `wsl --version`，下一步链接仍存在。当前仅完成本地修改与验证，未宣称 Pages 已上线。

## 2026-08-13：NAS 默认推荐 SSH 一键部署（已发布）

- `deploy/nas` 改名为“NAS 图形化部署（进阶）”，首屏新增 SSH 一键部署推荐框；图形化 Compose 只面向能自行核对宿主机绝对路径、Docker Socket、端口、持久化挂载和环境变量的熟练用户。
- `deploy/quick-start`、系统要求、部署安装、首页部署入口和侧栏统一把 Linux/NAS SSH 一键脚本放在默认位置；README 与内部新手指南同步。没有修改页面主题、依赖、Panel API、`run.sh` 或图形化 Compose 内容。
- VitePress production build 3.92 秒通过。应用内 Browser 在 1440×900 与 390×844 验证标题、推荐框和进阶条件可见，root/body 无横向溢出、framework overlay 为 0、console warn/error 为 0；点击推荐框链接后精确进入 `/deploy/quick-start.html` 并显示 Linux/NAS 共同推荐说明。提交 `5526ef214e1ff25b7e30b9861bf416302a39d08b` 的 Pages `31708671546` 与 compatibility `31708671729` 均成功，说明已上线。

## 2026-08-13：官网展示 v0.4.14（已发布）

- 首页 frontmatter、版本入口摘要和 `CURRENT RELEASE` 切换为 v0.4.14；更新日志置顶说明 Control 启动等待、运行错误不再误导重装、持久新建档/角色定制耐久门禁、宿主重启保持停服、swappiness=60 与安全图形化 Compose 标准化。
- 没有修改主题组件、路由、依赖、图片或 Panel API；v0.4.11 保留为历史条目。全新 production audit 为 0 vulnerabilities，VitePress production build 7.93 秒通过。
- post-release 提交 `c0cc94cb56ae930d08082d31119d737fbee860c2` 经 Pages workflow `31684078868` 成功上线；同提交 compatibility workflow `31684078849` 用时 1 分 31 秒并成功。线上首页和 `/changelog` 均 HTTP 读取成功，首页命中 v0.4.14 与 Control/新建存档摘要，更新日志命中 v0.4.14、`swappiness` 和宿主重启后手动启动边界。本次只记录 HTTP/正文证据，不伪报线上 Browser 视觉验收。

## 2026-08-12：官网展示 v0.4.11（已发布）

- 首页 frontmatter、版本入口摘要和 `CURRENT RELEASE` 统一切换为 v0.4.11；更新日志置顶新增用户可理解的安装任务去重、迟到状态不复活、首次建档前 SMAPI 原子准备和 QR 取消清理边界，v0.4.10 降为历史条目。
- `handbook/install.md` 说明重复提交会接管同一任务、取消认证只清理本次 one-off；`handbook/saves.md` 说明首次建档前的组件校验、原子发布和安全重试；FAQ 增加对应症状入口。没有新增主题组件、路由、依赖、图片或 Panel API。
- 全新 Node 20 Linux volume 的 production audit=0、critical audit=0，VitePress build 6.88 秒通过。应用内 Browser 本地预览在 1440×900 与 390×844 验证首页、实际点击更新日志、v0.4.11 最新/v0.4.10 历史、安装/存档新增文字；root/body 无横向溢出，framework overlay 与 console warn/error 为 0。
- post-release 提交 `e3d40b155dd29cefe1fc9410675bbc91eb91d455` 经 Pages workflow `31523817426`（42 秒）与 deployment `5856456646` 成功上线；同提交 compatibility `31523817397`（1 分 42 秒）成功。线上首页、changelog、安装、存档四个公开 URL 均 HTTP 200 且 SSR 正文命中 v0.4.11 精确内容。由于本地 Browser 检查后过早 finalize，本 turn 没有伪造线上 Browser 截图；执行问题与下次正确时序已记入错题本。

## 2026-08-10：首页 QQ 群沟通入口（已发布）

- 不新增独立沟通页面、顶栏入口或第七张功能卡；首页使用默认主题 `home-hero-actions-after` slot，在两个 Hero CTA 正下方增加紧凑横向卡片，整卡直接打开用户提供的 QQ 官方加群链接。原联机邀请票、六入口、导航和版本区不变。
- 群链接集中在 `.vitepress/theme/community.ts`；首页 `HeroCommunityCard.vue` 与非首页统一帮助页尾共同引用，后者从 GitHub Issues “反馈问题”改为“加群反馈”。外链使用 `_blank` + `noopener noreferrer`，卡片包含内联 SVG、44px 触控目标、键盘焦点、深色主题、窄屏和 reduced-motion 适配。
- 影响 `website/docs/index.md` 与 `.vitepress/theme/{ThemeLayout.vue,HeroCommunityCard.vue,community.ts,custom.css}`，无新路由、依赖或图片。production build 通过；应用内 Browser 覆盖 1440×900、390×844、深色主题、正文页尾和真实新标签跳转，横向溢出、overlay、console warn/error 均为 0，QQ 目标完整地址精确一致。
- 平板断点随后按用户约 870×710 截图修正：VitePress 默认居中文案与自定义 flex-start main 曾产生 76px 中心差；`custom.css` 只在 640–959px 统一 Hero main、品牌行、按钮、加群卡和邀请卡的中心线。640/768/870/959px 中心差实测为 0，390/1024/1440px 原布局无回归。
- 宽屏首屏随后按用户截图收紧：桌面 Hero 顶部空间减少 40px，导航到品牌行由 120px 收到 80px；平板减少 16px并保持 70px，手机仍为 55px。390/870/1440/1700px 均无横向溢出、overlay 或菜单交互回归。
- 宽屏顶栏随后与正文统一：`>=960px` 的无侧栏顶栏容器从默认 1376px 收到 1180px，与 Hero/Features 使用同一左右边界；背景和高度不变。390/959/960/1024/1440/1700px 下标题、搜索、菜单无重叠或溢出，折叠菜单交互正常。
- 平板折叠顶栏继续按约 870px 截图收紧：640–959px 容器限制为 640px，搜索到汉堡空档由 416px 收到 263px；Hero 与导航间距收至 50px。390/640/768/870/959/960/1700px 无重叠、横向溢出或交互回归。
- 顶栏上下留白继续按 870×760 截图修正：不是控件内部偏移，而是隐藏态 `.VPSkipLink` 仍占 16px 普通流高度。跳转链接现始终绝对定位、只在非聚焦态裁切，64px 导航从页面 `y=0` 开始；Logo、搜索框和汉堡图标上下间距对等，键盘聚焦时“跳到正文”仍正常显示且不推动导航。390/640/768/870/959/960/1700px 无重叠或横向溢出。
- 发布提交为 `63aff0380de337faf57a9a6bcac1323b6e3593f6`，Pages workflow `31388822404` 的 build/deploy 均成功。线上首页在 1280×720、870×760、390×844 无横向溢出、overlay 或 console warn/error；手机卡片标题与副标题左边界差为 0，实际点击加群卡打开精确 QQ 官方链接。
- 发布后二次留白跟进（已发布）：仅在 `>=960px` 把 Hero 顶/底 padding 从 `nav + 26px / 70px` 收到 `nav + 10px / 50px`，并给 `.VPHomeFeatures` 增加 `margin-top:-12px`。1700×1100 下顶栏到品牌行由约 72.36px 收到 48px，加群卡到首张功能卡由约 87.64px 收到 64px；提交 `0508dbef3bb21d751f6333948010dcf534252e85` 经 Pages workflow `31390948240` 成功发布，线上 390/959/960/1700px 无溢出或 overlay、console warn/error 为 0，959px 菜单正常。

## 2026-08-07：撤回误发布的任务型隔离改版

- `docs-portal-redesign` 原本是本地隔离评审内容，不应因“清理分支/worktree”被解释为官网发布授权。误合并提交为 `6f34b8a`；修复以 `v0.4.8` 发布提交 `0c5e2c4` 的网站树为基线恢复全部非玩家 Mod 文件，并删除 `DocsHome.vue`。
- 当前仅保留三处正式内容差异：首页 v0.4.8 版本卡、changelog 玩家 Mod 发布说明、玩家手册的上报 Mod/CJB/unavailable 边界。Panel API、前端详情页、Release、tag 和镜像不受影响。
- Node 24 全新依赖卷 VitePress build 通过；Pages workflow `31152244079` 的 build（22 秒）与 deploy（8 秒）成功。线上 1440×900 与 390×844 验证原 Hero、联机邀请卡、六入口、原 FAQ 和 v0.4.8 内容，无横向溢出、overlay 或 console warn/error；两张 Logo 图片均完成加载且 `naturalWidth=128`。

## 2026-08-07：任务型门户与 v0.4.8 展示误合并（已撤回）

- 当时错误地把“所有历史分支/worktree 的有效内容收敛到 `main`”解释成 2026-07-29 隔离评审的 `docs-portal-redesign` 获得发布授权；用户随后明确否定这一解释，以下改版已全部撤回。
- 首页改用代码原生 `DocsHome.vue`，桌面按“我还没有服务器 / Linux / NAS / Windows”四宫格、手机同序单列；导航收敛为开始开服、使用面板、存档和 Mod、排障、参考。国内 HTTP 与 GitHub HTTPS 两条安装命令继续保留。
- FAQ 改为按现象折叠，手册按任务重排，并纠正首次存档顺序、临时封禁、模组农场、Docker Socket 与停服修改 Mod 的事实。首页版本、changelog 和玩家手册同步 v0.4.8 的玩家 Mod 查看、自报边界及 CJB 只读提示。
- 影响只在 `website/` 与长期文档，不改变 Panel API 或玩家流程。Linux Node 24 全新依赖卷 production build 已通过；Pages workflow `31150162173` build/deploy 成功，同提交 compatibility workflow `31150162180` 成功。线上首页、changelog 与玩家手册在 1440×900、390×844 下无横向溢出，版本与玩家 Mod/CJB/自报/未上报边界正确，console warn/error 为 0。

## 2026-08-01：首页联机邀请 Hero（已发布）

- Hero 使用默认主题 `home-hero-info-before` / `home-hero-image` slot，在左侧产品主张之外增加右侧“专属联机邀请”票；票面直接说明部署后联机、邀请码、存档/Mod/玩家管理、Docker 自托管和数据自持。首页用 `heroInviteCard: true` 显式启用，其他页面不受影响。
- 视觉从整块实色背景收敛为开放留白和邀请卡周围的局部静态网格。浅色主 CTA 为森林炭黑；暗色邀请卡为暖石墨，灰鼠尾草只用于状态点/图标。没有恢复持续 blur/filter、毛玻璃卡片或放大的 128px Logo。
- `.VPHomeFeatures` 从 `contain: layout paint style` 改为 `contain: layout style`，修复入口卡 hover 上移 4px 时顶部被裁切；正文 `.VPHomeContent` 继续 paint containment。Docker Desktop Node 20 build、应用内 Browser 浅/深主题和隔离 Chrome 的真实 hover/390px 响应式均已通过，console error/warn 为空。
- 影响 `website/docs/index.md` 与 `.vitepress/theme/{ThemeLayout.vue,HeroInviteCard.vue,custom.css}`；不改变公开路由、六张入口、`v0.4.6` 角标或 Panel 功能。Pages workflow `30659672364` 的 build/deploy 均成功，deployment `5697130212` 状态 `success` 并绑定提交 `81b5716`。线上 cache-bust 复核桌面浅/深主题、邀请卡、六入口和 console；隔离 Chrome 验证 1280px hover 越界仍可绘制、390×844 首页无溢出、768×1024 正文菜单可打开且无溢出。

## 2026-07-29：长目录 active 项自动跟随

- 版本日志目录因自身 `overflow-y:auto`，正文滚到历史版本后只移动 active marker，目录仍停在原位置。主题现观察 `.outline-link.active` 变化，仅在 active 离开中部舒适区时调整目录 `scrollTop`，使当前版本持续可见并保留前后上下文。
- 自动跟随尊重 reduced-motion；路由切换重连 observer，resize 重新校正，卸载清理资源。active 未变化时不干预目录自身滚动；短目录和移动端隐藏目录不执行。
- 本地 build 通过。应用内 Browser 在 1440×900 验证 v0.2.9、v0.1.14、反向滚动、锚点点击和跨页面返回；390×844 验证无横向溢出、overlay 或 console error/warn。发布后需在线复核同一长目录路径。
- Pages 工作流 `30423428794` 已成功。线上 cache-bust 页面滚轮向下至 v0.1.9、反向至 v0.1.13，目录 `scrollTop=496` 且 active 始终可见；页面身份、非空、overlay 和 console error/warn 均通过。

## 2026-07-28：v0.4.5 SMAPI 加速与升级验证展示

- 首页 frontmatter、版本更新卡、CURRENT RELEASE 和 changelog 切换到 `v0.4.5`；首页只保留用户能理解的“受审加速、续传、安全回退、官方兜底”，详细候选顺序和校验边界放在安装手册与版本日志。
- `handbook/install.md`、`faq/index.md` 增加旧版 SMAPI 整包两分钟超时的症状和升级后“重新安装 / 修复”恢复路线；`maintain/update.md` 同步三个代表性老版本的一键升级验证，明确旁路游戏容器未重建。
- 版本角标继续由 `ThemeLayout.vue` 读取首页 `release`，没有修改主题样式。发布验收覆盖首页 → changelog、FAQ → 安装手册 SMAPI 锚点，以及桌面/390px 的版本与长链接布局。
- 本地 `npm.cmd --prefix website run docs:build` 已通过。应用内 Browser 桌面真实点击两条导航成功；首页、changelog、FAQ、安装手册和更新页在 390×844 下内容存在、无横向溢出、无 framework overlay，console error/warn 为 0。
- Pages 工作流 `30372623636` 已成功。线上首页、changelog、FAQ、安装手册和更新页使用 cache-bust 请求逐页复核为 HTTP 200；首页/日志为 `v0.4.5`，其余三页均命中新增 SMAPI 与升级说明。

## 2026-07-28：v0.4.4 游戏日回档连续性修复展示

- 首页 frontmatter、更新卡、CURRENT RELEASE 与 changelog 已切换到 `v0.4.4`，说明后台即时消费保存事件以及旧版本缺失历史日不可重建的边界。
- `handbook/saves.md`、`maintain/saves-backup.md` 已删除旧 `latest/scheduled/daily` 现实时间策略，改为当前按游戏日创建回档点、默认保留最近 5 日（可设 1–14）和保护备份隔离语义。
- 版本角标仍由 `ThemeLayout.vue` 注入 `--home-release-label`；没有修改 `custom.css` 或建立第二份版本来源。发布验收需覆盖首页 → changelog，以及维护/手册两份存档页面的桌面和手机渲染。
- 本地 `npm run docs:build` 已通过。应用内 Browser 在 1440×900 验证首页唯一 `v0.4.4` 链接进入 changelog、手册索引进入存档管理、日常维护进入存档与备份；390×844 验证存档手册无横向溢出。页面身份、非空、framework overlay、console error/warn 均通过。Pages 工作流 `30293213908` 成功后，线上首页和存档手册再次确认已展示 `v0.4.4`、后台即时处理与历史缺失不可补齐边界。

首页自定义主题约定：全站使用墨绿/薄荷/暖金语义变量；顶部“快速上手”导航使用固定 30px 胶囊；Hero 使用开放式文字 + 联机邀请票，局部静态网格只围绕邀请卡，两个主 CTA 下方只保留一个紧凑的 QQ 群沟通入口。入口区固定为 6 张无序号的三列卡；“版本更新日志”通过 `/changelog` 链接定位并使用暖色版本角标。入口卡后直接承接当前版本摘要，不恢复已删除的四步流程区；改版时必须同步检查浅色、深色、桌面、390px、reduced-motion 与卡片 hover 越界。

版本角标约定（2026-07-24）：暖色角标内容读取 `website/docs/index.md` frontmatter 的 `release`，禁止再在 `custom.css` 的 `content` 中写死版本。深色四步流程区使用 `--home-path-*` 独立高对比变量；局部 `p/strong/span` 选择器必须高于全站 `.vp-doc` 正文规则。

非首页主题约定：`ThemeLayout.vue` 根据剥离 `site.base` 后的路由为六个栏目提供独立语义色，并统一注入阅读进度、知识库侧栏、面包屑/栏目徽标和帮助页尾；帮助页尾的“加群反馈”与首页共用 `community.ts`，不得复制群链接。正文 Markdown 不需要为视觉效果添加一次性 HTML；标题、步骤、列表、代码、表格、提示块、图片和翻页均由 `custom.css` 自动接管。新增顶级栏目时同步扩展 `ThemeLayout.vue` 的 `sections` 与 `section-*` CSS 变量。

性能约定：首页禁止持续 blur/filter 动画、大面积 `backdrop-filter` 卡片或覆盖整个滚动区域的固定透明层。Hero 与卡片使用静态近实色合成和 `contain`；导航栏是唯一保留的共用轻量毛玻璃。视觉验收除溢出和 console 外，需复核首页计算样式中没有持续动画及额外大面积滤镜。

线上地址：https://anxiyizhi.github.io/stardew-server-anxi-panel/（当前已发布 `v0.7.0` 文档）

| 决策项 | 结论 |
| --- | --- |
| 仓库位置 | 同仓库子目录 `website/`，只随本地/远端 `main` 单主线维护 |
| 部署方式 | GitHub Actions 构建 + GitHub Pages 托管，免费 |
| 访问域名 | 先用 GitHub Pages 默认域名，后续可换绑自定义域名 |
| 语言范围 | 先做中文单语，预留后续接入双语的结构空间 |

## 一、技术选型

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 站点生成器 | [VitePress](https://vitepress.dev/) | 两个参考站点都是 VitePress；内置搜索、深色模式、侧边栏/大纲、Markdown 编写，学习成本低，构建产物是纯静态文件 |
| 托管 | GitHub Pages（Project Pages） | 免费，和仓库同源，不需要额外账号 |
| CI/CD | GitHub Actions | push 到 `main` 且 `website/**` 有改动时自动构建部署，无需手动上传 |
| 搜索 | VitePress 内置本地搜索（`search.provider: 'local'`） | 免费，不依赖 Algolia 账号 |
| 图片点击放大 | [medium-zoom](https://github.com/francoischalifour/medium-zoom)（2026-07-08 新增） | VitePress 默认主题不带图片 lightbox；medium-zoom 零依赖、体积小，官方博客同款方案 |

`website/` 与现有 `frontend/`（面板本体前端）、`docs/`（内部维护文档）完全独立，互不影响构建流程。

### 图片点击放大实现说明

新增 `website/docs/.vitepress/theme/index.ts`：`extends: DefaultTheme`，在 `setup()` 里对 `.vp-doc img:not(.no-zoom)` 绑定 `mediumZoom()`，并 `watch(route.path)` 在切页后 `nextTick` 重新绑定（否则新页面的图片点不开）。配套 `website/docs/.vitepress/theme/custom.css` 加 `cursor: zoom-in` 提示和 overlay 层级。之前项目没有自定义主题目录，本次是从零新建。若某张图片不想被点击放大，给它加 `.no-zoom` class（Markdown 图片语法本身不支持加 class，需要写成 HTML `<img class="no-zoom" .../>`）。

## 二、信息架构

参考两个站点的导航习惯，规划如下顶级导航：

```text
首页 | 快速开始 | 部署指南 | 日常维护 | 常见问题
```

侧边栏与目录规划：

```text
website/docs/
├─ index.md                    首页（Hero + 特性卡，VitePress 默认主页布局）
├─ guide/
│  ├─ getting-started.md       快速上手：项目是什么、能做什么、三步跑起来（导航页）
│  ├─ choose-server.md         服务器选择：部署前确认 + 没有服务器先领阿里云免费试用
│  ├─ deploy.md                部署安装：一键脚本 run.sh 全流程（含真机截图）
│  └─ first-login.md           首次进面板：建管理员、装游戏、建/传存档、拿邀请码
├─ deploy/
│  ├─ requirements.md          系统要求（云服务器/NAS 最低与推荐配置）
│  ├─ quick-start.md           一键脚本部署（Linux/NAS；Windows 需先完成专页设置）
│  ├─ nas.md                   NAS 图形化 Compose 进阶部署（首屏推荐 SSH 一键脚本）
│  ├─ windows.md               Windows + WSL2 + Docker Desktop 独立部署说明
│  └─ ports.md                 端口与安全组/防火墙说明
├─ handbook/                   深度文档：按面板 9 个功能页逐页精讲（2026-07-08 新增）
│  ├─ index.md                 深度文档导航页
│  ├─ ui.md                    界面总览（顶栏/导航/总览页）
│  ├─ accounts.md              账号与权限
│  ├─ install.md               安装游戏（Steam 全流程/Steam Guard/SteamCMD 兜底）
│  ├─ server-control.md        服务器控制（生命周期/邀请码/计划重启/控制台命令/喊话）
│  ├─ saves.md                 存档管理（新建/上传/自动备份策略/恢复）
│  ├─ mods.md                  Mod 管理（下载/添加/配置三个工作台，Nexus 一键安装，玩家同步包）
│  ├─ players.md               玩家管理（含明确标注待接入的踢出/封禁/白名单/权限设置）
│  ├─ jobs-logs.md             任务与日志
│  ├─ diagnostics.md           诊断与支持包
│  └─ settings.md              面板设置
├─ maintain/
│  ├─ update.md                更新/强制更新/更新脚本本身
│  ├─ saves-backup.md          存档新建/上传/备份/恢复
│  ├─ mods.md                  Mod 上传/Nexus 安装/导出
│  └─ admin.md                 面板用户与权限/日志诊断/安全维护清单（实施时新增，原方案未列）
└─ faq/
   └─ index.md                 故障排查（Steam Guard、端口不通、启动失败等）
```

## 三、内容来源映射（已完成）

不重新创作内容，而是把已有材料改写、拆分成门户页面（Markdown 搬运 + 排版微调，语气保持面向新手）：

| 门户页面 | 现有内容来源 |
| --- | --- |
| `guide/getting-started.md` | `README.md` "新手先看" + `docs/user-guide/getting-started.md` 第一、二节（后拆分为导航页，规格/部署细节移到下面两页，参考 [Miracle SDV 文档站](https://docs.miraclesses.top/quick-start/) 的"服务器选择/部署安装"拆页结构） |
| `guide/choose-server.md` | 从 `guide/getting-started.md` 拆出的"部署前确认"+ 阿里云免费试用真机截图流程 |
| `guide/deploy.md` | 从 `guide/getting-started.md` 拆出的"一键部署"run.sh 真机截图流程 |
| `guide/first-login.md` | `docs/user-guide/getting-started.md` 第四节"首次进入面板" |
| `deploy/requirements.md` | `README.md` "系统要求" |
| `deploy/quick-start.md` | `README.md` "推荐：一键启动脚本" + `docs/user-guide/getting-started.md` 第二节 |
| `deploy/nas.md` | NAS 图形化 Compose 进阶部署；默认先推荐 `deploy/quick-start.md` 的 SSH 一键脚本 |
| `deploy/windows.md` | 原系统要求页的 Windows 段落扩展为 WSL2、Docker Desktop、Linux containers、目录、部署、访问、端口、维护和排障专页 |
| `deploy/ports.md` | `README.md` "云服务器安全组" + `docs/user-guide/getting-started.md` 第五节 |
| `maintain/update.md` | `docs/user-guide/maintenance.md` "更新面板" |
| `maintain/saves-backup.md` | `docs/user-guide/maintenance.md` "存档备份"、"计划重启" |
| `maintain/mods.md` | `docs/user-guide/maintenance.md` "Mod 管理" |
| `maintain/admin.md` | `docs/user-guide/maintenance.md` "面板用户与权限"、"日志与诊断"、"安全维护清单"（原方案的 `maintain/*.md` 三页装不下这些内容，实施时新增第四页，并同步补了 `config.ts` 的 sidebar） |
| `faq/index.md` | `docs/user-guide/troubleshooting.md` 全文 |
| `handbook/*.md`（11 页） | 新创作，不是搬运；来源是直接阅读 `frontend/src/games/stardew/` 各页面组件源码（`StardewPanel.tsx` 导航、`ModsPage.tsx` 三个工作台、`ServerControlPage.tsx` 控制台命令 allowlist、`PlayersPage.tsx`、`SettingsPage.tsx`、`NewGameCreator.tsx`）+ `backend/internal/games/stardew_junimo/console.go` 命令定义 + `docs/02-backend.md`、`docs/03-frontend.md` 接手记录，确保和当前代码行为一致。玩家页踢出/封禁/白名单/权限设置在源码里明确标注"待接入"，文档已如实标注，不夸大功能完成度。 |

已用 `npm run docs:build` 验证过全部页面互相链接无死链、构建通过。

`docs/user-guide/` 三份文档定位不变：继续作为仓库内 Markdown 速查（GitHub 网页直接可读）。门户网站是面向公网用户的正式入口，内容更完整、图文更友好；后续任一侧更新，另一侧应同步核对，避免两处描述不一致（尤其是端口号、脚本地址、系统要求这类会变的数值）。

## 四、准备工作清单

- [x] 本机已安装 Node.js 20+（`node -v` 确认，实测 v22.22.2）
- [x] 对 `AnXiYiZhi/stardew-server-anxi-panel` 仓库有 push 权限
- [x] 对该仓库 Settings 有管理员权限（用于开启 Pages，实测用 `gh api` 直接开通，未走网页操作）
- [ ] （可选，换自定义域名时才需要）一个你能配置 DNS 的域名

## 五、实施步骤

### 步骤 1：本地脚手架 VitePress 项目（已完成）

`npm create vitepress@latest` 实测会解析到一个同名但无关的第三方包 `create-vitepress@0.0.6`（作者 choysen，非 VitePress 官方，生成的是过时的 `1.0.0-alpha.28`），**不要使用**。改为手动搭建骨架，效果等价于官方 `vitepress init` 向导：

```bash
cd e:/stardew-server-anxi-panel
mkdir website && cd website
npm init -y
npm pkg set type=module
npm install -D vitepress
```

然后手写 `website/package.json` 的 `scripts` 字段（`docs:dev` / `docs:build` / `docs:preview`，见步骤 2 之后的说明），并手动创建 `website/docs/.vitepress/config.ts`（步骤 2）和 `website/docs/index.md` 占位首页，而不是依赖交互式向导（该向导在非 TTY 环境下不可靠）。

已验证：`npm run docs:build` 构建成功，产物在 `website/docs/.vitepress/dist/`（注意是 `docs/` 子目录下的 `.vitepress`，不是 `website/.vitepress`，步骤 5 的 workflow 路径已同步修正）。

### 步骤 2：配置 `website/docs/.vitepress/config.ts`

关键点：`base` 必须设为仓库名（GitHub Pages 的 Project Pages 会挂在 `/仓库名/` 子路径下，漏配这一项是最常见的资源 404 坑）。

```ts
import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'Anxi Panel 文档',
  description: '星露谷物语专用服务器 Web 管理面板 - 部署与使用文档',
  lang: 'zh-CN',
  base: '/stardew-server-anxi-panel/',
  lastUpdated: true,
  themeConfig: {
    nav: [
      { text: '首页', link: '/' },
      { text: '快速开始', link: '/guide/getting-started' },
      { text: '部署指南', link: '/deploy/requirements' },
      { text: '日常维护', link: '/maintain/update' },
      { text: '常见问题', link: '/faq/' }
    ],
    sidebar: {
      '/guide/': [
        {
          text: '新手指南',
          items: [
            { text: '快速开始', link: '/guide/getting-started' },
            { text: '首次进入面板', link: '/guide/first-login' }
          ]
        }
      ],
      '/deploy/': [
        {
          text: '部署',
          items: [
            { text: '系统要求', link: '/deploy/requirements' },
            { text: '一键脚本部署', link: '/deploy/quick-start' },
            { text: 'NAS 图形化部署（进阶）', link: '/deploy/nas' },
            { text: 'Windows + Docker Desktop', link: '/deploy/windows' },
            { text: '端口与安全组', link: '/deploy/ports' }
          ]
        }
      ],
      '/maintain/': [
        {
          text: '日常维护',
          items: [
            { text: '更新面板', link: '/maintain/update' },
            { text: '存档与备份', link: '/maintain/saves-backup' },
            { text: 'Mod 管理', link: '/maintain/mods' }
          ]
        }
      ],
      '/faq/': [{ text: '常见问题', link: '/faq/' }]
    },
    search: { provider: 'local' },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/AnXiYiZhi/stardew-server-anxi-panel' }
    ],
    outline: { label: '本页目录' },
    docFooter: { prev: '上一页', next: '下一页' }
  }
})
```

### 步骤 3：搭建目录并迁移内容（已完成）

按第三节的映射表，在 `website/docs/` 下创建了 10 个内容页（含新增的 `maintain/admin.md`），把 README 和 `docs/user-guide/` 里的对应段落改写进去。`npm run docs:build` 验证全部页面构建通过、内部链接无死链。

### 步骤 4：本地预览

```bash
cd website
npm run docs:dev
```

打开命令行输出的地址（通常是 `http://localhost:5173`）逐页检查导航、侧边栏和链接是否正确。

已验证：`npm run docs:dev` 正常启动，实际访问地址是 `http://localhost:5173/stardew-server-anxi-panel/`（带 `base` 子路径），首页 `curl` 返回 200。

### 步骤 5：新增 GitHub Actions 部署工作流（已完成）

新建 `.github/workflows/docs.yml`：

```yaml
name: Deploy docs portal

on:
  push:
    branches: [main]
    paths:
      - 'website/**'
      - '.github/workflows/docs.yml'
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/configure-pages@v5
      - name: Install dependencies
        run: cd website && npm ci
      - name: Build with VitePress
        run: cd website && npm run docs:build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: website/docs/.vitepress/dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

`paths` 过滤确保改动只涉及面板本体代码（`backend/`、`frontend/`）时不会触发文档站重新部署。

### 步骤 6：仓库开启 GitHub Pages（已完成）

网页操作路径：打开仓库 `Settings` → `Pages` → `Build and deployment` → `Source` 选择 **GitHub Actions**（不要选 "Deploy from a branch"）。

实测发现这一步其实可以用命令代替，不需要网页操作：

```bash
gh api -X POST repos/AnXiYiZhi/stardew-server-anxi-panel/pages -f build_type=workflow
```

返回 `"build_type":"workflow"` 即代表开启成功。

### 步骤 7：提交并推送（已完成）

```bash
git add website .github/workflows/docs.yml docs/01-project-overview.md docs/11-docs-portal.md
git commit -m "docs: 新增文档门户网站（VitePress + GitHub Pages）"
git push
```

推送后打开仓库的 `Actions` 标签，确认 `Deploy docs portal` workflow 跑绿。首次运行成功后访问：

```text
https://anxiyizhi.github.io/stardew-server-anxi-panel/
```

（GitHub Pages 域名大小写不敏感，用户名部分习惯写小写。）

### 步骤 8（可选，后续需要时再做）：换绑自定义域名

1. 在 `website/public/CNAME` 写入你的域名，例如：

```text
docs.anxinas.dpdns.org
```

2. 在该域名的 DNS 服务商处添加一条 `CNAME` 记录，指向 `anxiyizhi.github.io`。
3. 回到仓库 `Settings` → `Pages`，`Custom domain` 填入同一域名，等待 DNS 校验通过后勾选 `Enforce HTTPS`。
4. `config.ts` 的 `base` 改回 `/`（自定义域名部署在根路径，不再需要仓库名子路径）。

## 六、维护规则

- 门户网站页面改动走和代码一样的 PR 流程，`website/**` 有改动会自动触发重新部署，不需要手动操作。
- 端口号、脚本下载地址、系统要求等会变的数值，如果同时出现在 `README.md`、`docs/user-guide/`、`website/docs/` 三处，改动时需要一起核对更新，避免用户在门户网站和仓库 README 上看到不一致的信息。
- 新增门户页面时，同步更新本文件第二节的目录规划和 `config.ts` 的 `sidebar`。

## 七、2026-07-29 未发布首页草稿撤回

- 用户否决本地重构草稿后，门户源码已恢复到当前线上基线；`theme/DocsHome.vue` 与 `theme/calm-docs.css` 已删除，没有触发 Pages 发布。
- 以后若再次探索首页方向，应从已上线版本建立独立预览；用户确认前不得覆盖正式源码、提交或发布。
- 产品页面只能引用仓库中有明确运行时或文档用途的素材。清理前同时检查字面量引用和动态模板路径；`NewGameCreator.tsx` 的宠物品种图属于动态引用，不能按“文件名无搜索结果”误删。
- 代理生成图、临时站点和 Browser QA 截图只属于一次性输出；方向撤回后应清理，不得复制进产品素材目录或在后续设计中反复复用。

## 八、2026-08-16 无公网临时 root SSH 教程

- 新增 `website/docs/maintain/temporary-pinggy-ssh.md`，面向没有公网 IPv4、无法端口转发的普通 Linux、WSL2 和飞牛 fnOS 设备，统一使用 Pinggy 免费 TCP 反向隧道提供短期 SSH 排障入口。
- 按用户要求默认提供 `root`，但不复用或永久修改系统原 sshd：教程创建仅监听 `127.0.0.1:22222` 的独立临时 sshd，强制非空密码、只允许 root、禁用转发能力；维修结束后停止精确 PID、删除独立配置并按原状态锁定或重置 root 密码。
- WSL2 明确要求临时 sshd 与 Pinggy 都运行在实际保存 `~/.anxi-panel` 的同一个发行版中，不使用 Windows `portproxy`；飞牛说明 SSH 总开关和用户 SSH 权限两层入口，并提供宿主 OpenSSH 不可用时的 Pinggy 官方容器备用方案。
- 页面包含本机预检、ED25519 指纹核验、Pinggy 地址解析、发给协助者的固定凭据/授权模板、强制清理步骤和常见错误；侧栏与深度诊断页已增加入口。
- 事实依据核对 Pinggy 官方 Usage、TCP/SSH 指南和免费时长说明，以及 Microsoft WSL 网络/systemd 文档与飞牛当前初始化/SSH 权限说明。验证使用 `cd website && npm run docs:build`，并检查内部链接与新增 Markdown 编码。
