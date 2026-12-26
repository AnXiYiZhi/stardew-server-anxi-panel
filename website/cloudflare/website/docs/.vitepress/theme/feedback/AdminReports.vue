<script lang="ts">
export interface Report {
  period: 'day' | 'week'
  label: string
  generatedAt: number
  total: number
  web: number
  qq: number
  top: { title: string, count: number }[]
  categories: { name: string, count: number }[]
  insight: string
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AdminTime from './AdminTime.vue'

const props = defineProps<{ reports: Report[], generated?: Report, busy: boolean }>()
const emit = defineEmits<{ generate: [period: Report['period']] }>()
const periods = { day: '日报', week: '周报' }
const period = ref<Report['period']>(props.generated?.period ?? 'day')
const selected = ref<number>()
const copied = ref('')
const history = computed(() => {
  const entries = props.reports.filter(item => item.period === period.value)
  const recent = props.generated
  if (recent?.period === period.value && !entries.some(item => item.generatedAt >= recent.generatedAt)) {
    return [recent, ...entries.filter(item => item.label !== recent.label)]
  }
  return entries
})
const current = computed(() => history.value.find(item => item.generatedAt === selected.value) ?? history.value[0])

watch(() => props.generated, value => {
  if (!value) return
  period.value = value.period
  selected.value = value.generatedAt
})
watch(current, () => { copied.value = '' })

async function copyReport(report: Report) {
  const text = [
    'AnxiPanel 反馈' + periods[report.period] + ' · ' + report.label,
    '共 ' + report.total + ' 次反馈，网页 ' + report.web + ' 次，QQ 群 ' + report.qq + ' 次。',
    report.insight,
    ...report.categories.map(item => item.name + ' · ' + item.count + ' 次'),
    ...report.top.map((item, index) => (index + 1) + '. ' + item.title + ' · ' + item.count + ' 次')
  ].join('\n')
  try {
    await navigator.clipboard.writeText(text)
    copied.value = '报告已复制。'
  } catch {
    copied.value = '浏览器未允许复制，请直接选取报告内容。'
  }
}
</script>

<template>
  <section class="adm-reports" aria-label="反馈报告">
    <div class="adm-controls">
      <div class="adm-switch" role="group" aria-label="报告周期">
        <button v-for="(name, key) in periods" :key="key" :aria-pressed="key === period"
          :disabled="busy" @click="period = key; selected = undefined">{{ name }}</button>
      </div>
      <select v-if="current" :value="current.generatedAt" aria-label="选择报告日期"
        @change="selected = Number(($event.target as HTMLSelectElement).value)">
        <option v-for="entry in history" :key="entry.generatedAt" :value="entry.generatedAt">{{ entry.label }}</option>
      </select>
      <button class="adm-primary" :disabled="busy" @click="emit('generate', period)">
        {{ period === 'day' ? '生成今日日报' : '生成本周周报' }}
      </button>
    </div>
    <p class="adm-muted">
      {{ period === 'day' ? '每天 02:00 自动生成前一天的日报。' : '每周一 02:00 自动生成上周的周报。' }}按北京时间统计。
    </p>
    <article v-if="current" class="adm-report">
      <div class="adm-controls">
        <div>
          <h2>反馈{{ periods[current.period] }} · {{ current.label }}</h2>
          <p class="adm-muted">生成于 <AdminTime :at="current.generatedAt" /></p>
        </div>
        <button class="adm-link" @click="copyReport(current)">复制报告</button>
      </div>
      <p v-if="copied" role="status" class="adm-muted">{{ copied }}</p>
      <dl class="adm-totals">
        <div><dt>反馈总次数</dt><dd>{{ current.total }}</dd></div>
        <div><dt>网页提交</dt><dd>{{ current.web }}</dd></div>
        <div><dt>QQ 群反馈</dt><dd>{{ current.qq }}</dd></div>
      </dl>
      <p class="adm-suggestion">{{ current.insight }}</p>
      <div v-if="current.total" class="adm-breakdown">
        <div>
          <h3>分类分布</h3>
          <ul>
            <li v-for="item in current.categories" :key="item.name">
              <span>{{ item.name }}</span>
              <progress :value="item.count" :max="current.total" :aria-label="item.name" />
              <b>{{ item.count }} 次</b>
            </li>
          </ul>
        </div>
        <div>
          <h3>高频主题</h3>
          <ol>
            <li v-for="(item, index) in current.top" :key="item.title">
              <span>{{ index + 1 }}</span>
              <span>{{ item.title }}</span>
              <b>{{ item.count }} 次</b>
            </li>
          </ol>
        </div>
      </div>
    </article>
    <div v-else class="adm-placeholder"><h2>还没有{{ periods[period] }}</h2><p>可手动生成截至现在的统计。</p></div>
  </section>
</template>
