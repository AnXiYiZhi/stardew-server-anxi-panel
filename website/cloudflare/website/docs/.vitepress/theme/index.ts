import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import { useRoute, useRouter, withBase } from 'vitepress'
import { nextTick, onMounted, watch } from 'vue'
import mediumZoom from 'medium-zoom'
import ThemeLayout from './ThemeLayout.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout: ThemeLayout,
  setup() {
    const route = useRoute()
    const router = useRouter()
    // Local search still indexes the original Markdown headings. Resolve those
    // internal navigations to the same questions as old bookmarked URLs.
    const redirectFaq = () => {
      const path = location.pathname.replace(/\.html$/, '')
      if (![withBase('/faq/'), withBase('/faq/index'), withBase('/faq/known-issues')].includes(path)) return
      const anchor = location.hash || (path.endsWith('known-issues') ? '#known-issues' : '')
      const href = withBase('/blog/') + anchor
      history.replaceState(history.state, '', href)
      void router.go(href)
    }
    const zoom = () => {
      mediumZoom('.vp-doc img:not(.no-zoom)', {
        background: 'var(--vp-c-bg)',
        margin: 24,
      })
    }
    onMounted(() => { redirectFaq(); zoom() })
    watch(
      () => route.path,
      () => nextTick(() => { redirectFaq(); zoom() }),
    )
  },
} satisfies Theme
