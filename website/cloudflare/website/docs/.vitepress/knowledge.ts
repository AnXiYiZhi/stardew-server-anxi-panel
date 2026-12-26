import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import installer from '../../installer.json'
import { dirname, join } from 'node:path'
import { createContentLoader } from 'vitepress'
import { publicArticles, type PublicArticle } from './ai-content'
import { quickAnswers } from './ai-answers'

const isGuide = (a: PublicArticle) => a.path.startsWith('blog/')
const webPath = (path: string) => path.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
const byOrder = (a: PublicArticle, b: PublicArticle) => a.order - b.order

function directory(root: string, articles: PublicArticle[], prefix: string) {
  const result: string[] = []
  let group = ''
  for (const a of articles) {
    if (a.kind !== group) {
      group = a.kind
      result.push('', '## ' + prefix + group, '')
    }
    const note = a.summary && a.summary !== a.title ? ' — ' + a.summary.replace(/\s+/g, ' ') : ''
    result.push('- [' + a.title + '](' + root + a.path + ')' + note)
  }
  return result.join('\n')
}

export async function writeKnowledge(outDir: string, root: string, groupNumber: string) {
  const articles = await publicArticles(root)
  const guides = articles.filter(isGuide).sort(byOrder)
  const manuals = articles.filter(a => !isGuide(a)).sort(byOrder)
  const byPath = new Map(articles.map(a => [a.path, a]))
  const homepage = (await createContentLoader('index.md').load()).find(p => p.url === '/')
  const release = homepage?.frontmatter.release
  const newest = byPath.get('changelog.md')?.text.match(/^## (v[\d.]+)\b/m)?.[1]
  if (!release || release !== newest) {
    throw new Error('首页版本号与更新日志不一致，请核对公开资料')
  }
  // Check the published bytes, including shell line endings, before deploying.
  const script = await readFile(join(outDir, 'run.sh'))
  const digest = createHash('sha256').update(script).digest('hex')
  if (installer.release !== release || digest !== installer.sha256) {
    throw new Error('请按正式 Release 核对 public/run.sh 与 website/installer.json')
  }
  const introduction = [
    '# AnxiPanel 开服与联机问答',
    '',
    '> AnxiPanel（Anxi Panel）是星露谷物语 Stardew Valley 自托管专用服务器的中文管理面板。本站文档对应 ' + release + '，覆盖部署、游戏安装、联机、存档、模组和故障排查。',
    '',
    '先核对用户的面板版本、部署环境、玩家设备和故障发生在哪一步。分清面板登录、Steam 安装授权与游戏联机。旧版本行为以对应的更新记录为准。',
    '',
    '下面的速答附原文链接。操作细节可按目录读取单篇 Markdown，面向玩家引用每篇开头的网页地址。公开资料未确认的情况可到反馈中心补充脱敏报错。请勿公开密码、验证码、存档文件或完整诊断包。',
    '',
    '[官网](' + root + ') · [文档全文](' + root + 'llms-full.txt) · [常见问题](' + root + 'blog/) · [反馈中心](' + root + 'feedback/)' +
      (groupNumber ? ' · 官方 QQ 交流群 ' + groupNumber : ''),
  ].join('\n')
  const answers = quickAnswers.map(({ question, answer, sources }) => {
    const refs = sources.map(path => {
      const article = byPath.get(path)
      if (!article) throw new Error('找不到公开答疑来源 ' + path)
      return '[' + article.title + '](' + root + webPath(path) + ')'
    })
    return '### ' + question + '\n\n' + answer + '\n\n' + refs.join(' · ')
  }).join('\n\n')
  const guideList = directory(root, guides, '教程 · ')
  const index = [
    introduction, answers, directory(root, manuals, '文档 · '), guideList,
    '\n## 下载与支持\n',
    '- [全部 ' + articles.length + ' 篇正文](' + root + 'llms-full.txt) — 适合一次性检索或离线阅读',
    '- [提交反馈或查询进度](' + root + 'feedback/)',
  ].join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n'

  const files = new Map<string, string>([
    ['run.sh.sha256', digest + '  run.sh\n'],
    ['llms.txt', index],
    ['index.md', index],
    ['blog/index.md', '# AnxiPanel 常见问题\n\n[网页目录](' + root + 'blog/)\n' +
      directory(root, manuals.filter(a => a.path.startsWith('faq/')), '') + '\n' + guideList + '\n']
  ])
  const full = [introduction.replace(' · [文档全文](' + root + 'llms-full.txt)', ''), answers]
  for (const a of [...manuals.filter(a => a.path !== 'changelog.md'), ...guides, byPath.get('changelog.md')!]) {
    const target = a.path === 'faq/index.md' ? 'blog/#faq' :
      a.path === 'faq/known-issues.md' ? 'blog/#known-issues' : webPath(a.path)
    const source = '[网页原文](' + root + target + ') · [问答索引](' + root + 'llms.txt)'
    const page = a.text.replace(/^# [^\n]+/, heading => heading + '\n\n' + source) + '\n'
    files.set(a.path, page)
    full.push(page)
  }
  files.set('llms-full.txt', full.join('\n\n---\n\n'))
  const pagePaths = ['index.md', 'blog/index.md', ...byPath.keys()]
  const siteUrls = [...pagePaths.filter(p => !p.startsWith('faq/')).map(webPath), 'feedback/']
  files.set('sitemap.xml', [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...siteUrls.map(path => '  <url><loc>' + root + path + '</loc></url>'),
    '</urlset>', ''
  ].join('\n'))
  files.set('robots.txt', [
    '# AnxiPanel documentation: ' + root + 'llms.txt',
    '# Markdown collection: ' + root + 'llms-full.txt',
    'User-agent: *',
    'Disallow: /api/',
    '',
    'Sitemap: ' + root + 'sitemap.xml', ''
  ].join('\n'))

  // Every advertised Markdown URL must resolve to a public file, never to a draft.
  for (const path of pagePaths) {
    const html = await readFile(join(outDir, path.replace(/\.md$/, '.html')), 'utf8')
    if (!html.includes('rel="describedby"') || !html.includes('href="' + new URL(root).pathname + path + '"')) {
      throw new Error('网页缺少问答入口 ' + path)
    }
  }
  await Promise.all([...files].map(async ([path, body]) => {
    await mkdir(dirname(join(outDir, path)), { recursive: true })
    await writeFile(join(outDir, path), body, 'utf8')
  }))

  // Keep static pages and their Markdown assets discoverable without running
  // the Worker for every document or asset request.
  const base = new URL(root).pathname
  const description = '<' + base + 'llms.txt>; rel="describedby"; type="text/plain"'
  const headers = [
    '', '/*.md', '  Content-Type: text/markdown; charset=utf-8', '  Link: ' + description,
    '/llms.txt', '  Content-Type: text/plain; charset=utf-8',
    '  Link: <' + base + 'llms-full.txt>; rel="related"; type="text/plain"',
    '/llms-full.txt', '  Content-Type: text/plain; charset=utf-8', '  Link: ' + description,
    '/feedback/', '  Link: ' + description,
  ]
  for (const path of pagePaths.slice(1)) {
    headers.push('/' + webPath(path), '  Link: ' + description + ', <' + base + path + '>; rel="alternate"; type="text/markdown"')
  }
  await appendFile(join(outDir, '_headers'), headers.join('\n') + '\n')
}
