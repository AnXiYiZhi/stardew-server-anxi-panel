<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { withBase } from 'vitepress'
import { documentLink } from '../reading'
import { data as guides } from '../blog/guides.data'
import Icon from '../blog/Icon.vue'
import TopicCover from '../blog/TopicCover.vue'
import Admin from './Admin.vue'
import AdminTime from './AdminTime.vue'
import { api } from './api'

const types = ['使用求助', '疑似缺陷', '功能建议']
const topics = {
  安装部署: [1, 12, 7, 2], 账号验证: [8, 2, 15, 3], 联机连接: [9, 10, 16, 3],
  存档备份: [4, 13, 17, 14], 模组管理: [5, 11, 16, 8], 面板更新: [6, 14, 8, 4], 其他: [15, 3, 14, 17],
}
type Category = keyof typeof topics
const view = ref('submit')
const category = ref<Category>('安装部署')
const kind = ref(types[0])
const title = ref('')
const description = ref('')
const from = ref('')
const source = ref<{ title: string, href: string }>()
const receipt = ref('')
const query = ref('')
const item = ref<{ title: string, status: string, reply: string, lastAt: number, kind: string, category: string }>()
const pending = ref(false)
const error = ref('')
const copyLabel = ref('复制查询码')
let attempt = ''
let attemptData = ''
const tutorialTarget = computed(() => title.value || description.value || query.value || receipt.value ? '_blank' : undefined)
const suggestions = computed(() => topics[category.value]
  .map(id => guides.find(g => g.cover === id))
  .filter((guide): guide is NonNullable<typeof guide> => !!guide && guide.url !== source.value?.href)
  .slice(0, 3))

function sync() {
  const hash = location.hash.slice(1)
  if (hash === 'VPContent') return
  view.value = ['admin', 'query'].includes(hash) ? hash : 'submit'
  error.value = ''
  window.scrollTo(0, 0)
}
function open(tab: string) {
  if (pending.value) return
  if (tab === 'query' && receipt.value) query.value = receipt.value
  if (tab === 'query') item.value = undefined
  if (view.value !== tab) location.hash = tab
}
onMounted(() => {
  const path = new URLSearchParams(location.search).get('from') || ''
  const guide = guides.find(g => g.url.replace(/\.html$/, '') + '.md' === '/' + path)
  source.value = guide ? { title: guide.title, href: guide.url } : documentLink(path)
  if (source.value) {
    from.value = path
    if (/steam|account|first-login|install/.test(path)) category.value = '账号验证'
    else if (/connection|invite|ports|players|mobile|cabins|lag/.test(path)) category.value = '联机连接'
    else if (/saves|overnight|import|worlds/.test(path)) category.value = '存档备份'
    else if (/mods|sync/.test(path)) category.value = '模组管理'
    else if (/update|changelog/.test(path)) category.value = '面板更新'
    else if (/host|server-control|settings/.test(path)) category.value = '其他'
  }
  sync()
  window.addEventListener('hashchange', sync)
})
onUnmounted(() => window.removeEventListener('hashchange', sync))

async function submit() {
  if (pending.value) return
  if (title.value.trim().length < 2 || description.value.trim().length < 5) {
    error.value = '标题至少需要 2 个字，详细说明至少需要 5 个字。'
    return
  }
  pending.value = true
  error.value = ''
  try {
    const data = { title: title.value, description: description.value, kind: kind.value, category: category.value, from: from.value }
    if (attemptData !== JSON.stringify(data)) {
      attempt = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
      attemptData = JSON.stringify(data)
    }
    await api('feedback', { ...data, code: attempt })
    receipt.value = attempt
    copyLabel.value = '复制查询码'
    attempt = attemptData = title.value = description.value = ''
    window.scrollTo(0, 0)
  } catch (e) { error.value = (e as Error).message }
  finally { pending.value = false }
}

async function lookup() {
  if (pending.value) return
  pending.value = true
  item.value = undefined
  error.value = ''
  try {
    const code = query.value.replace(/[\s-]/g, '').toLowerCase()
    if (!/^[0-9a-f]{32}$/.test(code)) throw new Error('请输入提交后获得的 32 位查询码。')
    item.value = (await api('lookup', { code })).issue
  } catch (e) { error.value = (e as Error).message }
  finally { pending.value = false }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(receipt.value)
    copyLabel.value = '已复制'
  } catch { copyLabel.value = '请选中查询码手动复制' }
}
</script>

<template>
  <div class="school feedback-page">
    <div class="bound" role="main">
      <header v-if="view !== 'admin'" class="intro">
        <h1>反馈中心</h1>
        <p>{{ view === 'query' ? '输入查询码，查看处理进度和管理员回复。' : '提交使用问题、故障或建议，保存查询码即可跟进处理进度。' }}</p>
        <p v-if="source && view === 'submit' && !receipt" class="source">
          来自《<a :href="withBase(source.href)" :target="tutorialTarget" rel="noopener">{{ source.title }}</a>》
        </p>
      </header>
      <div class="masthead">
        <nav aria-label="用户反馈">
          <button :aria-pressed="view === 'submit'" @click="open('submit')">提交反馈</button>
          <button :aria-pressed="view === 'query'" @click="open('query')">查询进度</button>
          <button class="admin-tab" :aria-pressed="view === 'admin'" @click="open('admin')">
            <svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <rect x="4" y="10" width="16" height="11" rx="2.5" /><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3" />
            </svg>管理后台
          </button>
        </nav>
      </div>
      <Admin v-if="view === 'admin'" />
      <template v-else>
        <div class="workbench">
          <div class="forms">
            <form v-if="view === 'query'" class="stack" @submit.prevent="lookup">
              <label for="code">查询码</label>
              <input id="code" v-model="query" class="field code" required maxlength="64" autocomplete="off" spellcheck="false"
                placeholder="输入 32 位查询码" @input="item = undefined; error = ''" />
              <button class="primary" :disabled="pending">{{ pending ? '查询中…' : '查询进度' }}<Icon name="arrow" /></button>
              <article v-if="item" class="response" aria-live="polite">
                <strong>{{ item.status }}</strong>
                <h2>{{ item.title }}</h2>
                <p class="hint">{{ item.kind }} · {{ item.category }} · 更新于 <AdminTime :at="item.lastAt" /></p>
                <h3>管理员回复</h3>
                <p class="reply">{{ item.reply || '暂时没有回复。' }}</p>
              </article>
            </form>
            <section v-else-if="receipt" class="stack" role="status">
              <h2>反馈已提交</h2>
              <p>请妥善保存查询码。任何持有码的人都能查看反馈标题和回复。</p>
              <code class="receipt">{{ receipt }}</code>
              <div class="actions">
                <button class="primary" @click="copy">{{ copyLabel }}</button>
                <button class="link" @click="open('query')">查询进度 <Icon name="arrow" /></button>
              </div>
              <button class="link" @click="receipt = ''; query = ''; item = undefined">再提交一条反馈</button>
            </section>
            <form v-else class="composer" @submit.prevent="submit">
              <span id="kind" class="label">反馈类型</span>
              <div class="types" role="group" aria-labelledby="kind">
                <button v-for="type in types" :key="type" type="button" :aria-pressed="kind === type" :disabled="pending" @click="kind = type">{{ type }}</button>
              </div>
              <label for="category">问题分类</label>
              <div class="choice">
                <select id="category" v-model="category" class="field" :disabled="pending">
                  <option v-for="(_, type) in topics" :key="type">{{ type }}</option>
                </select>
              </div>
              <label for="title">标题</label>
              <input id="title" v-model="title" required minlength="2" maxlength="80" class="field" placeholder="一句话描述你遇到的问题" :disabled="pending" />
              <label for="details">详细说明</label>
              <div>
                <div class="write">
                  <textarea id="details" v-model="description" required minlength="5" maxlength="1500" rows="6" class="field" aria-describedby="privacy"
                    :placeholder="kind === '功能建议' ? '写下使用场景、遇到的不便和希望增加的功能' : '写下操作步骤、预期结果和实际情况'" :disabled="pending" />
                  <span class="hint">{{ description.length }}/1500</span>
                </div>
                <p id="privacy" class="hint">请勿填写密码、邀请码或服务器地址。</p>
                <button class="primary" :disabled="pending">{{ pending ? '正在提交…' : '提交反馈' }}<Icon name="arrow" /></button>
              </div>
            </form>
            <p v-if="error" role="alert" class="warning">{{ error }}</p>
          </div>
          <aside>
            <h2>相关教程</h2>
            <a v-for="guide in suggestions" :key="guide.url" :href="withBase(guide.url)" :target="tutorialTarget" rel="noopener" class="related">
              <div class="art" :data-cover="guide.cover">
                <TopicCover v-if="guide.cover >= 10 && guide.cover <= 17" class="illustration" :cover="guide.cover" />
                <div v-else class="illustration" aria-hidden="true" />
              </div>
              <span><b>{{ guide.cardTitle || guide.title }}</b><small><Icon name="clock" />{{ guide.minutes }} 分钟</small></span>
            </a>
            <a :href="withBase('/blog/')" class="link" :target="tutorialTarget" rel="noopener">查看常见问题 <Icon name="arrow" /></a>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped src="../blog/base.css"></style>
<style scoped src="./feedback.css"></style>
