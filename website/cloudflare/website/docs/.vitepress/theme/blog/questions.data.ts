import { createContentLoader } from 'vitepress'
import { firstFix } from '../../guides'
import type { Guide } from './guides.data'

export interface Question extends Guide {
  id: string
  html: string
  known: boolean
  guide?: string
}

declare const data: Question[]
export { data }

// Keys are existing public anchors. Each topic has a stable cover and a short preview.
type Topic = [title: string, guide: string, cover: number, cardTitle: string, first: string, example: string]
const topics: Record<string, Topic> = {
  '面板打不开-容器起不来': ['面板打不开或容器启动失败怎么办？', 'fix/access', 18, '面板打不开，容器启动失败', '先检查面板端口是否被占用', '再看 Docker Socket 挂载'],
  '安装卡住不动-镜像拉取失败': ['安装卡住，镜像拉取失败怎么办？', 'fix/steam', 19, '安装卡住或镜像拉取失败', '先看日志中的下载进度', '全部源都失败再查 DNS'],
  'steamcmd-安装登录-steam-guard-一直卡住': ['Steam 登录或验证卡住怎么办？', 'fix/steam', 20, 'Steam 登录或验证卡住', '区分手机批准和验证码', '在安装页完成验证'],
  '启用-steam-邀请码时授权卡住或失败': ['启用 Steam 邀请码时授权失败怎么办？', 'start/invite', 21, 'Steam 邀请码授权失败', '管理员先停止服务器', '在安装页重新确认授权'],
  '游戏和-sdk-已完成-但-smapi-安装失败': ['游戏和 SDK 已下载，为什么 SMAPI 安装失败？', 'fix/steam', 22, 'SMAPI 安装失败', '先核对版本和第一条报错', '在原世界重试安装'],
  'steam-邀请码卡没有显示-一直等待-显示-auth-异常': ['Steam 邀请码不显示、一直等待或提示 Auth 异常怎么办？', 'fix/connection', 23, '邀请码缺失或 Auth 异常', '先检查是否已启用邀请码', '再确认世界是否运行'],
  '更新到-v0-6-0-后-steam-邀请码会怎样': ['升级到 v0.6.0 后，原来的 Steam 邀请码还能用吗？', 'start/invite', 24, '升级后旧邀请码还能用吗', '核对 v0.6.0 的变化', '区分新建与已有实例'],
  '好友-局域网玩家进不去游戏': ['好友或局域网玩家进不去游戏怎么办？', 'fix/connection', 25, '好友进不去游戏', '确认世界已在运行', '核对游戏和查询端口'],
  '当前激活存档-信息显示-未知': ['为什么「当前激活存档」显示「未知」？', 'manage/saves', 26, '当前激活存档显示「未知」', '刚建农场还没有自动存档', '先过夜保存一次'],
  '复制按钮-邀请码-局域网直连-点击没反应': ['通过 HTTP 访问时，点击复制邀请码或直连地址没反应怎么办？', 'start/invite', 27, 'HTTP 下点击复制无效', '检查面板版本与访问方式', '旧版 HTTP 复制有兼容问题'],
  'mod-相关-nexus-搜索-安装失败': ['Nexus 搜索或安装 Mod 失败怎么办？', 'manage/mods', 28, 'Nexus 搜索或安装 Mod 失败', '区分关键词和数字 ID 搜索', '再检查扩展版本'],
  '存档启动失败': ['存档启动失败，该从哪里查起？', 'fix/import', 29, '存档启动失败', '根据第一条报错定位', '检查存档、组件和 VNC 端口'],
  '更新面板后版本没有变化': ['为什么更新面板后版本号没有变化？', 'manage/update', 30, '更新后版本号没变', '核对当前版本和升级状态', '旧版先完成准备升级'],
  '高风险数据问题': ['崩溃或重启后，为什么会丢档或回档？', 'fix/overnight', 31, '服务器重启后丢档或回档', '先保留现有存档', '核对加载的农场和备份'],
  '游戏进度和小屋问题': ['小屋、邮箱、箱子和角色选择有哪些已知问题？', 'fix/cabins', 32, '小屋、邮箱和角色异常', '检查小屋布局与角色状态', '对照已知的上游问题'],
  '节日和跨日问题': ['节日活动或过夜时可能遇到哪些问题？', 'fix/overnight', 33, '节日或过夜时游戏卡住', '核对节日与跨日状态', '排查虚拟主机与模组'],
  '建议': ['遇到上游已知问题，如何保护存档？', 'manage/saves', 34, '怎样保护农场存档', '先建立定期备份', '再核对异常的触发条件']
}

function plain(html: string) {
  return html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&(?:amp|#x26);/g, '&').trim()
}

// Only these two reviewed static Markdown sources supply HTML to the answer dialog.
export default createContentLoader(['faq/index.md', 'faq/known-issues.md'], {
  render: true,
  transform(pages): Question[] {
    const questions: Question[] = []
    for (const page of pages) {
      const known = page.url.startsWith('/faq/known-issues')
      const content = (page.html || '').replace(/<a class="header-anchor"[^>]*>.*?<\/a>/g, '')
      const headings = [...content.matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>(.*?)<\/h2>/g)]
      if (!headings.length) throw new Error('未找到问题标题 ' + page.url)
      const intro = known ? content.slice(0, headings[0].index).replace(/^.*?<\/h1>/s, '').trim() : ''
      for (const [i, heading] of headings.entries()) {
        const [, id, label] = heading
        if (id === '按现象找教程' || id === '还是没解决') continue
        const topic = topics[id]
        if (!topic) throw new Error('请为新增问题配置封面和预览：' + id)
        const [title, slug, cover, cardTitle, first, example] = topic
        const answer = content.slice(heading.index! + heading[0].length, headings[i + 1]?.index).trim()
        const html = intro && i === 0 ? intro + '\n' + answer : answer
        const body = plain(html).replace(/\s/g, '')
        const kind = known ? '已知问题' : '快速解答'
        const summary = first + '，' + example + '。'
        const search = [kind, title, cardTitle, summary, plain(label), body].join('').toLowerCase().replace(/\s/g, '')
        questions.push({
          id, title, cardTitle, cover, kind, first, example, html, search, summary, known, fix: firstFix(html),
          url: '/blog/#' + id, guide: '/blog/' + slug + '.html',
          minutes: Math.max(1, Math.ceil(body.length / 250))
        })
      }
    }
    return questions
  }
})
