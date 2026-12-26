<script lang="ts">
export interface QQState {
  configured: boolean
  appId: string
  bound: boolean
  stage: 'connecting' | 'ready' | 'offline' | 'error' | 'stopped'
  callbackUrl: string
  bindCode: string
  expiresAt: number
  lastAt: number
  diagnostics?: { at: number, reason: string, event: string } | null
  notifications?: {
    enabled: boolean
    permission: 'allowed' | 'denied' | 'unknown' | 'restricted' | 'error'
    permissionAt?: number
    permissionCode?: number
    baseline?: string
    available?: string[]
    checkedAt?: number
    checkError?: boolean
    checkFailure?: { reason: 'rate_limit' | 'http' | 'timeout' | 'network' | 'format' | 'no_releases', status?: number }
    lastVersion?: string
    lastSource?: 'webhook' | 'sync' | 'poll' | 'manual'
    lastAt?: number
    result?: 'sending' | 'sent' | 'rejected' | 'uncertain' | 'auth' | 'denied'
    code?: number
  }
}
export type QQAction = { action: 'connect', appId: string, appSecret: string }
  | { action: 'sendVersion', version: string }
  | { action: 'renew' | 'disconnect' | 'enableReleases' | 'disableReleases' | 'probePermission' | 'retryReleaseCheck' }
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AdminTime from './AdminTime.vue'

const props = defineProps<{ qq: QQState, busy: boolean }>()
const emit = defineEmits<{ configure: [action: QQAction], poll: [] }>()
const stageNames = { connecting: '等待验证', ready: '已验证', offline: '未连接', error: '验证失败', stopped: '未接入' }
const notifications = computed<NonNullable<QQState['notifications']>>(() =>
  props.qq.notifications ?? { enabled: false, permission: 'unknown' })
const permissionNames = {
  allowed: '已允许', denied: '已关闭', unknown: '待确认', restricted: '查询受限', error: '检查失败'
}
const releaseErrors = {
  rate_limit: 'GitHub 暂时限制了请求频率', http: 'GitHub 未返回发布列表', timeout: '读取 GitHub 发布列表超时',
  network: '无法连接 GitHub', format: 'GitHub 发布列表格式异常', no_releases: '未找到符合通知条件的正式版'
}
const sourceNames = { webhook: 'GitHub 推送', sync: '正式版补同步', poll: '定时检查', manual: '手动发送' }
const deliveryNames = {
  sending: '正在发送', sent: 'QQ 已接收', rejected: 'QQ 拒绝发送',
  uncertain: '发送结果未知，请先查看群聊', auth: '机器人认证失败，请检查凭据', denied: '群未允许主动发送'
}
const diagnostics = new Map([
  ['challenge', '收到回调验证请求。若已发送绑定码，请检查 QQ 开放平台是否订阅了群内提及事件。'],
  ['unrelated', '收到其他事件。请检查 QQ 开放平台的群消息订阅和群内接收权限。'],
  ['invalid', '群消息缺少必要字段。请在目标群重新发送纯文本绑定码。'],
  ['bot', '已忽略机器人发来的消息。请用个人 QQ 发送绑定码。'],
  ['empty', '未读到文字。请在群内 @ 机器人并粘贴绑定码。'],
  ['mismatch', '收到群消息，未识别到绑定指令。请在群内 @ 机器人后只粘贴绑定码。'],
  ['wrong_code', '绑定码不匹配。请复制当前有效的绑定码重新发送。'],
  ['expired', '收到消息时绑定码已过期。请使用新的绑定码。'],
  ['app_id', '回调的 AppID 不匹配。请确认正在配置同一个机器人。'],
  ['timestamp', '回调时间戳无效或已超时。请重新发送绑定码。'],
  ['signature', '回调签名验证失败。请核对机器人凭据。'],
  ['unsigned', '收到未签名的请求。请检查 QQ 开放平台的 Webhook 配置。'],
  ['bad_payload', '回调数据格式异常。请重新发送绑定码。'],
  ['failed', '回调处理失败。请稍后重试。']
])
const appId = ref('')
const appSecret = ref('')
const confirmRemoval = ref(false)
const confirmReleases = ref(false)
const confirmCurrent = ref('')
const canSend = computed(() => {
  const n = notifications.value
  return n.enabled && n.available?.length && n.permission !== 'denied'
})
const copied = ref('')
const now = ref(Date.now())
const remaining = computed(() => Math.max(0, Math.ceil((props.qq.expiresAt - now.value) / 1000)))
const countdown = computed(() => Math.floor(remaining.value / 60) + ':' + String(remaining.value % 60).padStart(2, '0'))
let timer: ReturnType<typeof setInterval>
let lastPoll = 0
let pollUntil = now.value + 600000

onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
    const { configured, stage, bound } = props.qq
    if (!configured || props.busy || (bound && stage === 'ready') || document.hidden) return
    if (now.value < pollUntil && now.value - lastPoll >= 6000) {
      lastPoll = now.value
      emit('poll')
    }
  }, 1000)
})
onUnmounted(() => clearInterval(timer))

watch(() => props.qq.bindCode, () => {
  copied.value = ''
  pollUntil = Date.now() + 600000
})
watch(() => props.qq.configured, () => {
  appId.value = appSecret.value = copied.value = ''
  confirmRemoval.value = false
})
watch([() => props.qq.bound, () => props.qq.appId, () => notifications.value.enabled], () => {
  confirmReleases.value = false
  confirmCurrent.value = ''
})

function connect() {
  emit('configure', { action: 'connect', appId: appId.value, appSecret: appSecret.value })
  appSecret.value = ''
}

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = label + '已复制。'
  } catch {
    copied.value = '请选中' + label + '后手动复制。'
  }
}
</script>

<template>
  <section class="adm-qq">
    <div class="adm-controls">
      <h2>接入 QQ 群</h2>
      <span class="adm-muted" role="status">{{ stageNames[qq.stage] }}{{ qq.bound ? ' · 已绑定' : '' }}</span>
    </div>
    <p class="adm-muted">仅处理一个已授权群的消息，保留问题分类和摘要，不保存聊天原文。绑定后可单独开启正式版通知。</p>
    <div class="adm-qq-grid">
      <div class="adm-qq-account">
        <form v-if="!qq.configured" class="adm-form" @submit.prevent="connect">
          <h3>填写机器人凭据</h3>
          <label>AppID
            <input v-model.trim="appId" inputmode="numeric" required autocomplete="off" pattern="[0-9]{5,24}"
              title="AppID 为 5–24 位数字" placeholder="QQ 开放平台的机器人 AppID" :disabled="busy" />
          </label>
          <label>AppSecret
            <input v-model="appSecret" required type="password" autocomplete="off" pattern="[!-~]{12,256}"
              title="AppSecret 需为 12–256 位非空白 ASCII 字符" placeholder="机器人密钥" :disabled="busy" />
          </label>
          <button class="adm-primary" :disabled="busy">保存机器人配置</button>
        </form>
        <div v-else class="adm-form">
          <h3>{{ qq.bound ? '已绑定目标群' : '等待绑定目标群' }}</h3>
          <p class="adm-muted">机器人 AppID {{ qq.appId }}</p>
          <p v-if="qq.lastAt">最近收到消息 <AdminTime :at="qq.lastAt" /></p>
          <p v-if="qq.stage === 'error'" class="adm-error">请检查开放平台中的回调地址和机器人凭据。</p>
          <template v-if="!qq.bound">
            <div role="status" aria-live="polite">
              <template v-if="qq.diagnostics">
                <p class="adm-muted">最近回调 · <AdminTime :at="qq.diagnostics.at" />
                  <span v-if="qq.diagnostics.event === 'mention'"> · 群内 @</span>
                  <span v-else-if="qq.diagnostics.event === 'group'"> · 群消息</span>
                </p>
                <p>{{ diagnostics.get(qq.diagnostics.reason) || '请核对事件订阅和群消息权限。' }}</p>
              </template>
              <p v-else class="adm-muted">等待群消息。请在目标群用 QQ 的 @ 功能选中机器人，只粘贴绑定码并发送。若此处没有变化，请检查 QQ 开放平台的群消息订阅。</p>
            </div>
            <div v-if="qq.bindCode && remaining" class="adm-suggestion">
              <div class="adm-controls">
                <span class="adm-muted">绑定码 · {{ countdown }} 后失效</span>
                <button class="adm-link" @click="copy(qq.bindCode, '绑定码')">复制绑定码</button>
              </div>
              <code class="adm-code">{{ qq.bindCode }}</code>
            </div>
            <p v-else class="adm-muted">当前没有有效绑定码，请重新生成。</p>
            <button class="adm-secondary" :disabled="busy" @click="emit('configure', { action: 'renew' })">重新生成绑定码</button>
          </template>
          <section v-else class="adm-releases" aria-labelledby="adm-releases-title">
            <div class="adm-controls">
              <h3 id="adm-releases-title">正式版通知</h3>
              <span :class="notifications.enabled ? 'adm-note' : 'adm-muted'" role="status">
                {{ notifications.enabled ? '已开启' : '已关闭' }}
              </span>
            </div>
            <p>优先接收 GitHub 正式版推送，每 15 分钟再检查一次。仅向已绑定的群通知新版本，每版一条，关闭通知不影响收集反馈。</p>
            <div class="adm-controls">
              <span role="status">群主动消息 · {{ permissionNames[notifications.permission] }}</span>
              <button class="adm-link" :disabled="busy" @click="emit('configure', { action: 'probePermission' })">仅检查权限</button>
            </div>
            <p v-if="notifications.permissionAt" class="adm-muted">权限更新于 <AdminTime :at="notifications.permissionAt" />
              <span v-if="notifications.permissionCode"> · QQ 错误码 {{ notifications.permissionCode }}</span>
            </p>
            <p v-if="notifications.permission === 'restricted'" class="adm-muted">QQ 仅允许白名单机器人查询权限。请群主在手机 QQ 确认主动消息开关。</p>
            <p v-else-if="notifications.permission === 'error'" class="adm-error">未能读取群权限，请稍后再试或在手机 QQ 确认。</p>
            <p v-if="notifications.permission !== 'allowed'" :class="notifications.permission === 'denied' ? 'adm-error' : 'adm-muted'">
              请群主在手机 QQ 的群成员列表中点「AnxiPanel 小助手」，开启「允许主动发送消息」。检查权限不会发群消息。
            </p>
            <div v-if="notifications.enabled || notifications.result" class="adm-muted" role="status">
              <p v-if="notifications.enabled && notifications.baseline">从 {{ notifications.baseline }} 之后的正式版开始通知</p>
              <p v-if="notifications.checkedAt">最近检查版本 <AdminTime :at="notifications.checkedAt" /></p>
              <template v-if="notifications.enabled && notifications.checkError">
                <p class="adm-error">备用检查未完成，{{ notifications.checkFailure ? releaseErrors[notifications.checkFailure.reason] : '读取正式版失败' }}<span v-if="notifications.checkFailure?.status">（HTTP {{ notifications.checkFailure.status }}）</span>。稍后会自动重试，仍可接收 GitHub 推送。</p>
                <button class="adm-secondary" :disabled="busy || confirmRemoval" @click="emit('configure', { action: 'retryReleaseCheck' })">立即重试，有新版本时发送群通知</button>
              </template>
              <p v-if="notifications.result" :class="{ 'adm-error': !['sending', 'sent'].includes(notifications.result) }">
                {{ notifications.lastVersion }} · {{ deliveryNames[notifications.result] }}
                <span v-if="notifications.lastSource"> · {{ sourceNames[notifications.lastSource] }}</span>
                <span v-if="notifications.code"> · QQ 错误码 {{ notifications.code }}</span>
                <AdminTime v-if="notifications.lastAt" :at="notifications.lastAt" />
              </p>
            </div>
            <template v-if="canSend && !confirmRemoval">
              <div v-if="notifications.available?.includes(confirmCurrent)" class="adm-form adm-suggestion" role="group" aria-label="确认发送版本通知">
                <p>立即向已绑定的 QQ 群发送 {{ confirmCurrent }} 的正式版通知。群成员会看到真实消息。</p>
                <div class="adm-controls">
                  <button class="adm-secondary" :disabled="busy" @click="confirmCurrent = ''">取消</button>
                  <button class="adm-primary" :disabled="busy" @click="emit('configure', { action: 'sendVersion', version: confirmCurrent }); confirmCurrent = ''">确认发送</button>
                </div>
              </div>
              <div v-else class="adm-controls">
                <button v-for="version in notifications.available" :key="version" class="adm-secondary" :disabled="busy" @click="confirmCurrent = version">发送 {{ version }} 通知</button>
              </div>
            </template>
            <button v-if="notifications.enabled" class="adm-secondary" :disabled="busy || confirmRemoval"
              @click="emit('configure', { action: 'disableReleases' })">关闭正式版通知</button>
            <div v-else-if="confirmReleases" class="adm-form adm-suggestion" role="group" aria-label="确认开启正式版通知">
              <p>确认后，小助手会自动向已绑定的群发送版本号、更新摘要和发布链接。当前版本和历史版本均不补发。</p>
              <div class="adm-controls">
                <button class="adm-secondary" :disabled="busy" @click="confirmReleases = false">取消</button>
                <button class="adm-primary" :disabled="busy" @click="emit('configure', { action: 'enableReleases' })">确认开启</button>
              </div>
            </div>
            <button v-else class="adm-primary" :disabled="busy || confirmRemoval" @click="confirmReleases = true">开启正式版通知</button>
          </section>
          <div v-if="confirmRemoval" class="adm-form" role="group" aria-label="确认解除绑定">
            <p>将停止接收群消息、关闭正式版通知并删除机器人凭据。再次接入需要重新配置和绑定。</p>
            <div class="adm-controls">
              <button class="adm-secondary" :disabled="busy" @click="confirmRemoval = false">取消</button>
              <button class="adm-danger" :disabled="busy" @click="emit('configure', { action: 'disconnect' })">确认删除配置</button>
            </div>
          </div>
          <button v-else class="adm-danger" :disabled="busy || confirmReleases" @click="confirmRemoval = true">
            {{ qq.bound ? '解绑并删除配置' : '删除机器人配置' }}
          </button>
        </div>
      </div>
      <div class="adm-qq-help">
        <h3>设置 Webhook 并绑定群聊</h3>
        <ol>
          <li>保存机器人凭据后，在 QQ 开放平台选择 Webhook，将下方地址填入回调地址。
            <div class="adm-callback">
              <input :value="qq.callbackUrl" readonly aria-label="Webhook 回调地址" @focus="($event.target as HTMLInputElement).select()" />
              <button class="adm-link" :disabled="!qq.callbackUrl" @click="copy(qq.callbackUrl, '回调地址')">复制地址</button>
            </div>
          </li>
          <li>订阅群内提及事件 <code>GROUP_AT_MESSAGE_CREATE</code>。如果有全量消息权限，可再订阅 <code>GROUP_MESSAGE_CREATE</code>。保存后等待「已验证」。</li>
          <li>先向群成员说明收集范围、用途和保留期，再将机器人加入目标群。由群主在手机 QQ 授权。只开放 @ 消息权限时，机器人仅能收到提及它的消息。</li>
          <li>在目标群 @ 机器人并粘贴绑定码发送。绑定码 10 分钟内有效，确认这里显示「已绑定」即可。</li>
        </ol>
        <p v-if="qq.bound" class="adm-muted">要同步群主动消息开关，管理员可在 QQ 开放平台的事件订阅与回调中订阅 <code>GROUP_BOT_PROACTIVE_MSG_CHANGE</code>。无需开放全部群消息。</p>
        <p class="adm-muted">只处理绑定后的新消息。问题摘要在最后一次更新 90 天后清理，汇总报告保留 90 天。解绑后停止接收，已有反馈可在列表中删除。</p>
      </div>
    </div>
    <p v-if="copied" role="status" class="adm-note">{{ copied }}</p>
  </section>
</template>
