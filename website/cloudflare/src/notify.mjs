import { announcement, compareVersion, releaseFailure, releases } from './releases.mjs'

const qq = 'https://api.bot.qq.com'
const headers = { 'Content-Type': 'application/json' }
const timeout = () => AbortSignal.timeout(12000)
const groupURL = id => {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid group')
  return qq + '/v2/groups/' + encodeURIComponent(id)
}
const codeOf = data => {
  const n = Number(data?.err_code || data?.code)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

async function tokenFor(q, decrypt, request) {
  const clientSecret = await decrypt(q.secret)
  const response = await request(qq + '/app/getAppAccessToken', {
    method: 'POST', headers, redirect: 'manual', signal: timeout(),
    body: JSON.stringify({ appId: q.appId, clientSecret })
  })
  const data = await response.json()
  if (response.ok && !codeOf(data) && typeof data?.access_token === 'string' && data.access_token.trim()) {
    return { Authorization: 'QQBot ' + data.access_token }
  }
  throw new Error('QQ token unavailable')
}

// This GET is separately allowlisted. Lack of read access does not imply a
// denial of the group's send permission. Never expose the raw status payload.
export async function probePermission(q, decrypt, request = fetch) {
  try {
    const auth = await tokenFor(q, decrypt, request)
    const response = await request(groupURL(q.groupId) + '/bot_state', {
      headers: auth, redirect: 'manual', signal: timeout()
    })
    const data = await response.json()
    const code = codeOf(data)
    if (response.ok && !code && typeof data?.allow_proactive_msg === 'boolean') {
      return { permission: data.allow_proactive_msg ? 'allowed' : 'denied' }
    }
    return { permission: code === 11253 ? 'restricted' : 'error', permissionCode: code }
  } catch { return { permission: 'error' } }
}

export function publicNotifications(q, now = Date.now()) {
  const { generation, startedAt, recent = [], reserved = [], pending, ...status } = q.notices || {}
  if (status.result === 'sending' && now - status.lastAt > 60000) status.result = 'uncertain'
  const available = generation ? { available: recent.filter(v => !reserved.includes(v)) } : {}
  return { enabled: !!generation, permission: 'unknown', ...q.probe, ...status, ...available }
}

const recentVersions = (list, baseline) => list.map(r => r.version)
  .filter(v => compareVersion(v, baseline) <= 0).slice(-2).reverse()

export async function initialNotices(generation, request = fetch) {
  const list = await releases(request)
  const baseline = list.at(-1).version
  return { generation, baseline, recent: recentVersions(list, baseline), startedAt: Date.now(), checkedAt: Date.now() }
}

// Persist only validated release fields. A token failure or busy poll can then
// recover on the next cron even when the public GitHub API is rate limited.
export function queueRelease(q, release, source) {
  const state = q.notices
  if (!release || !q.groupId || !q.secret || !state?.generation ||
      !(release.publishedAt > state.startedAt) || compareVersion(release.version, state.baseline) <= 0 ||
      state.reserved?.includes(release.version)) return
  const pending = state.pending || []
  if (pending.some(item => item.version === release.version) || pending.length >= 20) return
  return { ...q, notices: { ...state,
    pending: [...pending, { ...release, source }].sort((a, b) => compareVersion(a.version, b.version))
  } }
}

async function send(group, auth, content, request) {
  // Require a message ID for confirmation. A timeout or malformed response
  // may have occurred after delivery. Never retry such a request blindly.
  try {
    const response = await request(groupURL(group) + '/messages', {
      method: 'POST', redirect: 'manual', signal: timeout(), headers: { ...headers, ...auth },
      body: JSON.stringify({ msg_type: 0, content })
    })
    const data = await response.json()
    if (response.ok && typeof data?.id === 'string' && data.id && !codeOf(data)) return { result: 'sent' }
    const code = codeOf(data)
    if (!data?.id && code && response.status < 500) return { result: 'rejected', code }
  } catch { /* outcome unknown */ }
  return { result: 'uncertain' }
}

// One durable object per site. Re-read after every I/O so that disconnect,
// opt-out, a permission event, or a concurrent cron cannot send for a stale binding.
export async function checkReleases({ read, write, decrypt, active = () => true }, request = fetch, confirmVersion = '') {
  const q = read()
  const start = q.notices
  if (!start?.generation || !q.secret || !q.groupId) return
  const current = cursor => {
    const live = read()
    if (live.secret === q.secret && live.groupId === q.groupId &&
        live.notices?.generation === start.generation && live.notices.baseline === cursor) return live
  }
  const update = (live, fields) => write({ ...live, notices: { ...live.notices, ...fields } })
  const queued = !confirmVersion && start.pending?.length
  let list
  try { list = queued ? start.pending : await releases(request) }
  catch (error) {
    const live = current(start.baseline)
    if (live) update(live, { checkedAt: Date.now(), checkError: true, checkFailure: releaseFailure(error) })
    return
  }
  // An administrator can explicitly select one of the two recent releases.
  // This does not rewind the scheduling cursor or accept arbitrary text.
  const recent = queued ? (start.recent || [start.baseline]) : recentVersions(list, start.baseline)
  if (confirmVersion && !recent.includes(confirmVersion)) return
  const release = confirmVersion
    ? list.find(r => r.version === confirmVersion)
    : list.find(r => r.publishedAt > start.startedAt && compareVersion(r.version, start.baseline) > 0)
  const alreadySent = live => live.notices.reserved?.includes(release?.version)
  let live = current(start.baseline)
  if (!live || !active() || (release && alreadySent(live))) return
  update(live, { checkedAt: Date.now(), checkError: false, checkFailure: undefined, recent })
  if (!release) return
  const attempt = { lastVersion: release.version, lastAt: Date.now(), code: undefined,
    lastSource: release.source || (confirmVersion ? 'manual' : 'poll') }
  let auth
  try { auth = await tokenFor(q, decrypt, request) }
  catch {
    live = current(start.baseline)
    if (live && !alreadySent(live)) update(live, { ...attempt, result: 'auth' })
    return
  }
  live = current(start.baseline)
  if (!live || !active() || alreadySent(live)) return
  // Advance the cursor before external I/O. The Durable Object output gate
  // commits this write before the request leaves the Worker.
  const baseline = confirmVersion ? start.baseline : release.version
  const pending = live.notices.pending?.filter(item => compareVersion(item.version, baseline) > 0)
  const claim = { ...attempt, baseline, pending: pending?.length ? pending : undefined,
    recent: queued ? [baseline, ...recent].slice(0, 2) : recentVersions(list, baseline) }
  if (live.permission === false) {
    update(live, { ...claim, result: 'denied' })
    return
  }
  const historical = compareVersion(release.version, list.at(-1).version) < 0
  const reserved = [...(live.notices.reserved || []), release.version].slice(-50)
  update(live, { ...claim, reserved, result: 'sending' })
  let outcome = await send(q.groupId, auth, announcement(release, true, historical), request)
  // QQ explicitly refused the URL. Only in this case is a plain retry safe.
  if (outcome.result === 'rejected' && outcome.code === 40054010) {
    live = current(baseline)
    if (live && live.permission !== false && active()) {
      outcome = await send(q.groupId, auth, announcement(release, false, historical), request)
    }
  }
  live = current(baseline)
  if (!live) return
  if (outcome.result === 'rejected' && outcome.code !== 40054005) {
    outcome.reserved = reserved.filter(v => v !== release.version)
  }
  if (outcome.code === 40034105 || outcome.result === 'sent') {
    if (!live.probe?.permissionAt || live.probe.permissionAt <= attempt.lastAt) {
      live = { ...live, permission: outcome.result === 'sent',
        probe: { permission: outcome.result === 'sent' ? 'allowed' : 'denied', permissionAt: Date.now() } }
    }
  }
  update(live, outcome)
}
