<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'
import { useData, useRoute, withBase } from 'vitepress'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import HeroCommunityCard from './HeroCommunityCard.vue'
declare const __PUBLIC_COMMUNITY__: { number: string, link: string }
const { number: QQ_GROUP_NUMBER, link: QQ_GROUP_JOIN_URL } = __PUBLIC_COMMUNITY__
import HeroInviteCard from './HeroInviteCard.vue'
import { readingLinks } from './reading'
import Icon from './blog/Icon.vue'
import FeaturedGuides from './blog/FeaturedGuides.vue'

const route = useRoute()
const { frontmatter, page, site } = useData()
const progress = ref(0)
let outlineObserver: MutationObserver | undefined
let outlineFrame: number | undefined

const sections = [
  { prefix: '/blog/', key: 'blog', label: '常见问题' },
  { prefix: '/guide/', key: 'guide', label: '新手指南' },
  { prefix: '/deploy/', key: 'deploy', label: '部署指南' },
  { prefix: '/handbook/', key: 'handbook', label: '深度文档' },
  { prefix: '/maintain/', key: 'maintain', label: '日常维护' },
  { prefix: '/faq/', key: 'faq', label: '问题排查' },
  { prefix: '/changelog', key: 'changelog', label: '版本更新' },
]

const isHome = computed(() => frontmatter.value.layout === 'home')
const isArticle = computed(() => !isHome.value && frontmatter.value.layout !== 'page')
const related = computed(() => readingLinks(page.value.relativePath))
const showInviteHero = computed(() => isHome.value && frontmatter.value.heroInviteCard === true)
const showCommunityHero = computed(() => isHome.value && frontmatter.value.heroCommunityCard === true)
const releaseLabel = computed(() => JSON.stringify(String(frontmatter.value.release ?? '')))
const sitePath = computed(() => {
  const base = site.value.base.replace(/\/$/, '')
  return base && route.path.startsWith(base) ? route.path.slice(base.length) || '/' : route.path
})
const section = computed(() => (
  sections.find((item) => sitePath.value.startsWith(item.prefix)) ??
  { key: 'docs', label: '文档中心' }
))
const sectionClass = computed(() => `section-${section.value.key}`)
const relatedLabel = computed(() => section.value.key === 'blog' ? '相关文档' : '相关教程')

const updateProgress = () => {
  if (typeof document === 'undefined') return
  const scrollable = document.documentElement.scrollHeight - window.innerHeight
  progress.value = scrollable > 0 ? Math.min(100, Math.max(0, window.scrollY / scrollable * 100)) : 0
}

const keepActiveOutlineLinkVisible = (behavior: ScrollBehavior = 'smooth') => {
  if (typeof document === 'undefined') return
  if (outlineFrame !== undefined) window.cancelAnimationFrame(outlineFrame)

  outlineFrame = window.requestAnimationFrame(() => {
    outlineFrame = undefined
    const outline = document.querySelector<HTMLElement>('.VPDocAsideOutline')
    const activeLink = outline?.querySelector<HTMLElement>('.outline-link.active')
    if (!outline || !activeLink || outline.clientHeight <= 0 || outline.scrollHeight <= outline.clientHeight) return

    const outlineRect = outline.getBoundingClientRect()
    const activeRect = activeLink.getBoundingClientRect()
    const comfortTop = outlineRect.top + outline.clientHeight * 0.28
    const comfortBottom = outlineRect.bottom - outline.clientHeight * 0.28
    if (activeRect.top >= comfortTop && activeRect.bottom <= comfortBottom) return

    const target = outline.scrollTop
      + activeRect.top
      - outlineRect.top
      - (outline.clientHeight - activeRect.height) * 0.42
    const maxScroll = outline.scrollHeight - outline.clientHeight
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    outline.scrollTo({
      top: Math.min(maxScroll, Math.max(0, target)),
      behavior: reducedMotion ? 'auto' : behavior,
    })
  })
}

const observeActiveOutlineLink = () => {
  outlineObserver?.disconnect()
  outlineObserver = undefined

  nextTick(() => {
    const outline = document.querySelector<HTMLElement>('.VPDocAsideOutline')
    if (!outline) return

    outlineObserver = new MutationObserver((mutations) => {
      const activeLinkChanged = mutations.some((mutation) => (
        mutation.type === 'attributes'
        && mutation.target instanceof HTMLElement
        && mutation.target.classList.contains('outline-link')
      ))
      if (activeLinkChanged) keepActiveOutlineLinkVisible()
    })
    outlineObserver.observe(outline, {
      attributes: true,
      attributeFilter: ['class'],
      subtree: true,
    })
    keepActiveOutlineLinkVisible('auto')
  })
}

const updateViewportState = () => {
  updateProgress()
  keepActiveOutlineLinkVisible('auto')
}

onMounted(() => {
  updateViewportState()
  observeActiveOutlineLink()
  window.addEventListener('scroll', updateProgress, { passive: true })
  window.addEventListener('resize', updateViewportState, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateProgress)
  window.removeEventListener('resize', updateViewportState)
  outlineObserver?.disconnect()
  if (outlineFrame !== undefined) window.cancelAnimationFrame(outlineFrame)
})

watch(() => route.path, () => {
  requestAnimationFrame(updateViewportState)
  observeActiveOutlineLink()
})
</script>

<template>
  <DefaultTheme.Layout
    :class="['anxi-layout', sectionClass]"
    :style="{ '--home-release-label': releaseLabel }"
  >
    <template #layout-top>
      <div v-if="isArticle" class="reading-progress" aria-hidden="true">
        <span :style="{ width: `${progress}%` }" />
      </div>
    </template>

    <template v-if="showInviteHero" #home-hero-info-before>
      <div class="home-hero-kicker">
        <strong>AnxiPanel</strong>
        <span aria-hidden="true" />
        <small>开源自托管 · 中文优先</small>
      </div>
    </template>

    <template v-if="showInviteHero" #home-hero-image>
      <HeroInviteCard />
    </template>

    <template v-if="showCommunityHero" #home-hero-actions-after>
      <HeroCommunityCard />
    </template>

    <template #home-features-before>
      <FeaturedGuides v-if="frontmatter.featured" :items="frontmatter.featured" />
    </template>

    <template #sidebar-nav-before>
      <a class="sidebar-library" :href="withBase('/blog/')">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="M12 6C10 4 5 4 2 5v14c3-1 8-1 10 1 2-2 7-2 10-1V5c-3-1-8-1-10 1Zm0 0v14"/></svg>
        常见问题
        <Icon name="arrow" />
      </a>
    </template>

    <template #doc-before>
      <div class="doc-context">
        <nav class="doc-breadcrumb" aria-label="面包屑">
          <a :href="withBase('/')">首页</a>
          <template v-if="section.key === 'blog'">
            <span aria-hidden="true">/</span>
            <a :href="withBase('/blog/')">常见问题</a>
          </template>
          <span aria-hidden="true">/</span>
          <strong>{{ section.key === 'blog' ? frontmatter.kind : section.label }}</strong>
        </nav>
        <a v-if="related.length" class="doc-jump" href="#related-reading">
          {{ relatedLabel }}<Icon name="arrow" />
        </a>
      </div>
    </template>

    <template #doc-footer-before>
      <nav v-if="related.length" id="related-reading" class="doc-related" :aria-label="relatedLabel" tabindex="-1">
        <strong>{{ relatedLabel }}</strong>
        <a v-for="item in related" :key="item.href" :href="withBase(item.href)">
          {{ item.title }}<Icon name="arrow" />
        </a>
      </nav>
    </template>
    <template #doc-after>
      <section class="doc-help-card" aria-label="阅读帮助">
        <div>
          <strong>没有找到想要的答案？</strong>
          <p v-if="QQ_GROUP_JOIN_URL">也可以加入 <a :href="QQ_GROUP_JOIN_URL" target="_blank" rel="noopener noreferrer">QQ 交流群 {{ QQ_GROUP_NUMBER }}</a>，一起排查。</p>
        </div>
        <div class="doc-help-actions">
          <a class="secondary" :href="withBase('/blog/')">常见问题</a>
          <a :href="withBase('/feedback/') + '?from=' + encodeURIComponent(page.relativePath)">反馈中心</a>
        </div>
      </section>
    </template>
  </DefaultTheme.Layout>
</template>
