interface ReadingLink {
  title: string
  href: string
}

const docs = {
  'guide/getting-started': '了解开服和联机的三个步骤',
  'guide/choose-server': '选择云主机或家用服务器',
  'guide/deploy': '部署面板并安全访问管理页',
  'guide/first-login': '首次登录后完成开服设置',
  'deploy/requirements': '按人数和模组核对配置要求',
  'deploy/quick-start': '查看部署脚本的菜单和选项',
  'deploy/nas': '用 NAS 图形界面部署面板',
  'deploy/windows': '检查 Windows 和 WSL 网络设置',
  'deploy/ports': '配置游戏端口和安全组',
  'maintain/update': '核对升级顺序和恢复方式',
  'maintain/saves-backup': '设置存档备份和计划重启',
  'maintain/mods': '检查模组下载和上传设置',
  'maintain/admin': '检查面板权限和运行状态',
  'maintain/report-issue': '整理复现步骤和错误信息',
  'handbook/index': '按面板功能查找操作说明',
  'handbook/ui': '熟悉世界总览和服务器入口',
  'handbook/accounts': '核对管理员和普通用户的权限',
  'handbook/install': '管理游戏安装和 Steam 授权',
  'handbook/server-control': '查看服务器控制与托管命令',
  'handbook/saves': '管理存档、角色和回档点',
  'handbook/mods': '配置模组依赖和玩家同步',
  'handbook/players': '核对玩家名册和上报的模组',
  'handbook/jobs-logs': '查找失败任务和对应日志',
  'handbook/diagnostics': '检查资源占用并导出诊断包',
  'handbook/settings': '查看面板版本和端口设置',
  'faq/index': '按报错提示查找解决办法',
  'faq/known-issues': '核对跨日、剧情和小屋的已知问题',
  changelog: '查看各版本的修复记录'
}

// Each association works in both directions. Keep the closest matches first.
const guides: [string, string, (keyof typeof docs)[]][] = [
  ['start/deploy', '用一键脚本部署面板', ['guide/deploy', 'deploy/quick-start', 'guide/getting-started']],
  ['start/install', '安装游戏与 Steam 验证', ['handbook/install', 'guide/first-login', 'handbook/accounts']],
  ['start/invite', '开一个农场，邀请好友加入', ['guide/first-login', 'handbook/ui', 'guide/getting-started']],
  ['start/mobile', '手机、iPad 和电脑联机', ['guide/getting-started', 'deploy/ports', 'handbook/players']],
  ['manage/saves', '迁移旧存档并保留原角色', ['handbook/saves', 'maintain/saves-backup']],
  ['manage/mods', '手动安装模组并分发给好友', ['handbook/mods', 'maintain/mods', 'handbook/index']],
  ['manage/update', '升级面板和游戏实例', ['maintain/update', 'changelog', 'handbook/settings']],
  ['manage/sync', '同步包或模组不生效', ['handbook/mods', 'handbook/players', 'maintain/mods']],
  ['fix/access', '浏览器打不开面板怎么办', ['guide/deploy', 'deploy/windows', 'deploy/nas']],
  ['fix/steam', 'Steam 登录卡住或安装失败', ['handbook/install', 'handbook/jobs-logs', 'faq/index']],
  ['fix/connection', '好友进不了农场怎么办', ['deploy/ports', 'deploy/windows', 'handbook/server-control']],
  ['fix/lag', '按人数选配置，排查联机卡顿', ['guide/choose-server', 'deploy/requirements', 'handbook/diagnostics']],
  ['fix/import', '存档上传失败或导入卡住', ['handbook/saves', 'handbook/jobs-logs', 'maintain/report-issue']],
  ['fix/worlds', '第二个世界进不去或删不掉', ['handbook/settings', 'handbook/jobs-logs', 'handbook/ui']],
  ['fix/host', 'VNC 控制房主与恢复托管', ['handbook/server-control', 'maintain/admin', 'handbook/index']],
  ['fix/cabins', '有小屋却提示没有空位', ['handbook/players', 'handbook/server-control', 'faq/known-issues']],
  ['fix/overnight', '过夜黑屏或进度回退时怎么查', ['maintain/saves-backup', 'faq/known-issues', 'handbook/diagnostics']]
]

const links = new Map<string, ReadingLink[]>()
function referenceUrl(key: string) {
  if (key === 'faq/index') return '/blog/#faq'
  if (key === 'faq/known-issues') return '/blog/#known-issues'
  return ('/' + key + '.html').replace(/\/index\.html$/, '/')
}

for (const [slug, title, related] of guides) {
  const tutorial = { title, href: `/blog/${slug}.html` }
  const references = related.map(doc => ({
    title: docs[doc],
    href: referenceUrl(doc)
  }))
  links.set(`blog/${slug}.md`, references)
  for (const doc of related) {
    const path = `${doc}.md`
    links.set(path, [...(links.get(path) ?? []), tutorial])
  }
}

export function readingLinks(relativePath: string): ReadingLink[] {
  return links.get(relativePath) ?? []
}

export function documentLink(relativePath: string): ReadingLink | undefined {
  if (relativePath === 'index.md') return { title: 'AnxiPanel 首页', href: '/' }
  if (!relativePath.endsWith('.md')) return
  const key = relativePath.slice(0, -3) as keyof typeof docs
  if (!Object.hasOwn(docs, key)) return
  return { title: docs[key], href: referenceUrl(key) }
}

export function tutorialSidebar() {
  return Object.entries({ start: '开服入门', manage: '日常维护', fix: '问题排查' })
    .map(([folder, text]) => ({
      text, collapsed: true,
      items: guides.filter(([slug]) => slug.startsWith(folder + '/'))
        .map(([slug, title]) => ({ text: title, link: '/blog/' + slug + '.html' }))
    }))
}
