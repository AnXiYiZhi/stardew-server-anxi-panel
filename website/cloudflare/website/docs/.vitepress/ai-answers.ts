export const quickAnswers: { question: string, answer: string, sources: string[] }[] = [
  {
    question: '几个人一起玩星露谷，服务器要几核、多少内存？',
    answer: '单个原版世界可按 1–2 人 2 核 2 GB、3–4 人 2 核 4 GB、5–8 人 4 核 8 GB 试跑。大型模组从 4 核 8 GB 起评估。多人拾取慢时，对比内外网延迟，再查单核负载、可用内存和上行带宽。',
    sources: ['deploy/requirements.md', 'blog/fix/lag.md']
  },
  {
    question: '第一次在 Linux、NAS 或 Windows 上怎么部署 AnxiPanel？',
    answer: 'Linux 或 NAS 用 SSH 登录，Windows 在 Docker Desktop 启用 WSL2 集成后打开 Linux 终端。首选文档中的 GitHub 官方命令，下载慢时改用下方的国内加速命令（https://anxipanel.cc.cd/run.sh）。任选一条执行，在菜单选 0。从可信内网访问服务器的 8090 端口，创建首个管理员。',
    sources: ['blog/start/deploy.md', 'deploy/quick-start.md']
  },
  {
    question: '面板打不开，怎么判断是容器还是网络问题？',
    answer: '在服务器上访问 `http://127.0.0.1:8090/health`，改过端口就用实际宿主机端口。返回 200 时检查访问地址、端口映射和防火墙。手机在同一局域网内用服务器内网 IP。本机也失败时先看容器状态和日志。',
    sources: ['blog/fix/access.md']
  },
  {
    question: '安装游戏时 Steam 登录卡住，怎么继续？',
    answer: '安装需使用拥有游戏的 Steam 账号。看「安装」页最上方的日志，只批准自己发起的登录，验证码只填在面板里。切换下载源时继续等待。任务明确失败并修好原因后，面板 v0.8.4 及以上可在原世界点「重试安装」。',
    sources: ['blog/start/install.md', 'blog/fix/steam.md']
  },
  {
    question: '怎么建农场邀请好友？为什么看不到 Steam 邀请码？',
    answer: '安装后点「世界列表」，进入默认世界，在「存档」点「创建并启动」。等总览显示「运行中」，好友就可用 IP 加入。v0.8.8 新世界默认隐藏邀请码。需要时，管理员在电脑「设置」或手机「更多」的世界设置中打开「在首页显示 Steam 邀请码」。停服后回到「总览」点「启用」，完成 Steam 授权，再启动世界。',
    sources: ['blog/start/invite.md', 'blog/fix/connection.md']
  },
  {
    question: '面板能打开，异地好友通过 IP 加入却超时怎么办？',
    answer: '确认目标世界运行中，给好友能从外网或同一私有网络访问的地址。游戏和查询默认分别用 UDP 24642、27015，多世界要查实际端口。云主机查安全组和防火墙，家用公网直连查路由器 UDP 转发。8090 仅供面板管理。',
    sources: ['blog/fix/connection.md', 'deploy/ports.md']
  },
  {
    question: '手机或 iPad 能和电脑联机吗？找不到合作按钮怎么办？',
    answer: '移动端有实验性多人模式，Apple Arcade 的 Stardew Valley+ 不支持。在标题画面按上上下下左右左右点叶子，再点右下角问号并关闭菜单。确认游戏版本和模组兼容后，在「合作」里用 IP 加入。',
    sources: ['blog/start/mobile.md']
  },
  {
    question: '有联机小屋，为什么提示服务器没有空闲的位置？',
    answer: '在「服务器 → 联机人数与小屋设置」核对人数上限。两位好友加托管主机至少要 3 个位置。再查是否有未认领的小屋，离线角色仍可能占用小屋，切勿直接删角色。仅一人报错时先比对游戏、SMAPI、模组及前置版本。',
    sources: ['blog/fix/cabins.md']
  },
  {
    question: '旧存档怎么迁移到服务器并保留原房主角色？',
    answer: '过夜保存后停服，备份并导出现有农场。保留原档，单独压缩一个农场文件夹为 ZIP，内含同名主文件和 SaveGameInfo。预览核对农场及日期，选「保留原主机角色给玩家使用」，填原房主的 Steam64 或 GOG 数字 ID 后导入。',
    sources: ['blog/manage/saves.md', 'blog/fix/import.md']
  },
  {
    question: '睡觉过夜时黑屏，重连后进度回退怎么办？',
    answer: '先核对世界和最近保存的游戏日期，检查在线及等待加入的玩家、房主自动托管状态，重启前保留日志。需要恢复时让玩家下线，停服并导出现档，再比较「游戏日回档」和「其他备份」的日期。回档会覆盖当前存档。',
    sources: ['blog/fix/overnight.md', 'handbook/saves.md']
  },
  {
    question: '服务器装了 Mod，好友也装了同步包，为什么没有效果？',
    answer: '按模组作者的多人说明核对安装端、当前存档启用项及前置。Windows 玩家首次安装或更新 SMAPI 用完整同步包，模组更新包不含 SMAPI 安装器。启动后看 SMAPI 是否加载目标模组，再到「玩家 → 查看上报 Mod」比对版本。',
    sources: ['blog/manage/mods.md', 'blog/manage/sync.md']
  },
  {
    question: '旧版面板怎么升级？升级后还要迁移游戏实例吗？',
    answer: '先导出各世界存档并核对模组兼容性。v0.7.2 及更早版本先升到 v0.7.3，再从「更新中心」升级面板。断线时等自动重连，避免重复提交。确认面板版本后点「检查升级范围」，只迁移列出的待升级世界。',
    sources: ['blog/manage/update.md', 'maintain/update.md']
  },
  {
    question: '排查失败后，去哪里找日志、提交反馈和查询进度？',
    answer: '在「任务与日志」按出错时间找到第一条明确报错。提交到反馈中心时附版本、复现步骤和影响范围，遮住账号、地址、密钥及邀请码。完整诊断包留在本机。单独保存查询码，用「查询进度」查看回复，丢失后无法通过昵称找回。',
    sources: ['maintain/report-issue.md', 'handbook/jobs-logs.md']
  }
]
