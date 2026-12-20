<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { withBase } from 'vitepress'
import { data as guides } from './guides.data'
import Icon from './Icon.vue'

const kinds = [...new Set(guides.map(guide => guide.kind))]
const menu = ['全部教程', ...kinds]
const search = ref<HTMLInputElement>()
const query = ref('')
const section = ref(menu[0])
const expanded = ref('')
const saved = ref<string[]>([])
const saveWarning = ref(false)
const key = 'anxipanel.blog.saved'
const savedView = '我的收藏'

const results = computed(() => {
  const terms = query.value.toLowerCase().trim().split(/\s+/)
  return kinds.filter(kind => section.value === menu[0] || section.value === savedView || section.value === kind)
    .map(kind => ({
      kind,
      items: guides.filter(g => g.kind === kind &&
        (section.value !== savedView || saved.value.includes(g.url)) &&
        terms.every(term => g.search.includes(term)))
    })).filter(group => group.items.length)
})
const count = computed(() => results.value.reduce((n, t) => n + t.items.length, 0))
const noSaved = computed(() => section.value === savedView && !saved.value.length)

function select(value = menu[0]) {
  section.value = value
  query.value = expanded.value = ''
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
  if (e.key === 'Escape') {
    expanded.value = ''
    if (document.activeElement === search.value) {
      query.value = ''
      search.value?.blur()
    }
  } else if (e.key === '/' && !e.ctrlKey && !e.altKey && !e.metaKey &&
      document.activeElement !== search.value && !e.isComposing) {
    e.preventDefault()
    search.value?.focus()
  }
}

onMounted(() => {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(list)) saved.value = list.filter(s => guides.some(g => g.url === s))
  } catch { saveWarning.value = true }
  document.addEventListener('keydown', shortcut)
})
onUnmounted(() => document.removeEventListener('keydown', shortcut))
</script>

<template>
  <div id="top" class="school">
    <a class="skip" href="#catalog">跳到教程</a>
    <header class="bound masthead">
      <a class="docs" :href="withBase('/')" aria-label="返回文档首页"><Icon name="arrow" /><span>文档首页</span></a>
      <nav aria-label="按用途筛选">
        <button v-for="item in menu" :key="item" :aria-pressed="section === item" @click="select(item)">{{ item }}</button>
      </nav>
      <button class="collection" aria-label="我的收藏" :aria-pressed="section === savedView" @click="select(section === savedView ? menu[0] : savedView)">
        <Icon name="save" /><span class="saved-label">我的收藏</span><span class="saved-count" v-if="saved.length">{{ saved.length }}</span>
      </button>
    </header>

    <main class="bound">
      <div class="intro">
        <h1>AnxiPanel <span>教程博客<svg viewBox="0 0 240 16" preserveAspectRatio="none" aria-hidden="true"><path d="M4 13 Q106 -1 233 8 Q148 5 85 14" /></svg></span></h1>
        <div class="lookup" role="search">
          <Icon name="search" />
          <input ref="search" v-model="query" type="search" placeholder="搜索教程、命令或报错信息" aria-label="搜索教程、命令或报错信息" aria-keyshortcuts="/" autocomplete="off" spellcheck="false" @input="expanded = ''" />
          <button v-if="query" aria-label="清除搜索" @click="query = ''; search?.focus()"><Icon name="cross" /></button>
          <kbd v-else aria-hidden="true">/</kbd>
        </div>
        <div class="shortcuts">
          <span>试试搜</span>
          <button v-for="term in ['Steam 登录', '邀请码', '存档', 'Mod']" :key="term" @click="trySearch(term)">{{ term }}</button>
        </div>
      </div>

      <div id="catalog" tabindex="-1">
        <p class="sr" role="status">{{ section }}，找到 {{ count }} 篇教程</p>
        <p v-if="saveWarning" role="status">浏览器限制了本地存储，收藏只能在当前页保留。</p>
        <section v-for="group in results" :key="group.kind" :aria-label="group.kind">
          <div class="topic">
            <h2>{{ group.kind }}</h2>
            <button v-if="section !== savedView" @click="section = section === group.kind ? menu[0] : group.kind; expanded = ''">
              {{ section === group.kind ? '全部分类' : '只看此类' }}
              <Icon :name="section === group.kind ? 'cross' : 'arrow'" />
            </button>
          </div>
          <div class="lessons">
            <article v-for="guide in group.items" :key="guide.url" :data-cover="guide.cover" :class="{expanded: expanded === guide.url}">
              <a class="read" :href="withBase(guide.url)" target="_self" :aria-label="guide.title" :aria-description="guide.summary">
                <div class="art">
                  <div class="illustration" aria-hidden="true"></div>
                  <div class="info">
                    <span class="step">{{ guide.first }}</span>
                    <strong v-if="guide.example">{{ guide.example }}</strong>
                    <span class="read-more">阅读教程 <Icon name="arrow" /></span>
                  </div>
                </div>
                <h3>{{ guide.title }}</h3>
                <div class="meta"><span>{{ guide.kind }}</span><i></i><Icon name="clock" />{{ guide.minutes }} 分钟</div>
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
          <h2>{{ noSaved ? '还没有收藏的教程' : '没有找到匹配的教程' }}</h2>
          <p>{{ noSaved ? '点教程标题旁的书签，下次就能在这里找到它。' : '试试更短的关键词，或清除当前筛选。' }}</p>
          <button @click="select()">查看全部教程</button>
        </div>
      </div>
    </main>

    <footer class="bound"><a :href="withBase('/')">AnxiPanel 文档</a><a href="#top">回到顶部 <Icon name="back" /></a></footer>
  </div>
</template>

<style scoped src="./style.css"></style>
