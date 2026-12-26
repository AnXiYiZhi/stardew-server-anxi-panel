<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from './api'
import AdminIssues, { type Issue, type Update } from './AdminIssues.vue'
import AdminReports, { type Report } from './AdminReports.vue'
import AdminQQ, { type QQState, type QQAction } from './AdminQQ.vue'

interface Summary {
  issues: Issue[]
  total: number
  truncated: boolean
  reports: Report[]
  qq: QQState
}

const tabs = ['反馈列表', '日报周报', 'QQ 群', '修改口令'] as const
const tab = ref<typeof tabs[number]>(tabs[0])
const signedIn = ref(false)
const checking = ref(true)
const busy = ref(false)
const failure = ref('')
const notice = ref('')
const summary = ref<Summary>()
const current = ref('')
const password = ref('')
const repeat = ref('')
const generated = ref<Report>()

function reset() {
  signedIn.value = false
  tab.value = tabs[0]
  summary.value = generated.value = undefined
  current.value = password.value = repeat.value = ''
}

function selectTab(item: typeof tab.value) {
  if (tab.value === item) return
  tab.value = item
  current.value = password.value = repeat.value = ''
  notice.value = failure.value = ''
}

function handleError(err: unknown) {
  if (signedIn.value && (err as { status?: number })?.status === 401) {
    reset()
    failure.value = '登录已失效，请重新登录。'
  } else {
    failure.value = err instanceof Error ? err.message : '请求失败，请稍后再试。'
  }
}

async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  notice.value = failure.value = ''
  try { await action() }
  catch (err) { handleError(err) }
  finally { busy.value = checking.value = false }
}

async function reload() {
  summary.value = await api('admin/summary')
}

function loadEarlier() {
  run(async () => {
    const current = summary.value
    const last = current?.issues.at(-1)
    if (!current || !last) return
    const page = await api('admin/earlier', { at: last.lastAt, id: last.id })
    current.issues.push(...page.issues)
    current.truncated = page.truncated
  })
}

onMounted(() => run(async () => {
  signedIn.value = (await api('session')).loggedIn
  if (signedIn.value) await reload()
}))

function login() {
  run(async () => {
    try { await api('login', { password: current.value }) }
    finally { current.value = '' }
    signedIn.value = true
    await reload()
  })
}

function logout() {
  run(async () => {
    await api('logout', {})
    reset()
  })
}

function changePassword() {
  run(async () => {
    if (password.value !== repeat.value) {
      failure.value = '两次输入的新口令不一致。'
      return
    }
    await api('admin/password', { current: current.value, password: password.value })
    reset()
    notice.value = '口令已更新，请用新口令登录。'
  })
}

function saveIssue(update: Update) {
  run(async () => {
    await api('admin/update', update)
    notice.value = '已保存反馈 #' + update.id + ' 的处理结果。'
    await reload()
  })
}

function removeIssue(id: number) {
  run(async () => {
    await api('admin/delete', { id })
    generated.value = undefined
    notice.value = '已删除反馈 #' + id + '。'
    // Do not show the removed feedback or reports if the follow-up read fails.
    try { await reload() }
    catch (err) { summary.value = undefined; throw err }
  })
}

function generate(period: Report['period']) {
  run(async () => {
    generated.value = (await api('admin/report', { period })).report
    notice.value = period === 'day' ? '已生成今日日报。' : '已生成本周周报。'
    await reload()
  })
}

function configureQQ(payload: QQAction) {
  run(async () => {
    const { qq } = await api('admin/qq', payload)
    if (summary.value) summary.value.qq = qq
    notice.value = {
      connect: '已保存机器人配置，请完成群绑定。',
      renew: '已生成新绑定码。',
      disconnect: '已解绑并删除机器人凭据。',
      enableReleases: '已开启正式版通知，当前版本不会补发。',
      sendVersion: '请查看下方正式版通知的发送结果。',
      retryReleaseCheck: '已重试版本检查，请查看下方的检查与发送结果。',
      disableReleases: '已关闭正式版通知，群反馈收集保持不变。',
      probePermission: '已检查群主动消息权限，未发送群消息。'
    }[payload.action]
    await reload()
  })
}

let polling = false
async function pollQQ() {
  if (polling || busy.value || !summary.value) return
  const original = summary.value.qq
  polling = true
  try {
    const { qq } = await api('admin/qq')
    if (!busy.value && tab.value === 'QQ 群' && summary.value?.qq === original) {
      summary.value.qq = qq
      if (qq.bound && !original.bound) notice.value = '已绑定 QQ 群。'
    }
  } catch (err) {
    if (!busy.value && tab.value === 'QQ 群' && summary.value?.qq === original) handleError(err)
  } finally { polling = false }
}
</script>

<template>
  <section class="fb-admin" aria-label="反馈管理后台" :aria-busy="busy">
    <p v-if="checking" class="adm-placeholder" role="status">正在检查登录状态…</p>
    <form v-else-if="!signedIn" class="adm-login adm-form" @submit.prevent="login">
      <h1>管理员登录</h1>
      <input type="text" hidden autocomplete="username" value="admin" />
      <label>管理员口令
        <input v-model="current" type="password" required maxlength="128" autocomplete="current-password"
          placeholder="输入反馈中心的管理口令" :disabled="busy" />
      </label>
      <p v-if="failure" class="adm-error" role="alert">{{ failure }}</p>
      <p v-else-if="notice" class="adm-note" role="status">{{ notice }}</p>
      <button class="adm-primary" :disabled="busy">{{ busy ? '登录中…' : '登录后台' }}</button>
    </form>
    <template v-else>
      <div class="adm-head">
        <h1>反馈管理</h1>
        <button class="adm-link" :disabled="busy" @click="run(reload)">{{ busy ? '处理中…' : '刷新' }}</button>
        <button class="adm-link" :disabled="busy" @click="logout">退出登录</button>
      </div>
      <nav class="adm-nav" aria-label="管理功能">
        <button v-for="item in tabs" :key="item" :aria-pressed="item === tab" :disabled="busy" @click="selectTab(item)">
          {{ item }}
        </button>
      </nav>
      <p v-if="notice" class="adm-note" role="status">{{ notice }}</p>
      <p v-if="failure" class="adm-error" role="alert">{{ failure }}</p>
      <form v-if="tab === '修改口令'" class="adm-form adm-password" @submit.prevent="changePassword">
        <h2>修改管理员口令</h2>
        <input type="text" hidden autocomplete="username" value="admin" />
        <label>当前口令
          <input v-model="current" type="password" required maxlength="128" autocomplete="current-password" :disabled="busy" />
        </label>
        <label>新口令
          <input v-model="password" type="password" required minlength="12" maxlength="128"
            placeholder="12–128 个字符" autocomplete="new-password" :disabled="busy" />
        </label>
        <label>确认新口令
          <input v-model="repeat" type="password" required minlength="12" maxlength="128"
            autocomplete="new-password" :disabled="busy" />
        </label>
        <button class="adm-primary" :disabled="busy">保存并重新登录</button>
      </form>
      <template v-if="summary">
        <AdminIssues v-show="tab === '反馈列表'" :issues="summary.issues" :total="summary.total"
          :truncated="summary.truncated" :busy="busy" @save="saveIssue" @remove="removeIssue" @earlier="loadEarlier" />
        <AdminReports v-if="tab === '日报周报'" :reports="summary.reports" :generated="generated"
          :busy="busy" @generate="generate" />
        <AdminQQ v-if="tab === 'QQ 群'" :qq="summary.qq" :busy="busy" @configure="configureQQ" @poll="pollQQ" />
      </template>
      <p v-else-if="busy && tab !== '修改口令'" class="adm-placeholder" role="status">正在读取反馈…</p>
    </template>
  </section>
</template>

<style src="./Admin.css"></style>
