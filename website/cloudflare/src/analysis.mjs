// Pure local classification. Never put raw group text or author information in a result.
function normalize(value) {
  return typeof value === 'string'
    ? value.slice(0, 4096).normalize('NFKC').replace(/[\p{Cf}\u0000-\u0008\u000b-\u001f\u007f]/gu, '')
    : ''
}

function stripContacts(normalized) {
  return normalized
    .replace(/\b(?:https?|ftp|steam|ssh|wss?|socks5):\/\/[^\s。;!,]+/gi, '[链接]')
    .replace(/[\w.%+-]{1,128}@[\w.-]+\.[a-z]{2,}/gi, '[邮箱]')
    .replace(/<@[^>]*>|\[CQ:[^\]]*\]|@[^@\s,。!?;:]+/gi, '[成员]')
}

// For operator-written notes. Group excerpts use a stricter allowlist below.
export function redact(value) {
  // Mask fields before removing URLs: a link may touch the next field name.
  const protectedText = normalize(value)
    .replace(/(?:密码|口令|令牌|昵称|名字|姓名|用户名|账[号户]|帐号|密钥|秘钥|验证码|邀请码|联系方式|手机(?:号)?|电话|邮箱|微信(?:号)?|QQ(?:号)?|群号|加我|token|secret|passwd|password|pwd|appid|open_?id|steam(?:64|id)|[a-z_]{0,48}(?:token|secret|api[_-]?key))['"]?\s*(?:[=:为是]\s*| +)[^\n。]*/gi, '[隐私]')
  return stripContacts(protectedText)
    .replace(/^(?:\[(?:群主|管理员|群员)\]|【(?:群主|管理员|群员)】)[^:\n]{1,64}:/gm, '[成员] ')
    .replace(/(?:^|\n)\s*(?:authorization|cookie|set-cookie|proxy-authorization)\s*[:=][^\n]*/gi, ' [凭据]')
    .replace(/(?:bearer\s+|(?:gh[pousr]|sk|github_pat)[_-])[\w.+~/-]+=*|[A-Za-z0-9_-]{24,}/gi, '[凭据]')
    .replace(/(?:邀请码|验证码|密码|微信|手机|昵称|群号|电话|加我|QQ|openid|token|secret)[a-z0-9_.+-]{2,}/gi, '[隐私]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b|\[?(?:[a-f0-9]{0,4}:){2,7}[a-f0-9]{0,4}\]?(?::\d+)?/gi, '[地址]')
    .replace(/(?:[a-z0-9_-]+\.)+(?:com|cc|net|cn|org|io|dev|top|xyz|me|app|info|cloud|site|online|local)\b[^\s,。;!]*/gi, '[域名]')
    .replace(/(?:\+?\d[- ()]*){7,}|(?:[A-Za-z]:[\\/]|\/(?:home|users)\/)\S+/gi, '[隐私]')
    .trim().slice(0, 4000)
}

const install = '安装部署'
const account = '账号验证'
const connect = '联机连接'
const saves = '存档备份'
const mods = '模组管理'
const update = '面板更新'

// More specific incidents take precedence over incidental words like "安装" and "服务器".
const rules = [
  ['data-loss', saves, '存档或角色数据可能丢失', /丢档|掉档|坏档|炸档|回档|(?:存档|进度|角色|背包|农场|世界).{0,12}(?:丢了|损坏|清空|没了|不见|消失|丢失|被覆盖|回到第一天|误删|清零)|(?:丢失|误删|覆盖).{0,6}存档/, '暂停写入，保留原存档和备份副本，先核对当前农场、游戏日期和最近成功的备份。'],
  ['save-owner', saves, '原房主角色与平台账号', /原主机|原房主|虚拟主机|房主角色|角色.{0,10}(?:接管|平台id|选不了)|steam64/, '核对原房主的平台账号。需要保留原角色时，先检查导入预览里的角色处理选项。'],
  ['save-backup', saves, '存档备份与恢复', /备份|恢复存档|还原存档|导出存档/, '在存档页核对备份的农场名、游戏时间和完成状态。恢复前先单独保存当前存档副本。'],
  ['save-import', saves, '存档导入', /(?:上传|导入|迁移|预览|搬|传|导进).{0,10}(?:存档|老档|旧档|本地档|农场)|(?:存档|老档|旧档|本地档).{0,12}(?:传|导入|迁移|导进|预览|搬|zip)|savegameinfo/, '停服并备份，检查 ZIP 中是否只有一个存档文件夹，包含同名主文件和 SaveGameInfo。先预览，再检查导入任务状态。'],
  ['mod-dependency', mods, '模组前置依赖', /(?:mod|模组|smapi).{0,30}(?:依赖|前置|dependency|dependencies)|(?:前置|依赖).{0,12}(?:mod|模组)|缺(?:少|失)?前置/, '在已安装模组里确认前置版本满足要求，再核对当前农场是否启用相关前置。'],
  ['mod-sync', mods, '模组同步', /同步包|模组更新包|(?:mod|模组).{0,16}(?:客户端|同步|版本不一致|玩家|好友)|(?:客户端|玩家|好友|同步).{0,10}(?:mod|模组)/, '按模组作者说明核对双方版本与需要同步的项目，区分完整同步包与模组更新包。'],
  ['mod-install', mods, '模组安装与启用', /\bmods?\b|模组|模組|模组包|manifest\.json/, '核对 ZIP 内的 manifest.json、已安装版本和当前存档的启用开关，再看 SMAPI 日志。'],
  ['invite', connect, 'Steam 邀请码', /邀请码|邀请代码|邀請碼|邀请链接|auth异常|(?:(?:steam)?邀请).{0,10}(?:好友|别人)/, '先确认世界已启动。新世界默认关闭邀请码，按需停服后在安装页授权，或先尝试 IP 直连。'],
  ['steam-auth', account, 'Steam 登录与验证', /steam(?:cmd|guard)?.{0,18}(?:登录|登陆|授权|验证|认证|批准|确认|账号|密码|收不到)|(?:登录|登陆|验证|授权|认证|收不到).{0,10}steam|steamguard|steam.{0,4}登不|登不[上了进]steam|手机批准|验证码/, '按安装页提示检查手机批准或验证码。只批准自己发起的登录，任务明确失败后再检查凭据。'],
  ['panel-auth', account, '面板登录与管理员账号', /管理员(?:账号|密码|登录|权限)|面板.{0,10}(?:登录|登陆|密码|权限)|(?:登录|登陆).{0,6}面板|忘记.{0,6}密码|vnc密码/, '确认访问的是正确的面板实例，并区分管理员、Steam 和 VNC 的登录凭据。勿在群内发送密码。'],
  ['upgrade-world', update, '更新游戏组与迁移实例', /检查升级范围|游戏组|升级范围|运行组件.{0,10}(?:升级|迁移)|(?:迁移|升级).{0,6}(?:世界|实例)/, '核对更新中心的升级范围和待处理世界，检查是否需要继续安装或首次启动，再安排停服。'],
  ['upgrade', update, '面板更新与恢复', /更新中心|面板.{0,8}(?:升级|更新|回滚)|(?:更新|升级).{0,8}(?:面板|anxipanel)|继续恢复|升级失败|升级后|更新后/, '核对更新中心的当前版本与任务终态。升级断线先等待重连，结果不明时勿重复提交。'],
  ['panel-access', install, '面板网页访问', /(?:面板|管理页|网页|浏览器|后台|8090).{0,16}(?:访问|连不上|打不开|进不|白屏|空白|超时|拒绝|无法打开|502|404)|(?:访问|打开|进不|打不开|连不上).{0,10}(?:面板|网页|后台|8090)|8090端口/, '核对面板容器、宿主 TCP 映射端口和浏览器地址。先在服务器本机检查 /health，再检查访问路径。'],
  ['player-access', connect, '进服后的移动与权限', /进(?:服|去|入|游戏).{0,15}(?:不能动|动不了|无法移动|无法走|不能走)|服务器密码/, '先确认管理员有没有设置服务器密码，再核对玩家进入世界时的提示。'],
  ['network', connect, '好友加入与网络连接', /联机|联不上|进服|加服|直连|掉线|24642|27015|局域网|端口映射|公网ip|加入.{0,5}(?:农场|服务器|世界|失败)|(?:服务器|游戏|农场).{0,6}(?:连不上|进不去|连接失败|进不来)|(?:好友|朋友|玩家|队友|外网|公网|ip).{0,10}(?:连|加入|进不|进来|掉线|超时)|(?:连不上|连接|进不去).{0,6}(?:服务器|农场|世界|房间)|连接(?:超时|失败|中断)/, '确认世界运行后再区分 IP 直连和邀请加入。直连需检查可达地址、UDP 24642 与 27015 的实际映射。'],
  ['save', saves, '创建与切换存档', /存档|旧档|老档|建档|创建农场|新建农场|新建世界/, '先核对所选世界和存档状态，已有进度先备份，创建或切换后检查任务结果。'],
  ['smapi', install, 'SMAPI 下载与安装', /smapi/, '查看安装日志中最后失败的步骤，检查下载源能否访问以及服务器时间和可用空间。'],
  ['game-install', install, '游戏下载安装', /steamcmd|steamworks|安装游戏|游戏安装|下载游戏|游戏下载|安装星露谷|(?:steam|游戏).{0,6}下载/, '在安装页查看最新日志，区分游戏下载、验证与组件安装阶段，任务明确失败后再重试。'],
  ['requirements', install, '开服硬件配置', /(?:开服|面板|服务器|星露谷).{0,12}(?:内存|硬件|配置要求|硬盘|宽带|带宽|配置够|配置能|需要什么配置)|(?:多大|多少).{0,6}(?:内存|硬盘|带宽)/, '记录预计联机人数和模组数量，再对照系统要求评估处理器、内存和可用磁盘空间。'],
  ['restart', '其他', '定时重启与服务器维护', /按时重启|定(?:时|期)重启|计划重启|自动重启/, '先核对重启计划和任务记录，安排在玩家已存档并离线的时间段。'],
  ['world-start', install, '游戏服务器启动', /开服|启动(?:服务器|世界|游戏)|(?:服务器|游戏|世界|开服|实例).{0,12}(?:启动|运行|崩溃|闪退|开不|重启|起不来)|启服/, '核对世界的安装和存档状态，查看最近启动任务与游戏日志，避免重复启动。'],
  ['deploy', install, '面板安装部署', /docker|部署|容器|run\.sh|一键安装|一键脚本|安装面板|面板安装|拉取镜像|nas|飞牛|群晖|wsl2/, '核对系统要求、Docker 状态和磁盘空间，保留安装脚本最后报错的步骤。'],
  ['players', '其他', '玩家管理与权限', /玩家管理|玩家权限|踢人|封禁|白名单|黑名单|踢出玩家/, '先核对当前世界和玩家身份，再检查操作账号的管理权限。'],
  ['theme', '其他', '界面主题与配色', /(?:夜间|深色|暗色|黑暗|护眼)模式|面板主题|主题切换/, '核对当前主题与系统外观设置，记录触发切换的操作和设备。'],
  ['mobile', '其他', '手机端面板操作', /移动端|手机端|手机版|手机.{0,6}(?:面板|显示|按钮)/, '对比同一版本下桌面和手机的操作入口，记录设备宽度、浏览器和具体步骤。'],
  ['panel', '其他', '面板操作', /anxipanel|星露谷|面板|junimoserver/, '补充面板版本、操作入口和可复现的步骤。分享日志前先移除敏感信息。'],
]

const request = /希望|建议(?:增加|新增|支持|加入|提供|设置|改进|优化|加|做|能|把|给|开|出|将|让)|强烈要求|求(?:适配|增加|支持)|能否(?:增加|新增|支持|加入|加个|适配|做)|(?:能不能|可不可以|可以|想要)(?:再|给面板)?(?:加[入个一]|增加|新增|支持|适配|做|提供)|什么时候(?:可以|支持|能有|出)|请(?:增加|支持|加个)/
const failure = /报错|错误|失败|异常|死机|崩溃|闪退|卡[住死在了]|一直(?:在)?(?:卡|转|loading|等待|显示|提示|启动|安装|下载|验证|登录)|反复|不动|不生效|超时|拒绝|断[开线]|掉线|未安装|不兼容|白屏|黑屏|没(?:反应|响应|效果|有用)|不可用|不显示|不一致|缺少|缺失|不足|被禁用|灰色|不可点击|收不到|获取不到|用不了|下不[了动来]|起不来|登[录陆]?不[上了进]|连不[上了进]|联不上|加不[上了进]|点不[了动]|打不[开了]|进不[去来了]|传不上|装不上|不能动|不了|无法|error|exception|timeout|failed|refused|denied|\b(?:bug|404|403|500|502|503|504)\b/
const question = /[?？]|什么|为啥|怎么|如何|怎样|在哪|哪里|为什|咋|谁[会能]|求助|帮忙|求教|请问|求解|求救|找不到|会不会|能不能|可不可以|可以吗|有没有|忘了|忘记|忘掉|支持.{1,10}吗|[吗嘛没呢]$/
const solved = /(?:已经|已|刚刚)?(?:解决了|搞定了|修好了|弄好了|恢复正常|可以了|能进了|成功了)|(?:已解决|已修复)$/
const tags = [
  [/飞牛|fnos/, '飞牛'], [/群晖/, '群晖'], [/\bnas\b/, 'NAS'], [/windows|win1[01]|wsl/, 'Windows'],
  [/linux|ubuntu|debian/, 'Linux'], [/docker|容器/, 'Docker'], [/手机(?!号|[0-9+])|移动端/, '手机端'],
  [/局域网|内网/, '局域网'], [/外网|公网|异地/, '外网'], [/steam/, 'Steam'], [/smapi/, 'SMAPI'],
  [/前置|依赖/, '前置依赖'], [/zip/, 'ZIP 压缩包'], [/首次|第一次|初次/, '首次操作'],
  [/升级后|更新后/, '更新后'], [/重启后/, '重启后'],
]
const symptoms = [
  [/清零|误删|丢失|没了|不见|消失|丢档/, '数据缺失'], [/回档|回到第一天/, '进度回退'],
  [/白屏|黑屏|空白/, '界面空白'], [/拒绝|refused|denied/, '访问被拒绝'], [/超时|timeout/, '请求超时'],
  [/崩溃|闪退|死机/, '程序意外退出'], [/断线|掉线/, '连接中断'], [/缺失|缺少|不足/, '提示缺失或版本不足'],
  [/收不到|不显示|获取不到/, '未收到预期信息'], [/卡|不动|等待|一直|没反应/, '长时间没有进展'],
  [/点不了|灰色|禁用|不可点击/, '操作入口不可用'], [/失败|failed|不了|不上|打不开|无法|进不/, '操作未完成'],
  [/错误|异常|报错|error|exception/, '出现错误提示'],
]

export function analyze(value) {
  const text = stripContacts(normalize(value)).toLowerCase().replace(/\bmods?\b/g, '模组').replace(/\s+/g, '')
  if (!text || (solved.test(text) && !question.test(text))) return null
  const rule = rules.find(([, , , match]) => match.test(text))
  if (!rule) return null

  const [key, category, label, , advice] = rule
  const loss = key === 'data-loss' && !/防止|避免|会不会|会丢档吗|怕丢档/.test(text)
  const subject = !loss && key === 'data-loss' ? '预防存档丢失' : label
  const feature = !loss && request.test(text)
  const incident = loss || (!feature && failure.test(text))
  if (!incident && !feature && !question.test(text)) return null

  const kind = feature ? '功能建议' : incident ? '疑似缺陷' : '使用求助'
  const priority = loss || (incident && /无法启动|无法进入|登录不了|打不开|崩溃|闪退|进不去|起不来|启动失败|所有人|全员/.test(text))
    ? 'high' : feature ? 'low' : 'medium'
  const title = loss ? subject : feature ? '改进' + subject : incident ? subject + '异常' : subject
  const topic = key + (feature ? '-request' : incident ? '-error' : '-help')
  const context = tags.filter(([match, tag]) => match.test(text) && !subject.includes(tag)).map(([, tag]) => tag).slice(0, 3)
  const symptom = incident && symptoms.find(([match]) => match.test(text))
  const excerpt = [subject, ...context, symptom ? symptom[1] : kind].join(' · ')
  const suggestion = feature
    ? '先核实现有操作能否满足需求，补充使用场景、预期效果和适用平台。'
    : advice
  return {title, category, kind, priority, excerpt, topic, suggestion}
}
