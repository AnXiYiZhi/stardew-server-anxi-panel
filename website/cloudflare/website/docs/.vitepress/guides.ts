import { createContentLoader, type ContentData } from 'vitepress'

export const guidePattern = 'blog/*/*.md'

// Only an unqualified "v… 已解决" applies to the whole card. A suffix
// describes a specific symptom within a broader article or answer.
export function firstFix(html: string) {
  for (const [, heading] of html.matchAll(/<p class="custom-block-title">([^\n]*?)<\/p>/g)) {
    const title = heading.replace(/<[^>]+>/g, '').trim()
    const match = /^(v\d+\.\d+\.\d+) 已解决(?: · (.+))?$/.exec(title)
    if (match) return { label: match[2] ? '含 ' + match[1] + ' 修复' : title, title }
  }
}

export function guideOrder({ frontmatter }: ContentData) {
  return Number(frontmatter.order ?? frontmatter.cover ?? 99)
}

// Lazily initialise after VitePress has resolved the source directory.
let catalog: ReturnType<typeof createContentLoader<ContentData[]>>
export function guideCatalog() {
  catalog ??= createContentLoader(guidePattern, {
    transform: pages => pages.sort((a, b) => guideOrder(a) - guideOrder(b)),
  })
  return catalog.load()
}
