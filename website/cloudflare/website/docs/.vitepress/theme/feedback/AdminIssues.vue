<script lang="ts">
export interface Update {
  id: number
  status: '待处理' | '处理中' | '已解决' | '已关闭'
  reply: string
}
export interface Issue extends Update {
  source: 'web' | 'qq' | 'history'
  title: string
  category: string
  kind: string
  priority: 'high' | 'medium' | 'low'
  excerpt: string
  suggestion: string
  count: number
  createdAt: number
  lastAt: number
  from?: string | null
}
</script>

<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import Icon from '../blog/Icon.vue'
import AdminTime from './AdminTime.vue'

const props = defineProps<{ issues: Issue[], total: number, truncated: boolean, busy: boolean }>()
const emit = defineEmits<{ save: [update: Update], remove: [id: number], earlier: [] }>()
const statuses: Update['status'][] = ['待处理', '处理中', '已解决', '已关闭']
const priorities = { high: '高优先级', medium: '中优先级', low: '低优先级' }
const sources = { web: '网页', qq: 'QQ 群', history: 'QQ 群历史' }
const query = ref('')
const source = ref('')
const status = ref('')
const priority = ref('')
const selected = ref<number>()
const confirming = ref<number>()
const showDetail = ref(false)
const list = ref<HTMLElement>()
const detail = ref<HTMLElement>()
const drafts = reactive(new Map<number, Update>())

const filtered = computed(() => {
  const keywords = query.value.trim().toLowerCase().split(/\s+/)
  return props.issues.filter(i => {
    if ((status.value && i.status !== status.value) || (source.value && i.source !== source.value)
      || (priority.value && i.priority !== priority.value)) return false
    const text = ['#' + i.id, i.title, i.excerpt, i.category, i.kind, i.from, i.reply, i.suggestion].join(' ').toLowerCase()
    return keywords.every(term => text.includes(term))
  })
})
const active = computed(() => filtered.value.find(i => i.id === selected.value) ?? filtered.value[0])
const historicalCount = computed(() => filtered.value.reduce((total, i) => total + (i.source === 'history' ? i.count : 0), 0))
const guideLink = computed(() => {
  const item = active.value
  if (item?.source !== 'history' || !item.from || !/^[a-z0-9/-]+\.md$/.test(item.from)) return ''
  return withBase('/' + item.from.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '.html'))
})
const draft = computed(() => active.value && drafts.get(active.value.id))

function changed(i: Issue) {
  const entry = drafts.get(i.id)
  return entry && (entry.reply !== (i.reply || '') || entry.status !== i.status)
}

// Keep unsaved edits across selections. Always re-read a saved reply after server-side redaction.
watch(() => props.issues, (next, previous) => {
  const refreshed = new Map(next.map(i => [i.id, i]))
  for (const old of previous) {
    const current = refreshed.get(old.id)
    if (!current || !changed(old) || old.reply !== current.reply || old.status !== current.status) {
      drafts.delete(old.id)
    }
  }
})

watch(active, (issue) => {
  confirming.value = undefined
  if (!issue || issue.id !== selected.value) showDetail.value = false
  if (issue && !drafts.has(issue.id)) {
    drafts.set(issue.id, { id: issue.id, status: issue.status, reply: issue.reply || '' })
  }
}, { immediate: true })

function clearFilters() {
  query.value = source.value = status.value = priority.value = ''
}

async function open(issue: Issue) {
  selected.value = issue.id
  showDetail.value = true
  await nextTick()
  if (window.matchMedia('(max-width: 800px)').matches) detail.value?.focus()
}

async function back() {
  confirming.value = undefined
  showDetail.value = false
  await nextTick()
  list.value?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
}

function save() {
  if (!props.busy && active.value && draft.value && changed(active.value)) emit('save', { ...draft.value })
}

function remove() {
  if (!props.busy && active.value && confirming.value === active.value.id) {
    emit('remove', active.value.id)
    confirming.value = undefined
  }
}
</script>

<template>
  <div class="adm-issues" :class="{ 'adm-reading': showDetail }">
    <div class="adm-filters">
      <div class="adm-search">
        <Icon name="search" />
        <input v-model="query" aria-label="搜索反馈" type="search" placeholder="搜索编号、标题或内容" />
      </div>
      <select v-model="status" aria-label="筛选处理状态">
        <option value="">全部状态</option>
        <option v-for="s in statuses" :key="s">{{ s }}</option>
      </select>
      <select v-model="source" aria-label="筛选来源">
        <option value="">全部来源</option>
        <option v-for="(label, key) in sources" :key="key" :value="key">{{ label }}</option>
      </select>
      <select v-model="priority" aria-label="筛选优先级">
        <option value="">全部优先级</option>
        <option v-for="(label, key) in priorities" :key="key" :value="key">{{ label }}</option>
      </select>
    </div>
    <p class="adm-count" role="status">
      找到 {{ filtered.length }} 条反馈<span v-if="source === 'history'">，合并自 {{ historicalCount }} 项历史反馈，不计入实时日报和周报</span><span v-if="truncated">，已加载 {{ issues.length }} / {{ total }} 条
        <button class="adm-link" :disabled="busy" @click="emit('earlier')">加载更早反馈</button>
      </span>
    </p>
    <div v-if="active" class="adm-inbox">
      <div ref="list" class="adm-list" aria-label="反馈列表">
        <button v-for="issue in filtered" :key="issue.id" :aria-current="issue.id === active.id"
          class="adm-item" @click="open(issue)">
          <span class="adm-row">
            <span>#{{ issue.id }}</span>
            <span>{{ sources[issue.source] }}</span>
            <span :class="{ 'adm-urgent': issue.priority === 'high' }">{{ priorities[issue.priority] }}</span>
            <span class="adm-state" :data-state="issue.status">{{ issue.status }}</span>
          </span>
          <strong>{{ issue.title }}</strong>
          <span class="adm-row">
            <span>{{ issue.category }}</span>
            <span v-if="issue.count > 1">共 {{ issue.count }} 次</span>
            <span v-if="changed(issue)" class="adm-urgent">未保存</span>
            <AdminTime :at="issue.lastAt" />
          </span>
        </button>
      </div>
      <article v-if="draft" ref="detail" class="adm-detail adm-form" tabindex="-1">
        <button class="adm-link adm-back" @click="back"><Icon name="arrow" />返回列表</button>
        <div>
          <div class="adm-row">
            <span>#{{ active.id }}</span><span>{{ sources[active.source] }}</span>
            <span>{{ active.kind }}</span><span>{{ active.category }}</span>
            <span v-if="active.count > 1">共 {{ active.count }} 次</span>
          </div>
          <h2>{{ active.title }}</h2>
          <p class="adm-muted">{{ active.source === 'history' ? '导入于' : '首次提交于' }} <AdminTime :at="active.createdAt" /></p>
          <a v-if="guideLink" class="adm-link" :href="guideLink" target="_blank" rel="noopener noreferrer">打开相关教程或文档 ↗</a>
          <p v-else-if="active.from" class="adm-muted">来源页 {{ active.from }}</p>
        </div>
        <div>
          <h3>{{ active.source === 'history' ? '历史反馈摘要' : active.source === 'qq' ? '群消息摘要' : '反馈内容' }}</h3>
          <p class="adm-excerpt">{{ active.excerpt }}</p>
        </div>
        <div v-if="active.suggestion" class="adm-suggestion">
          <h3>处理建议</h3>
          <p>{{ active.suggestion }}</p>
        </div>
        <form class="adm-form" @submit.prevent="save">
          <label>处理状态
            <select v-model="draft.status" :disabled="busy">
              <option v-for="s in statuses" :key="s">{{ s }}</option>
            </select>
          </label>
          <label v-if="active.source === 'web'">给提交者的回复
            <textarea v-model="draft.reply" rows="4" maxlength="1000" :disabled="busy"
              placeholder="填写进度或解决办法，避免包含敏感信息" />
          </label>
          <div class="adm-row adm-hint">
            <span>{{ active.source !== 'web' ? '只更新处理状态，不向群内发送消息。' : '持有查询凭证的人可见。' }}</span>
            <span v-if="active.source === 'web'">{{ draft.reply.length }}/1000</span>
          </div>
          <div v-if="confirming !== active.id" class="adm-controls">
            <button class="adm-primary" :disabled="busy || !changed(active)">保存处理结果</button>
            <button type="button" class="adm-danger" :disabled="busy" @click="confirming = active.id">删除反馈</button>
          </div>
        </form>
        <div v-if="confirming === active.id" class="adm-suggestion" role="group" aria-label="确认删除反馈">
          <p>永久删除反馈 #{{ active.id }} 和关联统计记录？删除后无法恢复。</p>
          <div class="adm-controls">
            <button class="adm-link" :disabled="busy" @click="confirming = undefined">取消</button>
            <button class="adm-danger" :disabled="busy" @click="remove">确认删除</button>
          </div>
        </div>
      </article>
    </div>
    <div v-else class="adm-placeholder">
      <h2>{{ issues.length ? '没有匹配的反馈' : '还没有收到反馈' }}</h2>
      <button v-if="issues.length" class="adm-link" @click="clearFilters">清除筛选</button>
      <p v-else>用户提交反馈后，内容会显示在这里。</p>
    </div>
  </div>
</template>
