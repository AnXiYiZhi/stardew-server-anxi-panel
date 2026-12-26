<script lang="ts">
// Keep the catalog position useful when the reader returns within this visit.
let lastFilter: { section: string, query: string } | undefined
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue'
import { withBase } from 'vitepress'
import { data as guides, type Guide } from './guides.data'
import { data as questions, type Question } from './questions.data'
import QuestionReader from './QuestionReader.vue'
import Icon from './Icon.vue'
import TopicCover from './TopicCover.vue'

const menu = ['全部', '图文教程', '快速解答', '已知问题']
const anchors = ['', 'guides', 'faq', 'known-issues']
const guideKinds = [...new Set(guides.map(guide => guide.kind))]
const catalog = [...guides, ...questions]
const groups = [...guideKinds, menu[2], menu[3]]
const opened = shallowRef<Question>()
const search = ref<HTMLInputElement>()
const query = ref('')
const section = ref(menu[0])
const expanded = ref('')
const saved = ref<string[]>([])
const saveWarning = ref(false)
const key = 'anxipanel.blog.saved'
const savedView = '我的收藏'

const active = computed(() => guideKinds.includes(section.value) ? menu[1] : section.value)
const results = computed(() => {
  const terms = query.value.toLowerCase().trim().split(/\s+/)
  return groups.filter(kind =>
    section.value === menu[0] || section.value === savedView || section.value === kind ||
    (section.value === menu[1] && guideKinds.includes(kind))
  ).map(kind => ({
    kind,
    items: catalog.filter(g => g.kind === kind &&
      (section.value !== savedView || saved.value.includes(g.url)) &&
      terms.every(term => g.search.includes(term)))
  })).filter(group => group.items.length)
})
const count = computed(() => results.value.reduce((n, t) => n + t.items.length, 0))
const noSaved = computed(() => section.value === savedView && !saved.value.length)

function select(value = menu[0], preserveQuery = false) {
  section.value = value
  expanded.value = ''
  if (!preserveQuery) query.value = ''
  const anchor = anchors[menu.indexOf(active.value)]
  history.replaceState({ ...history.state, scrollPosition: null }, '', location.pathname + (anchor ? '#' + anchor : ''))
}

function read(event: MouseEvent, card: Guide | Question) {
  if (!('html' in card) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  history.replaceState({ ...history.state, scrollPosition: window.scrollY }, '')
  history.pushState({ answer: true }, '', withBase(card.url))
  expanded.value = ''
  opened.value = card
}

function dismiss() {
  if (history.state?.answer) {
    history.back()
    return
  }
  opened.value = undefined
  select(section.value, true)
}

async function followAnchor() {
  if (!location.pathname.endsWith('/blog/')) return
  let id = ''
  try { id = decodeURIComponent(location.hash.slice(1)) } catch { return }
  if (!id && new URLSearchParams(location.search).get('section') === 'known') id = 'known-issues'
  const item = questions.find(q => q.id === id)
  if (item) {
    if (!history.state?.answer && history.state?.scrollPosition == null) section.value = item.kind
    opened.value = item
    return
  }
  if (opened.value) {
    opened.value = undefined
    return
  }
  if (!id) {
    section.value = menu[0]
    query.value = ''
    return
  }
  if (id === 'top' || id === 'catalog' || id === 'VPContent') return
  const alias: Record<string, string> = { '按现象找教程': 'guides', '常见问题': 'faq', '已知问题-上游-junimoserver': 'known-issues' }
  id = alias[id] || id
  if (anchors.includes(id)) section.value = menu[anchors.indexOf(id)]
  else if (id !== '还是没解决') return
  query.value = expanded.value = ''
  await nextTick()
  if (!location.pathname.endsWith('/blog/')) return
  const target = document.getElementById(id)
  if (location.search === '?section=known') history.replaceState(history.state, '', location.pathname + '#' + id)
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }))
}

function trySearch(term: string) {
  select()
  query.value = term
  search.value?.focus()
}

function bookmark(url: string) {
  saved.value = saved.value.includes(url) ? saved.value.filter(s => s !== url) : [...saved.value, url]
  try { localStorage.setItem(key, JSON.stringify(saved.value)) }
  catch { saveWarning.value = true }
}

function shortcut(e: KeyboardEvent) {
  if (e.key !== 'Escape' || opened.value) return
  expanded.value = ''
  if (document.activeElement === search.value) {
    query.value = ''
    search.value?.blur()
  }
}

onMounted(() => {
  if (lastFilter && history.state?.scrollPosition != null) {
    section.value = lastFilter.section
    query.value = lastFilter.query
  }
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(list)) saved.value = list.filter(s => catalog.some(g => g.url === s))
  } catch { saveWarning.value = true }
  if (!lastFilter || history.state?.scrollPosition == null || (location.hash && !anchors.includes(location.hash.slice(1)))) followAnchor()
  window.addEventListener('hashchange', followAnchor)
  document.addEventListener('keydown', shortcut)
})
onBeforeUnmount(() => {
  lastFilter = { section: section.value, query: query.value }
  window.removeEventListener('hashchange', followAnchor)
  document.removeEventListener('keydown', shortcut)
})
</script>

<template>
  <div id="top" class="school">
    <a class="skip" href="#catalog">跳到问题列表</a>
    <main class="bound">
      <header class="intro">
        <div>
          <h1>常见问题</h1>
          <p>输入报错查找答案，或跟着图文教程操作。各项设置详见<a :href="withBase('/handbook/')">使用手册</a>。</p>
        </div>
        <div class="filter">
          <div class="lookup" role="search" aria-label="筛选问题和教程">
            <Icon name="search" />
            <input ref="search" v-model="query" type="search" placeholder="搜索问题、报错或教程" aria-label="搜索问题、报错或教程" autocomplete="off" spellcheck="false" @input="expanded = ''" />
            <button v-if="query" aria-label="清除筛选词" @click="query = ''; search?.focus()"><Icon name="cross" /></button>
          </div>
          <div class="shortcuts">
            <span>常用</span>
            <button v-for="term in ['Steam 登录', '邀请码', '存档', 'Mod']" :key="term" @click="trySearch(term)">{{ term }}</button>
          </div>
        </div>
      </header>
      <div class="masthead">
        <nav aria-label="按用途筛选">
          <button v-for="item in menu" :key="item" :aria-pressed="active === item" @click="select(item)">{{ item }}</button>
        </nav>
        <button class="collection" aria-label="我的收藏" :aria-pressed="section === savedView" @click="select(section === savedView ? menu[0] : savedView)">
          <Icon name="save" /><span class="saved-label">我的收藏</span><span class="saved-count" v-if="saved.length">{{ saved.length }}</span>
        </button>
      </div>

      <div id="catalog" tabindex="-1">
        <p class="sr" role="status">{{ section }}，找到 {{ count }} 篇内容</p>
        <p v-if="saveWarning" role="status">浏览器限制了本地存储，收藏只能在当前页保留。</p>
        <section v-for="group in results" :key="group.kind" :aria-label="group.kind">
          <div class="topic">
            <h2>{{ group.kind }}<span>{{ group.items.length }} 篇</span></h2>
            <button v-if="section !== savedView" @click="select(section === group.kind ? (guideKinds.includes(group.kind) ? menu[1] : menu[0]) : group.kind, true)">
              {{ section === group.kind ? '全部分类' : '只看此类' }}
              <Icon :name="section === group.kind ? 'cross' : 'arrow'" />
            </button>
          </div>
          <div class="lessons">
            <article v-for="guide in group.items" :key="guide.url" :data-cover="guide.cover" :class="{expanded: expanded === guide.url}">
              <a class="read" :href="withBase(guide.url)" :aria-label="guide.title" :aria-description="guide.fix ? guide.fix.title + '。' + guide.summary : guide.summary"
                :target="'html' in guide ? '_self' : undefined" :aria-haspopup="'html' in guide ? 'dialog' : undefined"
                @click="read($event, guide)">
                <div class="art">
                  <TopicCover v-if="guide.cover >= 10" class="illustration" :cover="guide.cover" />
                  <div v-else class="illustration" aria-hidden="true"></div>
                  <div class="info">
                    <span class="step">{{ guide.first }}</span>
                    <strong v-if="guide.example">{{ guide.example }}</strong>
                    <span class="read-more">{{ 'html' in guide ? '查看解答' : '阅读教程' }} <Icon name="arrow" /></span>
                  </div>
                </div>
                <h3>{{ guide.cardTitle || guide.title }}</h3>
                <div class="meta">
                  <span>{{ guide.kind }}</span><i></i><span class="duration"><Icon name="clock" />{{ guide.minutes }} 分钟</span>
                  <span v-if="guide.fix" class="fix-label" :title="guide.fix.title">{{ guide.fix.label }}</span>
                </div>
              </a>
              <button class="bookmark" :aria-label="(saved.includes(guide.url) ? '取消收藏' : '收藏') + guide.title"
                :aria-pressed="saved.includes(guide.url)" @click="bookmark(guide.url)">
                <Icon name="save" />
              </button>
              <button class="peek" :aria-label="'预览' + guide.title" :aria-expanded="expanded === guide.url"
                @click="expanded = expanded === guide.url ? '' : guide.url">
                <Icon :name="expanded === guide.url ? 'cross' : 'eye'" />
              </button>
            </article>
          </div>
        </section>
        <div v-if="!count" class="empty">
          <Icon :name="noSaved ? 'save' : 'search'" />
          <h2>{{ noSaved ? '还没有收藏的内容' : '没有找到匹配的内容' }}</h2>
          <p>{{ noSaved ? '点卡片标题旁的书签，下次就能在这里找到它。' : '试试更短的关键词，或清除当前筛选。' }}</p>
          <button @click="select()">查看全部问题</button>
          <a v-if="!noSaved" class="ask" :href="withBase('/feedback/')">去反馈中心提问 <Icon name="arrow" /></a>
        </div>
      </div>
    </main>

    <QuestionReader v-if="opened" :key="opened.url" :item="opened" :saved="saved.includes(opened.url)"
      @save="bookmark(opened.url)" @close="dismiss" />

    <footer class="bound" id="还是没解决">
      <a :href="withBase('/feedback/')">还没解决？提交反馈 <Icon name="arrow" /></a>
      <a href="#top">回到顶部 <Icon name="back" /></a>
    </footer>
  </div>
</template>

<style scoped src="./base.css"></style>
<style scoped src="./style.css"></style>
