# AGENTS.md

## Git 单主线硬规则

- 本项目所有功能、修复、文档、测试和发布工作只能直接在本地 `main` 上进行，并同步到远端 `origin/main`。
- 禁止代理自行创建、切换或保留任何非 `main` Git 分支，也禁止为任务或发布自行创建额外 Git worktree。除非用户在当次请求中明确要求特定分支，否则不得使用功能分支、发布分支、临时分支或 PR 分支。
- 发布 tag 必须指向从干净且与 `origin/main` 同步的 `main` 构建并通过候选门禁的精确提交。自动发布要求候选仍是 `origin/main`。仓库所有者人工签核时可沿用主线祖先候选，前提是当前 `origin/main` 与候选的差异仅涉及签核入口限定的发布控制文件。不得从其它分支创建 tag，也不得移动已有 tag。
- 发现历史非 `main` 分支或 worktree 时，先确认其有效提交已进入 `main`，再删除对应 worktree 和本地/远端分支；不得因清理分支丢失未合并提交或未提交文件。

## 工作开始前

大型长期文档、接手记录和错题本先用 `rg -n` 定位任务章节，再按精确行段读取；每份文档独立输出，单次不超过 80 行且总字符不超过 9500；长行补丁优先只读新增行与必要短上下文，不合并长期文档 diff，不能只按行数推断预算。输出被截断时只补读缺失范围，不将截断内容视为已读，也不再次批量整读。

长期文档读取不与源码或其它长期文档合并输出；错题本检索默认 `rg -n -m 8`，定位到章节后只读该短段，避免宽模式命中长行耗尽输出预算。

目录检索中的 `rg -m` 只限制每文件命中数，不限制聚合总量；目录查询必须先完整捕获输出并保存原退出码，再全局限量投影，或先用 `rg -l` 取得精确文件库存后逐份限段读取。

对单个源码文件使用 `func|log|error|phase` 等宽关键词时也须先捕获输出与退出码，按函数定位精读；不得直接输出全部命中。源码路径必须来自本轮文件清单或已确认命中，不能按常见目录结构猜测。

同一任务复发目录检索截断后，余下内容检索限定为已确认的单个文件及精确短行段；扩展库存只允许完整捕获 `rg --files` 并保存退出码后在内存限量，不再直接输出目录内容检索。

每次工作开始前先阅读 `docs/01-project-overview.md` 和 `.agents/error-notebook.md`，再按任务范围阅读：

- 后端任务：`docs/02-backend.md` 和 `docs/backend-handoff/` 下最新的后端接手文档。
- 前端任务：`docs/03-frontend.md` 和 `docs/frontend-handoff/` 下最新的前端接手文档。
- 前后端联调任务：`docs/06-integration.md`。
- 路线、排期、已完成状态：`docs/08-future-roadmap.md`。
- Docker 镜像、部署、发布：`docs/09-image-build.md`。

修改或新建功能时，优先寻找 Junimo 容器已有能力进行通信，不要绕过 `stardew_junimo` driver 直接在 API 层堆 Stardew 逻辑。

## 项目接手文档规则

每完成或修改一个功能，都必须同步更新对应长期文档：

- 后端功能：更新 `docs/02-backend.md`、最新后端接手文档，并在 `docs/08-future-roadmap.md` 标记状态变化。
- 前端功能：更新 `docs/03-frontend.md`、最新前端接手文档，并在 `docs/08-future-roadmap.md` 标记状态变化。
- 跨端接口或联调：更新 `docs/06-integration.md`。
- 镜像、部署、发布流程：更新 `docs/09-image-build.md`。
- 官网有两个部署目标。`website/` 推送后自动部署 GitHub Pages。用户访问的 `https://anxipanel.cc.cd/changelog` 由独立 Cloudflare Worker 提供，更新说明需同步至该站的文档副本。按 `docs/09-image-build.md` 的官网核对步骤分别验收两个地址，记录各自结果。
- 后期暂缓事项：更新 `docs/07-later-optimizations.md`。

接手文档至少记录：改了什么、影响哪些接口/文件、如何验证、下一步注意事项。不要只更新 README；README 面向使用者，接手文档面向下一位维护者。

## 正式版本与 Tag 发布硬门禁

任何创建、移动或推送 `v*` tag，更新 `latest`，推送正式镜像，或创建 GitHub Release 的工作，都必须先完成以下门禁。目标是用一次不可变候选证明“新旧功能没有回归、上一正式版能从 Web 一键升级”，不再为未变化链路机械重复长门禁。

1. 发布前在 `docs/09-image-build.md` 写出本版变更清单、受影响链路和本版专项矩阵。专项矩阵只覆盖本版新增或修改功能的正常路径、关键边界、权限安全、幂等/恢复、数据完整性与资源清理；与本版无关的历史故障不重复手工注入，由既有自动化回归负责。
2. 正式候选只能从工作树干净、与 `origin/main` 完全同步的本地 `main` 构建，版本、完整 commit 和 UTC build date 必须固定。影响镜像或正式部署资产的提交推送到 `main` 后，由 `.github/workflows/release-candidate.yml` 自动取最新正式版并递增补丁版本；手动 dispatch 只用于明确覆盖 major/minor 版本或受控重试。Windows Docker Desktop 本机复现使用 `pwsh -NoLogo -NoProfile -File scripts/release-candidate.ps1`，Linux/CI 使用 `scripts/release-candidate.sh`。所有测试使用任务专属 Compose project、容器、网络、端口、bind 和 volume，不得使用生产数据或长期凭据。
3. 同一版本和 commit 只允许一个待发布候选身份。候选完成测试后以 `candidate-<version>-<sha12>` 推到 GHCR，并把精确 digest、版本、commit、build date、上一正式版和候选 workflow run 写入不可变候选证明 artifact。任何会改变镜像内容、运行契约或测试输入的提交都会使旧证明失效；纯 tag、Release 说明和发布后证据不得触发重建。
4. 候选代码门禁始终包含后端 test/vet/build、前端状态回归与 production build、脚本测试/ShellCheck、兼容清单、updater/Docker integration。网站只在 `website/**`、公开文档或 README 变化时构建；SMAPI 真实下载、远程制品和 Junimo 长 integration 只在运行栈清单或对应实现变化时执行。跳过必须由 `scripts/run-release-gates.sh` 基于上一 tag 到候选 SHA 的路径差异自动判定，不能凭口头判断。
5. 每个候选必须完成全新安装、`/health`、`/api/version`、未初始化状态和 Panel 重启冒烟；本版新增或修改功能至少有一条真实 Docker E2E，并在升级得到的新 Panel 上再次验收。未变化旧功能由全量自动回归覆盖，升级后再抽验初始化/用户、实例、存档/Mod/备份等受影响的核心状态。
6. 必须从“当前上一正式版”通过真实 Panel Web API 完成更新检查、dry-run、管理员确认、apply、预期断线重连和终态恢复，验证 SQLite、初始化状态、任务相关长期数据、非目标游戏容器/volume 及 Panel 重启后的状态。必须对同一候选引用注入一次 unhealthy 目标，确认 `failed_rolled_back/health_check_failed` 和旧版恢复。不能用直接调用 updater、手工改 Compose 或仅 `docker compose up` 替代这条验收。
7. 默认不再每版测试更老版本。只有本版改变数据库迁移、部署格式、运行栈、长期数据结构或跨版本兼容逻辑时，才增加“受影响的最老支持版本 → 候选”一条代表升级；版本边界必须来自迁移代码和长期文档。Control/SMAPI/Junimo/网站未变化时不重复对应真实长链。
8. Tag 必须是 annotated tag，指向候选证明中的完整 commit。候选 workflow 成功后，`.github/workflows/release-after-candidate.yml` 只在该 commit 仍等于 `origin/main` 且自动流程要求的专项回执齐全时创建 tag 并启动正式提升。仓库所有者可按下述人工入口签核同一候选。`.github/workflows/release.yml` 只能提升候选证明里的精确 digest 到三仓正式版本和 `latest`，禁止重新 build。三仓六引用 digest 与 OCI 元数据必须一致，回拉一个正式仓库的镜像验证 health/version。
9. 候选 workflow、任一必跑自动门禁、真实 Web 升级、unhealthy 回滚、digest 提升或正式冒烟失败时停止发布。只重跑失败及其受影响的下游步骤。候选输入未变化时复用已经成功的独立门禁。
10. 发布完成后把候选 workflow ID、正式 release workflow ID、唯一 digest、选择/跳过的矩阵、实际耗时、故障和资源清理结果写入 `docs/09-image-build.md`、对应接手文档和路线图。发布后证据提交不得移动既有 tag，也不得使已经发布的同 digest 候选重新走门禁。

自动发布需要真实 Docker 专项回执。仓库所有者可明确批准精确候选，通过 `release.yml` 的 `manual_signoff` 输入提交验收证据 SHA256 与缺少候选回执的检查项。工作流保存独立人工签核 artifact，并在 tag 中记录签核运行。人工签核仍要求候选 workflow 成功、当前主线身份检查、三仓 digest/OCI 核验和正式冒烟。发布控制提交若需沿用已验证候选，使用现有 `[manual-release-candidate]` 标记，并核对实际差异范围。

## 命令执行与编码错题本

- 复用 HTTP 验收夹具前，先按对应接口源码核对成功状态码和 JSON 包裹结构（例如任务详情为 `{"job": ...}`）。写请求接受后先保存原始状态码、operation/job/update ID，再做后续断言；断言失败必须先只读核对同一操作，禁止按旧脚本的错误假设重发动作。`wait` 结果必须先读取终态，再决定是否需要下一次写操作，不能在同一编排里预排重试。
- Stardew 实例 Stop 接口返回 `202 {"ok":true}`，没有 jobId。验收先保留旧 jobs 列表，保存原始响应后只选择此次唯一新增的同实例 `stop` 任务，再追同一 job 到终态和实际容器状态；禁止合成响应 jobId。Panel 已更新后的 `legacy_full_stack_confirmation_required` 可能是后台只读 Noop 核验期间的 GET 投影，必须按实际生产尝试预算观察同 apply，再判定是否拒绝。

GitHub Actions 状态和制品查询优先使用已认证的 `gh api` 或 GitHub 连接器，避免共享匿名配额限制。GitHub 只读状态/制品查询遭遇 EOF 等瞬时网络错误时，使用同一 run ID、artifact 名或精确引用最多三次有界重读。监控失败不代表 workflow 失败。不得把只读重试用于 dispatch、取消、tag、push、Release edit 或镜像提升。写操作响应不确定时先核对外部实际状态。

项目级错题本固定为 `.agents/error-notebook.md`。它是每次工作的必读输入，不是任务结束时可选的复盘。

- 命令、Shell、工具选择、路径、权限、环境、编码、换行或引号导致非预期失败时，先判断根因，再修改执行方式；禁止不改变假设地重复同一失败命令。
- 找到正确方式后，必须在继续同类操作前或至少在本次任务结束前更新错题本。记录日期、环境、错误命令或模式、症状/退出码、根因、正确命令或做法、预防检查和适用范围；所有密码、token、cookie、私有 URL 参数必须脱敏。
- 已有同类条目时更新“最近复发/补充”，不要堆重复条目。某错误重复出现两次，必须把预防规则提升到 `AGENTS.md`、脚本、测试或自动门禁，不能只继续记笔记。
- 产品测试按预期发现的业务失败不必逐条记；但测试命令写错、环境选错、乱码、误用 Shell、清理范围错误等执行问题必须记录。
- 任务交付前检查本次是否出现新的执行类错误；若有但错题本未更新，任务不得标记完成。
- 多代理协作只需即时状态时使用 `list_agents`；调用 `wait_agent` 等待结果时 `timeout_ms` 必须不低于工具 schema 的 `10000` 最小值，不得用短轮询试探参数边界。
- Codex Desktop 任务工具固定使用服务端分页上限：`list_threads limit<=50`、`read_thread turnLimit<=10`；需要更多任务或更早历史时只使用响应游标分页，不得试探更大的单页参数。

## Shell、工具与文件编码约定

- 停止关联进程前先快照精确 PID、可执行路径与归属；父进程退出可能使子进程在检查后自行退出，允许已确认退出的目标，但不能跳过对仍存活进程的归属检查。强制停止后用有界 `WaitForExit` 确认，不立即假定整个进程组已消失，也不对已退出的 Process 对象继续读取延迟获取的 Path。

### 生产 SSH

- Windows 当前用户已持久安装 `Posh-SSH 3.2.7`，模块路径为 `C:\Users\anxi\Documents\PowerShell\Modules\Posh-SSH\3.2.7`。连接飞牛服务器时优先在 PowerShell 7 中使用 `New-SSHSession`、`Invoke-SSHCommand` 和 `Remove-SSHSession`，不要再临时安装 Paramiko、Plink 或其它 SSH 客户端。
- 飞牛连接参数固定为主机 `121.40.29.22`、端口 `22000`、用户 `cz`。只使用用户在当前会话明确提供的密码构造内存中的 `SecureString`/`PSCredential`；密码不得写入本文件、脚本、PowerShell profile、环境持久化、日志或 Git。每次操作必须在 `finally` 中关闭 SSH session。
- 默认采用用户名密码认证。除非用户在当次请求中明确要求，不得创建本机 SSH 密钥、上传公钥、修改服务器 `authorized_keys` 或切换为密钥认证。首次主机指纹只允许在已核对目标主机时用 `-AcceptKey` 接受，后续不得绕过主机密钥校验。
- 普通只读或非交互命令使用 `Invoke-SSHCommand`；必须输入 `sudo` 密码时使用受控 `New-SSHShellStream`，密码只写入该会话流且不得回显或拼进远端命令行。传给 SSH 的 PowerShell 双引号字符串中禁止出现远端 `$变量`、`$()` 或反引号命令替换；简单探针改用不需要远端插值的独立命令，复杂远端诊断写任务专属脚本或使用 UTF-8 base64 载荷，避免 `pwsh → SSH → sh` 多层转义。
- Posh-SSH 3.2.7 创建 ShellStream 的终端尺寸固定使用 `-Columns/-Rows`（或已验证的 `-Width/-Height`），禁止使用不存在的 `-TerminalWidth/-TerminalHeight`；模块版本变化或首次使用其它参数时先以 `Get-Command New-SSHShellStream -Syntax` 核对当前契约。

- Windows 上所有 PowerShell 命令使用 PowerShell 7：`pwsh -NoLogo -NoProfile -Command '& { ... }'`，禁止调用 `powershell.exe`。外层使用单引号脚本块，避免父 PowerShell 提前展开 `$变量`；路径操作优先 `-LiteralPath`。调用 `git`、`go`、`npm`、`docker`、`python` 等原生命令后显式检查 `$LASTEXITCODE`。禁止为压缩单行而删除 PowerShell 关键字、cmdlet 与参数之间的空白；`throw 'message'`、`exit $LASTEXITCODE`、`Get-Content -LiteralPath` 必须保持明确分词，不能写成会被解析为新命令名的连写形式。关键清理包装器应设置 fail-fast 或把安全断言拆成可读语句，不能让非终止解析/命令错误被后续成功掩盖。
- PowerShell 内联探针与脚本都不得把 `$HOME`、`$CODEX_HOME`、`$PID`、`$Host` 等内建或已占用的变量名用作赋值目标、参数或循环变量。名称不区分大小写，首页 HTML 用 `$landingPageHtml`。批量生成命令在发送前检查变量名，任务脚本用 AST 预检绑定。
- PowerShell 双引号中的变量插值一律写成 `${name}`，不得使用 `$name` 后再连接冒号、连字符、字母、路径片段或 tag；错误分支、日志文本与只读诊断字符串同样适用，防止 `$ref:` 等内容在命令执行前被解析为作用域变量。
- 通过 `functions.exec` 的 JavaScript 模板字符串承载 PowerShell 或 Bash 时，载荷中禁止出现未转义的反引号或 `${`；它们会先被外层 JavaScript 解析。PowerShell 简单变量输出应让 `$name` 处于明确边界；确需 `${name}`、PowerShell 反引号、Bash 参数展开或字面量 `${` 时，改用普通 JavaScript 字符串、字符码或任务专属脚本，不得继续内联模板载荷。
- `functions.exec` 编排层一旦出现 JavaScript `SyntaxError` 或 PowerShell parser error，视为零执行并停止在原载荷上局部续写；必须重新复制已验证的最小 `tools.exec_command({ cmd, shell, workdir, yield_time_ms, max_output_tokens })` 骨架，只填入完整命令，发送前逐字段检查不存在自然语言、未完成占位符或无效数组下标。
- PowerShell 中原生命令的可执行名必须直接处于命令位置（如 `rg ...`），或通过调用运算符执行字符串/变量（如 `& $rgExe @args`）；禁止把可执行名和参数生成成相邻的独立字符串字面量（如 `'rg' '-n' ...`），该形态只会在解析阶段报错。批量生成命令时优先生成参数数组并调用一次，不拼 PowerShell 源码文本。
- 嵌套 `pwsh -Command` 或 `functions.exec` JavaScript 字符串中的文本检索默认拆成多次 `rg -F` 或使用 `Select-String -SimpleMatch`；模式本身含单双引号、反引号、括号或复杂字符类时不得继续内联 `rg`，改用 `Select-String -SimpleMatch`、读取已知行段或任务专属脚本，避免外层解析把模式截断成路径参数。
- 原生命令失败后若还要运行 `docker logs`、`inspect` 等诊断，必须先把原始 `$LASTEXITCODE` 保存到任务专属变量，诊断完成后退出该保存值；不得在其它原生命令之后再直接 `exit $LASTEXITCODE`。长运行服务先做有上限 readiness 轮询。
- 原生命令输出不得直接管道给 `Select-Object -First` 等提前终止消费者；先完整捕获输出并立即保存退出码，再对内存结果限段投影，避免只读查询因断管误报失败。
- Docker `inspect` 需要读取嵌套 label、数组或多个字段时，必须输出完整 JSON 并由 PowerShell `ConvertFrom-Json` 投影；禁止在多层 PowerShell 命令中拼接带引号或反斜杠的 Go template。只有经过独立探针的单个无引号字段才可使用 `--format`。生产投影除 `Config.Env` 等凭据外，还必须默认剔除匿名 volume hash、容器/网络完整 ID、存档 GUID 和玩家关联标识；只输出完成判断所需的布尔值、类型、计数或脱敏短形态。
- 私有测试证据与日志同样执行最小投影：禁止对 `private-*` JSON/归档目录宽模式 `rg` 后输出整行对象，禁止用“Loaded”等宽日志词输出含存档/角色标识的上下文。按已知JSON契约读取并只投影必要布尔、计数、状态或脱敏错误；首次路径/字段不明确时先输出键名/条目类型，不能把整个私有对象当作诊断文本。

  只读native intent不得持久化含非目标完整ID的argv或通用exception全文；参数只留SHA/个数，host container、volume与daemon标识用SHA投影。完整值仅在内存做精确集合比较，任务精确目标仅在受保护private plan和必要native动作记录保留。
- Windows 发布夹具不得把 Python `-c`、内联 JSON、正则、`find -printf`、`cut` 或其它含多层引号的逻辑继续嵌入 `pwsh → docker exec → sh -c`。优先直接传递单个命令及独立参数；确需多步逻辑时使用 `apply_patch` 创建任务专属脚本后执行，并先探测 BusyBox/GNU/OpenSSL 等实际能力，禁止靠猜测 flag。
- PowerShell 通过 `ConvertFrom-Json` 或 `Invoke-RestMethod` 读取 ISO 8601 时间时，不得直接与原始字符串比较；先确认值类型，统一转为 UTC 并以不变区域格式规范化，再做精确断言。

  快照接收器比较对象时按Ordinal键无序、数组原序及typed值精确；不能直接重序列化Hashtable后以JSON字节hash比较。只有契约明确的根采样时间可单独核UTC/单调/不未来，其余字段与Config/HostConfig原hash严格保持。effective Mounts只在Destination唯一且数量相等后排序完整对象，禁止对其它数组做集合化。
- PowerShell 的语句形式 `foreach (...) { ... }`、`if (...) { ... }` 不能直接接管道；需要继续传给 `Format-Table`、`ConvertTo-Json` 等命令时，先用 `@(...)` 收集输出，或改用 `ForEach-Object`。工具调用中的单行批处理默认使用 `ForEach-Object`，不要写语句式 `foreach` 后再接管道。

  JSON 对象成员数必须先以 `@($object.PSObject.Properties)` 物化数组，再读取 `.Count`；不得直接用属性集合的 `.Count` 触发成员访问枚举。命令输出计数前先剔除 null/空白，并独立检查原始退出码。
- Bash 脚本必须在 Git Bash、WSL2 或 Linux 容器中执行，发布一致性测试优先 Linux 容器。Windows 当前 PATH 的裸 `bash`/`Get-Command bash` 可能命中没有发行版的 WSL relay，不得先执行 PATH `bash` 试错。使用 Git Bash 时，先确认 PowerShell 实际调用的单个 Git Application 的绝对路径，再从其真实安装根反解并验证 `bin\bash.exe --version`。`Get-Command git -CommandType Application` 可能返回多个候选，不得用集合的 `.Source` 拼接路径。脚本保持 LF，并运行 `bash -n`、功能测试和 ShellCheck。不要把 Windows `cmd`/PowerShell 的转义规则混入 Bash 命令。
- Python 必须先确认解释器：Windows 上运行 `Get-Command python` 并执行版本探针；若不可用或返回 `9009`，立即改用工作区依赖提供的精确 Python 路径或已验证的 `py -3`，不要继续重试 Store alias。使用 Pillow 等额外依赖前分别验证模块可用性，优先使用工作区 bundled runtime；读取/写入仓库 UTF-8 文本必须显式指定 `encoding='utf-8'`，不能仅设置 stdout 编码。CI 使用 workflow 明确配置的 Python。 Windows Python向工具输出Unicode文档/日志时，入口须显式sys.stdout.reconfigure(encoding="utf-8")；文件UTF-8不能代替stdout契约，编码失败只复读同一只读输入，不重跑业务。

  SQLite连接必须finally显式close；connection context manager不负责关闭。校验已quiesce快照的WAL-mode原DB时，先证明源/归档主DB字节相同及WAL/journal为空，再在task临时文件用mode=ro&immutable=1/query_only核验；不得改DB头/源sidecar或用immutable跳过有数据的WAL。SHM非空只能按已证实形态单独判断。
- Docker 操作前先运行 `docker info`；Docker Desktop 未启动时先启动并轮询就绪。临时资源必须使用任务专属前缀/label，创建前查重，清理前核对归属；禁止 `docker system prune`、`docker volume prune` 或模糊批量删除。`golang:*-alpine` 中执行 Go 命令使用 `sh -c`，不要用可能重置 PATH 的 `sh -lc`。

  清理许可必须来自原批准身份、seed、Compose resolved name和明确生产操作链，不能将当前所有volume或mounted集合自授为删除目标。镜像声明自动卷须逐项核固定image/config、exact目标holder、0foreignholder及创建归属；历史Stopped上下文只按显式完整指纹保留。optional宿主缓存可不清理。已完成Stop/快照后失败只续尚未发出的动作，原intent/失败/归档保持。
- Junimo driver 的一次性 helper 如需显式 root 权限，必须使用数字 UID/GID `0:0`，不得依赖镜像 `/etc/passwd` 中存在 `root` 用户名；使用固定镜像默认用户的 helper 仍须核实实际镜像身份。修复此类问题必须一次审计该 driver 的全部 helper，并在固定目标镜像上覆盖支持 Mod 同步、JunimoServer 提取和 SMAPI 安装冷路径；已有 SMAPI stamp 导致跳过安装不能算冷路径通过。Steam 登录与手机确认按用户已验收范围复用，不为 helper 验证重复触发。
- Windows Docker Desktop 大镜像构建、导入和 DinD/游戏副本矩阵启动前，必须检查宿主 C 盘及已确认的数据盘可用空间；C 盘至少预留 10 GiB，并按并发镜像、源卷、staging 和备份预算追加余量。不得只看 VM 内虚拟磁盘总容量。空间不足或 daemon 报只读文件系统时停止新夹具，保留精确容器/卷/进程与日志，不重放创建、load 或重启；禁止清理无关缓存/用户数据、全局 prune，或未经当次明确授权重启承载其他容器的 Docker Desktop。
- 正式候选预取上一正式版和固定 fixture 镜像时，每个精确引用必须使用最多三次的有界 `docker pull`，单次 GHCR/Docker Hub token、TLS 或 EOF 失败不得直接判成镜像缺失；成功后必须 `docker image inspect` 再打包进入隔离 DinD。重试不关闭 TLS/认证、不改变引用，也不得重放 push、tag 或 workflow dispatch。
- 本地 Vite、VitePress、Python HTTP 等长运行预览服务必须直接作为可等待的 `shell_command` cell 运行；Windows 当前策略会拒绝嵌套 `pwsh` 中用 `Start-Process` 派生后台预览，禁止再次使用该形态。工具超时或终止 cell 后不得假定子进程已退出。启动前同时检查 `Get-NetTCPConnection -State Listen` 和 `netsh interface ipv4 show excludedportrange protocol=tcp`，默认端口也必须不在排除范围内；清理后再次检查精确监听端口，不能把同号 outbound/Bound 连接误判为服务残留。清理时同时核对 PID、进程名、工作区命令行和端口，只停止本任务拥有的进程。
- 正式发布门禁不得在同一个工具编排调用中以 `Promise.all` 等方式并发启动多个长运行 Shell；必须逐项使用可等待、可取得完整退出码与输出的独立调用。编排层异常、超时或提前返回后，先核对精确宿主进程、容器和 volume，再决定恢复或重跑，禁止在终态未知时重复启动同一门禁。
- 长测试预期输出超过工具预算时，启动前先确定任务专属完整日志路径；Go 整包优先 `go test -json` 落盘，再向工具投影失败用例、包终态和退出码。不能仅依赖工具截断后的输出或 `--rm` 容器结束后的日志恢复；失败原因未完整读取前不宣称已定位，也不机械重跑独立通过的检查。
- 每次启动新的 Go 竞态测试容器后，在同一容器内核对 `go env CGO_ENABLED CC` 并用对应编译器完成最小编译链接探针，再运行 `go test -race`。Go 缓存卷不能证明当前容器已有 C 工具链。
- pwsh 调用已编译 Go 测试二进制（包括 `docker exec`）时，带点参数必须整体引用并放入参数数组，使用 `'-test.v'`、`'-test.run=完整模式'`、`'-test.timeout=10m'` 等独立元素，禁止裸传被拆为 `-test`。读取仍在写入的 JSONL 日志时只投影已完整且通过 `Test-Json` 的行，等原 session 退出后核对完整日志与退出码。
- 自定义 `docker top` 列必须包含 PID，默认使用 `docker top <name> -eo pid,comm,etime,state,pcpu`，不要把可能含凭据的完整进程参数写入日志。
- pwsh 给原生命令动态展开参数时，使用 `[string[]]$argv = @(if (...) { ... } else { ... })` 物化整个分支并检查元素个数，避免单项被拆成字符。双向传输 DinD 文件前先核对挂载，运行时 `/tmp` 为 tmpfs 时改用显式共享目录或经 SHA-256 核验的原生字节流，禁止依赖 `docker cp` 看到该挂载。
- Windows `exec_command` 内部 `Start-Sleep`/轮询等待必须明显短于对应 `yield_time_ms`，禁止用 30 秒 sleep 吃满 30000 ms 工具上限；状态复查默认立即查询。长命令返回 session 时必须保留完整返回对象并用 `write_stdin(session_id)` 续接，不能只投影 output 或把缺失 exit code 当失败。
- Windows 上 `npm ci` 若因现有 `node_modules` 文件锁报 `EPERM`，不得强删目录或反复重试；改用与发布版本一致的 Node Linux 容器和独立 `node_modules` volume 完成门禁，再按精确名称清理测试 volume。
- 进入任一 Node 子项目执行门禁前必须先读取该目录当前 `package.json.scripts`，只能调用实际声明的脚本；不得把相邻 package 的脚本名直接复用。官网正式构建入口是 `website` 下的 `npm run docs:build`，不是 `npm run build`。
- 前端洁净发布门禁必须把完整仓库挂到容器内稳定根目录，并从 `<repo>/frontend` 运行；`test:responsive-layout` 会读取仓库根 `.github/workflows`，禁止只挂 `frontend/` 后把它误解析成 `/.github`。`frontend/node_modules` 与 `frontend/dist` 使用任务专属独立 volume。
- `TestSMAPIArchiveRealDownload` 会断言 Linux `0600` 权限，正式发布门禁只能在任务专属 Linux 容器与独立 Go module/build cache 中运行；禁止先在 Windows 宿主试跑并把必然的 `0666` 当成产品失败。其它涉及 `Mode().Perm()`、UID/GID、symlink 或 Unix socket 的发布测试同样先选择目标 Linux 文件系统。
- 应用内 Browser 验证本地 Vite/VitePress 时使用 `domcontentloaded` 后等待唯一可见 DOM，不使用当前后端不支持的 `networkidle`；导航断言只传文档支持的精确 URL，不能传正则/predicate。静态站的精确目标必须从当前 DOM `href` 与实际 SPA/普通文档路由模式解析，不得硬编码 `.html` 规范化假设；主测试与 A/B/补充脚本共用同一目标契约。VitePress 的复合链接可能含图标/箭头，标题 accessible name 可能附带 permalink；定位前先读 DOM snapshot，链接优先用唯一 role/href，标题顺序从 `main h1/h2` 可见文本或首文本节点断言，禁止把肉眼主文案直接传给 `exact:true` 重放已知超时。窄屏固定导航页面不得用 `fullPage` 拼接截图判断渲染，必须结合普通视口截图与 root/body `scrollWidth <= clientWidth` 度量。

  VitePress SPA导航的URL匹配与main可见都不能单独代表目标正文就绪；须等待该精确目标独有h1/正文anchor，再采样可见文本。导航/诊断超时先保存fresh URL、h1及最小DOM状态，用当前exact href核对，不以旧main误判产品或重放已接受业务。

  本项目VitePress官网的SSR目标h1可见仍可能早于客户端挂载；该官网console/lifecycle验收须同时等当前Vue运行时的__vue_app__已挂载、目标独有h1与2次requestAnimationFrame，再记录导航事件。其它框架须先核对自己的客户端就绪契约。保留原console告警，用受影响生命周期的显式只读续接闭合；未证实的Vue内部来源保持未定，不能删告警或重跑独立通过的内容检查代替定位。
- 带装饰字符的卡片标题同样不得用肉眼主文案加 `getByText(..., { exact: true })` 作为就绪条件。首次无匹配后读取 fresh DOM，并按实际唯一 heading、按钮或已确认区块 selector 验证；AX 中拆开的文本不代表 DOM 元素的完整 textContent。
- Browser/API夹具等待异步新任务时，发起动作前先记录旧operationId/jobId/updateId；等待条件必须同时核对本次ID和目标阶段，不能把上一次failed/succeeded当作新请求的终态。幂等预检仅在明确读取当前未授权、已准备好的同一计划后复用；请求超时或页面提前关闭时先只读核对持久状态，不重放确认。下游仅在准备进程成功退出且本次就绪artifact存在后启动；未来日志先Test-Path再读取。
- Panel版本/health和helper升级成功不代表异步实例Prepare已完成。升级夹具断言迁移结果前，必须按生产顺序有界只读等待对应实例的明确状态；等待期间持续核对容器、长期数据与禁止出现的安全标记，超时只保存安全诊断，不补写预期值或重复apply。
- Bash负向断言必须显式检查返回值，例如 `if grep ...; then exit 1; fi`；不得把裸 `! command` 与 `set -e` 组合当成自动失败门禁。被 `if` 调用的函数内部也须显式传播关键失败，不依赖errexit。
- 真实Web故障E2E的浏览器、观察器与总测试时限必须覆盖实际执行进程的生产健康门禁、准备及回滚预算。测试进程driver参数不影响Docker内Panel的默认值；开始前先读实际生产配置。观察超时只代表监控不足，先核对原op/hash/命令与资源状态，再续接只读核验，不重发确认/保存/故障，也不为缩短验收降低生产安全等待。
- 应用内 Browser 从移动壳恢复桌面验收时不得把 `viewport.reset()` 当成路由或断点恢复保证；必须显式设置已知桌面宽度、重新导航到精确目标 URL、读取当前 DOM snapshot 确认 shell/route，再等待桌面专属 heading。后端重启、HMR reload 或移动壳自动改写内部路由后同样执行此顺序，禁止直接复用上一视口的 locator 假设。
- 应用内 Browser 的响应式视口覆盖固定先从当前 browser 读取 `browser.capabilities.get("viewport")`，再调用 capability 的 `set({ width, height })` / `reset()`；禁止猜测 `tab.viewport`、`tab.playwright.setViewportSize()` 或其它 Page 级接口。页面只读 `playwright.evaluate()` 不得用 DOM 构造器 `instanceof`、命令式 `.click()`、页面全局写入或未确认存在的 `performance` 做测试编排；交互使用 locator/CUA API，evaluate 只返回当前调用内可序列化的只读状态。
- 应用内 Browser 当前截图接口固定使用 `tab.screenshot({ fullPage: false })` 并用 `nodeRepl.emitImage` 展示；`tab.playwright` 只用于 DOM/locator，禁止使用不存在的 `tab.playwright.screenshot()`，即使上层技能示例这么写也以 runtime API 为准。
- 收到 Browser comments 或页面区域标注后，任何 locator 点击都必须立刻用 URL、ARIA 或 fresh DOM snapshot 核对效果；一次点击无变化时停止重放，先确认仍处于原状态，再对原生可访问按钮使用 `press("Enter")` 等已文档化的键盘等价路径。标注态下的指针无效不得直接归因为产品点击缺陷。
- 应用内 Browser 的持久 tab 引用跨用户中断、turn 或自动清理后可能失效。关闭、读取或继续操作旧 tab 前，必须先用当前 browser 的 `tabs.list()` 按 id 核对仍存在；缺失时直接丢弃旧引用并按需要重新取得标签，不得对已知 stale 引用重放 `url()`、`close()` 或其它操作。
- 精简容器运行项目门禁前必须核对子进程依赖：VitePress `lastUpdated` 构建使用 Node Alpine 时先安装 `git`；兼容矩阵需要 Docker CLI 与 buildx，updater/runtime Docker integration 需要 Docker CLI 与 Compose；挂载任务允许的 Docker Socket 后仍必须先通过相应 `docker version`、`docker buildx version`、`docker compose version` 探针。第三方 lint 镜像首次使用前先 inspect Entrypoint/Cmd，ShellCheck 命令必须显式调用 `shellcheck`。
  FIFO/Unix 真实门禁还必须先证明 GNU `timeout` 支持 `--kill-after`，且完整 `setpriv` 支持生产使用的 `--reuid`、`--regid`、`--clear-groups`；不能仅凭 `command -v` 命中同名 BusyBox applet 就认为依赖满足。版本与实际参数能力探针均须保留，不能修改产品脚本绕过 GNU 门禁。
- GitHub-hosted runner 上的发布工具先以精确 runner image 官方 software readme 和 `command -v`/版本探针为准；已预装的 Skopeo、Docker、gh、jq 等不得在正式提升里再次即时 `apt-get update/install`。确需安装新工具时必须有版本固定、完整性校验和有界网络等待，不能让静默软件源占满整个发布 timeout。
- GitHub CLI 的 `gh release view --json` 不支持 `isLatest`，禁止在发布核验中使用该字段。读取当前 latest 固定使用 `gh api repos/{owner}/{repo}/releases/latest --jq .tag_name`，或不带 tag 的 `gh release view --json tagName`；其它 JSON 字段也必须先以对应子命令帮助列出的字段集为准。
- VitePress/Vite 构建会在 `.vitepress` 配置目录创建 `config.ts.timestamp-*.mjs`；禁止再使用“完整源码只读 bind，仅给 `node_modules`/cache/dist 写卷”的门禁形态。使用任务副本，或允许配置目录临时可写并在构建后用 Git 状态确认只剩预期修改；产物、缓存和依赖仍用任务专属 volume 隔离。
- Control Mod 真实 C# 编译必须复用项目已验证的标准 `dotnet build -c Release /p:GamePath=/game /p:EnableModDeploy=false` 输出路径；不得在含既有 `bin/obj` 的源码树上改写 `BaseIntermediateOutputPath`/`BaseOutputPath`，否则旧生成源码会重新进入编译。需要只读源码隔离时先制作排除 `bin/obj` 的任务副本；一次性 SDK 容器没有已验证 NuGet 缓存时不得强制 `--network none` 后假定 restore 可用。
- 容器内测试调用宿主 Docker 时，daemon 看不到调用方容器私有的 `t.TempDir()`/`/tmp`。凡测试会把临时路径作为二级容器 bind source，必须改在带所需工具链的任务专属 DinD 容器内执行，或使用双方明确共享的宿主 bind；不能仅挂 Docker Socket后假定路径可见。
- Windows Docker Desktop 向 DinD 预加载镜像时，优先为任务容器绑定唯一环回 TCP 端口，并用宿主 CLI `docker -H ... image load -i`；若使用 `docker cp`，即使退出 0 也必须立即在目标端核对存在、大小和摘要，不能仅凭退出码继续。
- `rg` 在 Windows 上不要传递未由 Shell 展开的 `path/*` 或 `Dockerfile*`；使用 `rg -g '<glob>' <pattern> <root>`、明确目录或先用 `rg --files`。搜索模式以 `-` 开头时必须使用 `-e '<pattern>'` 显式声明，或在其它参数后用 `--` 结束选项解析；引号与 `-F` 都不能替代该边界。文本搜索优先 `rg`，文件列表优先 `rg --files`。同一任务一旦复发该错误，余下每条 `rg` 的位置参数只允许一个已确认、无通配的目录；即使组合命令前段已有有效输出，也禁止追加第二个猜测路径或通配路径。
- 文本检索须区分 `rg` 退出 0（命中）、1（无命中）与大于 1（执行错误）。允许无命中的候选排查不得把 1 直接 throw；保存并判断退出码后明确成功结束包装，避免最后一个原生命令的 1 泄漏。需要精确锚点时，无命中必须重新定位，不得继续猜文件路径。
- 按函数、类型或文本定位源码时，`rg` 返回的真实文件路径是后续读取的唯一依据；禁止在同一组合命令后半继续读取凭记忆猜测的文件名。先完成检索，再以独立 fail-fast 命令读取精确命中路径；PowerShell 只读组合也必须使用 `$ErrorActionPreference='Stop'` 或逐项检查，不能让后续成功命令掩盖 `Get-Content` 失败。`Group-Object` 等聚合只剩文件名时，必须重新检索完整路径，不得根据模块职责补猜目录；批量读取前逐项用 `Test-Path -LiteralPath` 验证已确认路径。

  复制或派生fixture前须库存entry与全部传递依赖的真实name/attempt/port/path/相对base/附属输入；稀疏覆盖目录不得按旧basename拼路径。每个角色用实际输入完成只读前置再允许写，JSON先核键/类型/可选属性（含空Labels）再取值。解析器通过不能替代这些真实输入守卫。

  精确前后比较须使用同一已确认的持久化投影；secret值与非secret布尔/长度/hash元数据分开处理，不能靠password/token子串替换破坏typed证明。旧证据已masked时保留原件并明确原raw基线不可用，只用独立封存来源及实际成功数据流作窄验证；不得补造原bool或用live原秘密与masked字符串全比。collector的check-only若依赖自身prepared，先封source-only manifest并核完整引用/import；source prepared与实际验收成功必须分开。

  checksum、清单、归档及其它数据输入只允许原字节复制并核SHA，禁止对其做全文件namespace/port文本替换。代码适配须显式定位字段并断言替换计数；firstwrite前将数据清单逐项与sealed原inventory及archive交叉核验，不能只信派生文件自身SHA/count或以当前target生成expected。
- 同一任务出现一次猜测源码路径导致的退出 2 后，下一条同类命令必须先独立运行 `rg --files` 取得目录清单；后续读取/检索的文件参数须来自该清单并先通过 `Test-Path -LiteralPath`，不得在有效命中后追加由模块名称推导的新文件路径。
  库存中的文件路径须逐项精确匹配，测试文件存在不能推导同名实现文件存在；保留完整库存并核对成员关系后再读取，不能凭限量展示的印象拼路径。
- Git tag/ref 发布审计中，`git for-each-ref --format` 禁止使用属于 `git log --format` 的 `%n` 换行占位符；结构化证据默认一字段一命令，只有经过独立探针确认时才使用该子命令支持的 `%0a`。tag type、object、peeled commit、tagger date 与 subject 分别核对，不能让退出 0 的字面量占位符冒充有效格式。
- 读取或比较历史 Git 版本前，先用 `git rev-parse --verify --quiet '<ref>^{commit}'` 核对准确引用和退出码。缺本地 tag 时，使用已核验的正式完整 commit，并确认本地对象可读后再运行 `git show`、`git grep` 或 `git diff`。远端发布状态以已认证的 GitHub 查询为准。
- Web 搜索编排层若连续两次在执行前返回同类解析错误，停止改写并重放该搜索形态；改用已确认的官方精确 URL，或使用已验证的 CLI/API 读取同一主来源。`functions.exec` 中编排 `web__run` 对象数组时，只从已验证骨架复制 `{q: "..."}`、`{ref_id: "..."}` 等完整键值结构，不得手写混合 JavaScript 与 JSON 的键名。
- 所有新建文本文件默认 UTF-8 无 BOM。修改前保留原文件编码和换行，不得为了改几行重编码整个文件。Go/TS/JS/JSON/YAML/Markdown 使用 UTF-8 无 BOM；`.env` 必须 UTF-8 无 BOM，否则 Docker Compose 会把 BOM 当作键名字符。
- BOM 检测必须比较原始文件的前三字节是否为 `EF BB BF`，或对已解码文本显式使用 `[StringComparison]::Ordinal`。禁止使用默认文化比较的 `.StartsWith([string][char]0xFEFF)`，它可能把 U+FEFF 视为可忽略字符，从而将无 BOM 文本误报为有 BOM。
- 换行遵循 `.gitattributes`：`.sh` 为 LF，`.ps1` 为 CRLF；只有明确兼容 Windows PowerShell 5.1 的既有脚本可以保留已验证的 BOM，例外必须写入错题本或对应文档。
- Windows 上 `apply_patch` 修改 CRLF 为主的文件后，在构建前按明确文件清单进行字节级换行检查；混合换行仅对该清单机械恢复原 CRLF，并核对 `git diff --ignore-space-at-eol` 语义完全相同。不得改变 `.sh` 的 LF，也不得对整个工作树无差别归一化。
- 文件修改使用 `apply_patch`。完成后至少运行 `git diff --check`，查看 `git status --short` 和差异范围；Go 文件运行 `gofmt`，JSON/YAML/脚本运行对应解析或语法检查。U+FFFD 审计只检查 `git diff --unified=0` 中单个 `+` 开头且排除 `+++` 文件头的本次新增行，不得扫描整个历史文件后把合法示例误报为新乱码；BOM 仍检查完整变更文件。发现新增 Unicode replacement character（`U+FFFD`）、BOM、整文件异常换行变化或中文乱码时立即停止，先恢复正确编码再继续。
- `gofmt`、`go test` 与其它按相对路径执行的命令在发送前必须同时核对 `exec_command.workdir`：从仓库根执行时使用 `backend/...`，从 `backend` 子目录执行时使用 `internal/...`，禁止把子目录 workdir 与仓库根前缀叠加。需要同时格式化跨包文件时默认从仓库根执行已确认的根相对路径。跨前后端任务及同一 cell 含多子项目读文件时，统一仓库根 workdir，以 `go -C backend ...`、`npm --prefix frontend ...` 调用子项目工具，禁止在该 cell 中再切换子项目工作目录。
- 发布说明与 Release 资产验收不得把外部更新、下载、校验和 `Remove-Item` 清理合在同一长 Shell cell；先独立完成并确认校验结果。工作区内任务专属的已知文本临时文件使用精确 `apply_patch` 删除，不用动态循环或递归 Shell 删除；空目录不进入 Git，可在不扩大删除权限的前提下保留。
- Windows 上需要递归删除工作区任务目录时，不得把 `Remove-Item -Recurse` 直接内联到工具命令；从一开始就用 `apply_patch` 创建任务专属 `.ps1`，脚本内核对解析后的绝对路径精确等于预期目标且位于 `.agents` 等任务边界内，执行并验证清零后再用 `apply_patch` 删除脚本。策略拒绝视为零执行，不得原样重试。
- `apply_patch` 的多文件或 update/delete 混合操作默认拆成独立补丁；确需多文件时必须先结束当前 hunk，再写下一个 `*** Update File`/`*** Delete File` 声明。出现 `Unexpected line found in update hunk` 时视为零修改，先检查实际 diff，再按文件拆分，禁止原样重放。
- `apply_patch` 的 update hunk 按完整行匹配；即使只改行内一个数字，也必须从当前文件读取并提供完整的删除行与新增行，不能把半行或行内片段当作可匹配的删除行。长行先用 `rg -F`/精确邻域取得真实文本，不从聊天摘要或记忆手抄。
- 为既有大段代码增加条件或循环包裹时，优先以唯一首尾锚点拆分短 hunk，不手抄包含空行的整段代码；任一 hunk 拒绝后先核对该次补丁的实际修改边界，再读取当前精确上下文，不继续发送依赖未成功修改的后续补丁。
- PowerShell 中的 Python `-c` 只用于没有复杂引号的版本或模块探针；YAML/JSON解析、字典和字符串表达式比较、路径列表审计等逻辑必须写任务专属 `.py` 后执行。不得把 Bash/C 风格的反斜杠引号转义混入 PowerShell 参数，解析失败后不再重放该内联形态。
- 本任务已发生源码路径错误时，后续委派必须明确告知子代理该限制已生效，传递已确认的检索根目录并要求先 `rg --files` 库存；子代理不得根据模块职责猜文件名。各代理报告新路径错误后，主代理须同步给仍在检索同类源码的代理，不能把库存约束仅保留在单个代理上下文。
- Windows 本机的一次性 Linux Go 测试使用新模块缓存时，先独立执行有界 `go mod download` 预热和 `go mod verify`，成功后才进入测试。EOF/TLS失败保留同一缓存及完整日志，不能把依赖准备混作产品测试结果；备用源先按精确锁定版本探测，仅影响任务环境并继续校验go.sum，不修改正式构建源或仓库依赖清单。
- 依赖真实 Docker 或网络状态的 `go test` 必须显式 `-count=1`，不能把Go结果缓存当本轮外部验收；`pull_policy: never` 夹具须自行有界准备固定镜像并inspect，不依赖其它包的拉取副作用。Docker命令失败保留原CommandResult退出码、超时和脱敏stdout/stderr，不能只丢出generic error而使失败原因不可核对。
- 工具返回对象或 JSON 序列化输出中的 `\"` 可能只是传输层对真实 `"` 的转义，不能直接抄进 `apply_patch`。含引号/反斜杠的行在首次补丁匹配失败后，必须先用字节/字符码或读取到独立原始文件确认真实字符；不得仅换 JavaScript 字符串写法原样重放同一假设。
- 同一文件存在重复代码片段时，`apply_patch` hunk 必须包含目标函数、测试或章节名等唯一语义锚点；补丁成功后、任何长门禁开始前，必须用精确 `git diff -- <file>` 与逐处检索确认修改命中目标且未改相邻副本。测试偶然通过不能替代这项审查。
- 跨 worktree 整合旧差异时先用 `git diff --ignore-space-at-eol` 去除换行噪声；不得把带行号的原始 Git hunk header 直接重放给 `apply_patch`。对已在 `main` 变化的文件必须重新读取当前上下文并做语义合并，禁止用整文件覆盖掩掉新版本内容。
