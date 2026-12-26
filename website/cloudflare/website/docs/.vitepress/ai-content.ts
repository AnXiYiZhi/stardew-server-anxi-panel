import { createContentLoader } from 'vitepress'
import { guideOrder } from './guides'
import { documentLink, tutorialSidebar } from './theme/reading'

export interface PublicArticle {
  path: string
  title: string
  text: string
  summary: string
  kind: string
  order: number
}

// Restrict input before reading files. New drafts outside the public navigation
// must never appear in the text export.
const manuals: [string, string, string[]][] = [
  ['guide', '新手指南', ['getting-started', 'choose-server', 'deploy', 'first-login']],
  ['deploy', '部署指南', ['requirements', 'quick-start', 'nas', 'windows', 'ports']],
  ['maintain', '日常维护', ['update', 'saves-backup', 'mods', 'admin', 'report-issue']],
  ['handbook', '深度文档', ['index', 'ui', 'accounts', 'install', 'server-control', 'saves', 'mods', 'players', 'jobs-logs', 'diagnostics', 'settings']],
  ['faq', '常见问题', ['index', 'known-issues']],
  ['', '更新日志', ['changelog']]
]

function sourcePath(url: string) {
  return url.slice(1).replace(/\/$/, '/index').replace(/\.html$/, '') + '.md'
}

function webLink(href: string, page: URL, root: string) {
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) return href
  const url = href.startsWith('/') ? new URL(href.slice(1), root) : new URL(href, page)
  url.pathname = url.pathname.replace(/\/index\.md$/, '/').replace(/\.md$/, '.html')
  return url.href
}

const callouts: Record<string, string> = { tip: '提示', warning: '注意', danger: '警告', info: '说明' }

function markdown(src: string, path: string, description: string, root: string) {
  const page = new URL(path, root)
  const source = src.replace(/\r\n?/g, '\n').replace(/^\uFEFF?---\n[\s\S]*?\n---\n/, '')
  // Leave fenced shell, YAML and plain-text examples byte-for-byte intact.
  return source.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/gm).map((part, i) => {
    if (i % 2) return part
    const text = part
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '')
      .replace(/\{\{\s*\$frontmatter\.description\s*\}\}/g, () => description)
      .replace(/<GuideShot\b[^>]*\/>/g, tag => {
        const caption = tag.match(/\bcaption="([^"]+)"/)?.[1] || tag.match(/\balt="([^"]+)"/)?.[1]
        return caption ? '> ' + caption : ''
      })
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt) => alt ? '> ' + alt : '')
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, label, href) =>
        '[' + label + '](' + webLink(href, page, root) + ')')
      .replace(/^:::[ \t]+(\w+)([^\n]*)\n([\s\S]*?)^:::[ \t]*$/gm, (_, type, label, body) => {
        const title = [callouts[type] || type, label.trim()].filter(Boolean).join(' · ')
        return '> **' + title + '**\n>\n' + body.trim().replace(/^/gm, '> ')
      })
      .replace(/\n{3,}/g, '\n\n')
    if (/<(?:script|style|template|[A-Z]\w*)\b|\{\{|^:::/m.test(text)) {
      throw new Error('请先为此页面的自定义标记添加纯文本转换 ' + path)
    }
    return text
  }).join('').trim()
}

function articleList() {
  const entries = new Map<string, string>()
  for (const [folder, kind, names] of manuals) {
    for (const name of names) entries.set((folder ? folder + '/' : '') + name + '.md', kind)
  }
  for (const section of tutorialSidebar()) {
    for (const { link } of section.items) {
      if (!/^\/blog\/[a-z-]+\/[a-z-]+\.html$/.test(link)) throw new Error('无效的教程路径 ' + link)
      entries.set(sourcePath(link), section.text)
    }
  }

  return entries
}

const entries = articleList()

export function hasMarkdown(path: string) {
  return path === 'index.md' || path === 'blog/index.md' || entries.has(path)
}

export async function publicArticles(root: string): Promise<PublicArticle[]> {
  const pages = await createContentLoader([...entries.keys()], {
    includeSrc: true, globOptions: { followSymbolicLinks: false }
  }).load()
  const byPath = new Map(pages.map(page => [sourcePath(page.url), page]))
  return [...entries].map(([path, kind], i) => {
    const page = byPath.get(path)
    if (!page?.src) throw new Error('找不到公开文档 ' + path)
    const meta = page.frontmatter
    const text = markdown(page.src, path, meta.description || '', root)
    const title = text.match(/^# ([^\n]+)/)?.[1].trim()
    if (!title) throw new Error('公开文档缺少一级标题 ' + path)
    return {
      path, title, text, kind: meta.kind || kind,
      summary: meta.answer || meta.description || documentLink(path)?.title || '',
      order: path.startsWith('blog/') ? guideOrder(page) : i + 1
    }
  })
}
