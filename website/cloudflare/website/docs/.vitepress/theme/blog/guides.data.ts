import { createContentLoader } from 'vitepress'
import { firstFix, guideOrder, guidePattern } from '../../guides'

export interface Guide {
  url: string
  title: string
  cardTitle?: string
  kind: string
  first: string
  example: string
  cover: number
  summary: string
  search: string
  minutes: number
  fix?: ReturnType<typeof firstFix>
}

declare const data: Guide[]
export { data }

export default createContentLoader([guidePattern, 'faq/index.md'], {
  includeSrc: true,
  render: true,
  transform(pages): Guide[] {
    // Keep the symptom wording from the former FAQ table searchable.
    const faq = pages.find(p => p.url === '/faq/')?.src || ''
    const symptoms = new Map<string, string>()
    for (const [, phrase, action, slug] of faq.matchAll(/^\| ([^|]+) \| \[([^\]]+)\]\(\.\.\/blog\/([\w/-]+)\.md\)/gm)) {
      const url = '/blog/' + slug + '.html'
      symptoms.set(url, (symptoms.get(url) || '') + phrase + action)
    }
    return pages.filter(p => p.url.startsWith('/blog/')).sort((a, b) => guideOrder(a) - guideOrder(b)).map(({ url, frontmatter: meta, src = '', html = '' }) => {
      const body = src.replace(/^---[\s\S]*?\n---/, '')
        .replace('{{ $frontmatter.description }}', '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<GuideShot\b[^>]*\bcaption="([^"]*)"[^>]*>/g, '$1')
        .replace(/<[^>]+>/g, '').replace(/\]\(.*?\)/g, ']')
      const first = body.match(/^## (.+)$/m)?.[1] || meta.title
      const { title, cardTitle, kind, description: summary, example, cover } = meta
      const search = [title, cardTitle, summary, kind, meta.keywords, meta.answer, body, symptoms.get(url)].join('').toLowerCase().replace(/\s/g, '')
      const minutes = Math.max(1, Math.ceil(body.replace(/\s/g, '').length / 250))
      return { url, title, cardTitle, summary, kind, first, example, cover, search, minutes, fix: firstFix(html) }
    })
  }
})
