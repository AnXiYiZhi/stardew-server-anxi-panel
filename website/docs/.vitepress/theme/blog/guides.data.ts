import { createContentLoader } from 'vitepress'

export interface Guide {
  url: string
  title: string
  kind: string
  first: string
  example: string
  cover: number
  summary: string
  search: string
  minutes: number
}

declare const data: Guide[]
export { data }

export default createContentLoader('blog/*/*.md', {
  includeSrc: true,
  transform(pages): Guide[] {
    return pages.map(({ url, frontmatter: meta, src = '' }) => {
      const body = src.replace(/^---[\s\S]*?\n---/, '').replace('{{ $frontmatter.description }}', '').replace(/\]\(.*?\)/g, ']')
      const first = body.match(/^## (.+)$/m)?.[1] || meta.title
      const { title, kind, description: summary, example, cover } = meta
      const search = [title, summary, kind, meta.keywords, body].join('').toLowerCase().replace(/\s/g, '')
      const minutes = Math.max(1, Math.ceil(body.replace(/\s/g, '').length / 250))
      return { url, title, summary, kind, first, example, cover, search, minutes }
    }).sort((a, b) => (a.cover || 99) - (b.cover || 99))
  }
})
