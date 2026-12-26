import assert from 'node:assert/strict'
import { createHmac, createPrivateKey, randomBytes, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Miniflare } from 'miniflare'

const origin = 'https://feedback.test'
const modules = Object.fromEntries(['worker', 'store', 'analysis', 'qq', 'knowledge', 'releases', 'notify'].map(name => [
  name + '.mjs', { type: 'esm', contents: readFileSync(new URL('../src/' + name + '.mjs', import.meta.url), 'utf8') }
]))
const random = () => randomBytes(16).toString('hex')
const feedback = {
  title: '上传存档失败', category: '存档备份', kind: '疑似缺陷',
  description: '选择 ZIP 后没有开始预览，联系 me@example.invalid', from: ''
}

// Run the actual entrypoint and SQLite Durable Object in a fresh local workerd per test.
// All credentials are generated in memory. No Cloudflare account, .env or QQ network required.
function fixture(t, outbound = () => { throw new Error('Unexpected external request') }) {
  const guard = randomBytes(32).toString('hex')
  const password = random()
  const hash = createHmac('sha256', guard).update(password).digest('hex')
  const privateValues = [guard, password, hash]
  const runtime = new Miniflare({
    cf: false, enableDevRegistry: false, telemetry: { enabled: false },
    workers: [{
      config: {
        name: 'feedback-tests', compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'],
        exports: { FeedbackHub: { type: 'durable-object', storage: 'sqlite' } },
        env: { GUARD: { type: 'text', value: guard }, ADMIN_HASH: { type: 'text', value: hash } },
        manifest: { mainModule: 'worker.mjs', modules }
      },
      dev: { outboundService: { type: 'fetcher', handler: outbound } }
    }]
  })
  t.after(() => runtime.dispose())

  async function request(path, body, { cookie, status = 200, headers = {} } = {}) {
    const post = body !== undefined
    const response = await runtime.dispatchFetch(origin + '/api/' + path, {
      method: post ? 'POST' : 'GET',
      headers: {
        ...(post && { Origin: origin, 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }), ...headers
      },
      body: post ? JSON.stringify(body) : undefined
    })
    const raw = await response.text()
    assert.equal(response.status, status, path + ' status ' + response.status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.ok(!privateValues.some(value => raw.includes(value)), path + ' returned private data')
    const data = JSON.parse(raw)
    if (status >= 400) assert.equal(typeof data.error, 'string')
    return { data, setCookie: response.headers.get('set-cookie') }
  }

  async function api(...args) { return (await request(...args)).data }
  async function login(value = password) {
    const { setCookie } = await request('login', { password: value })
    assert.match(setCookie, /^__Host-anxi=[0-9a-f]{64};/)
    for (const flag of ['HttpOnly', 'Secure', 'Path=/', 'SameSite=Strict']) {
      assert.ok(setCookie.split('; ').includes(flag), 'missing cookie flag ' + flag)
    }
    return { cookie: setCookie.split(';')[0] }
  }
  const scheduled = async cron => (await runtime.getWorker()).scheduled({ cron, scheduledTime: Date.now() })
  const hook = (data, event = 'release', status = 200) => {
    const key = createHmac('sha256', guard).update('anxipanel/github-release-webhook/v1/1276792179').digest('hex')
    const mac = createHmac('sha256', key).update(JSON.stringify(data)).digest('hex')
    return api('github/releases', data, { status, headers: {
      'X-Hub-Signature-256': 'sha256=' + mac,
      ...(event === 'sync' ? { 'X-Anxi-Event': event } : { 'X-GitHub-Event': event })
    } })
  }
  return { api, request, login, password, privateValues, scheduled, hook }
}

test('anonymous requests, foreign origins and invalid input leave the inbox untouched', async t => {
  const { api, login } = fixture(t)
  assert.deepEqual(await api('health'), { ok: true })
  assert.equal((await api('session')).loggedIn, false)
  for (const [path, body] of [
    ['summary'], ['earlier', { at: Date.now(), id: 1 }], ['qq'], ['qq', { action: 'disconnect' }], ['password', {}],
    ['report', { period: 'day' }], ['update', {}], ['delete', { id: 1 }]
  ]) await api('admin/' + path, body, { status: 401 })
  const admin = await login()
  const valid = { ...feedback, code: random() }
  await api('feedback', valid, { status: 403, headers: { Origin: 'https://elsewhere.test' } })
  await api('admin/report', { period: 'week' }, { ...admin, status: 403, headers: { Origin: 'null' } })
  await api('feedback', valid, { status: 400, headers: { 'Content-Type': 'text/plain' } })
  for (const invalid of [
    { code: 'bad' }, { title: '短' }, { description: '太短' }, { description: 'a'.repeat(1501) },
    { from: 'https://example.invalid' }, { kind: 'invalid' }, { category: 'invalid' }
  ]) await api('feedback', { ...valid, ...invalid }, { status: 400 })
  await api('lookup', { code: 'bad' }, { status: 400 })
  await api('lookup', { code: valid.code }, { status: 404 })
  const summary = await api('admin/summary', undefined, admin)
  assert.equal(summary.total, 0)
  assert.equal(summary.reports.length, 0)
})

test('a receipt tracks one issue through submission, reply, reports and permanent deletion', async t => {
  const { api, login, privateValues } = fixture(t)
  const code = random()
  privateValues.push(code, 'me@example.invalid')
  const body = { ...feedback, code, from: 'blog/manage/saves.md' }
  await api('feedback', body)
  await api('feedback', body)
  await api('lookup', { code: random() }, { status: 404 })
  const { issue } = await api('lookup', { code })
  assert.equal(issue.title, feedback.title)
  assert.equal(issue.status, '待处理')
  assert.deepEqual(Object.keys(issue).sort(), ['category', 'createdAt', 'kind', 'lastAt', 'reply', 'status', 'title'])

  const admin = await login()
  const summary = await api('admin/summary', undefined, admin)
  assert.equal(summary.total, 1)
  const [{ id, source, count, from, excerpt }] = summary.issues
  await api('admin/earlier', { at: 'invalid', id }, { ...admin, status: 400 })
  const page = await api('admin/earlier', { at: summary.issues[0].lastAt, id }, admin)
  assert.deepEqual(page, { issues: [], truncated: false })
  assert.equal(source, 'web')
  assert.equal(count, 1)
  assert.equal(from, body.from)
  assert.match(excerpt, /选择 ZIP/)
  const update = { id, status: '处理中', reply: '已复现，正在排查预览步骤。' }
  await api('admin/update', { ...update, reply: 'a'.repeat(1001) }, { ...admin, status: 400 })
  await api('admin/update', { ...update, status: '未知' }, { ...admin, status: 400 })
  await api('admin/update', update, admin)
  const { issue: changed } = await api('lookup', { code })
  assert.equal(changed.status, update.status)
  assert.equal(changed.reply, update.reply.normalize('NFKC'))

  for (const period of ['day', 'week']) {
    const { report } = await api('admin/report', { period }, admin)
    assert.equal(report.period, period)
    // The test may run across midnight in Beijing.
    const day = ms => Math.floor((ms + 8 * 3600000) / 86400000)
    if (day(issue.createdAt) === day(report.generatedAt)) {
      assert.equal(report.web, 1)
      assert.equal(report.total, 1)
      assert.equal(report.top[0].title, body.title)
    }
  }
  await api('admin/delete', { id }, admin)
  await api('lookup', { code }, { status: 404 })
  const cleaned = await api('admin/summary', undefined, admin)
  assert.equal(cleaned.total, 0)
  assert.equal(cleaned.reports.length, 2)
  for (const report of cleaned.reports) {
    assert.equal(report.total, 0)
    assert.deepEqual(report.top, [])
    assert.deepEqual(report.categories, [])
  }
  await api('admin/delete', { id }, { ...admin, status: 404 })
})

test('changing the administrator password revokes all sessions and supersedes the initial password', async t => {
  const { api, request, login, password, privateValues } = fixture(t)
  const first = await login()
  const second = await login()
  const next = random()
  privateValues.push(next)
  for (const admin of [first, second]) assert.ok((await api('session', undefined, admin)).loggedIn)
  await api('admin/password', { current: password, password: 'short' }, { ...first, status: 400 })
  await api('admin/password', { current: random(), password: next }, { ...first, status: 400 })
  await api('admin/password', { current: password, password: next }, first)
  for (const admin of [first, second]) {
    assert.equal((await api('session', undefined, admin)).loggedIn, false)
    await api('admin/summary', undefined, { ...admin, status: 401 })
  }
  await api('login', { password }, { status: 401 })
  const current = await login(next)
  const { setCookie } = await request('logout', {}, current)
  assert.match(setCookie, /Max-Age=0/)
  await api('admin/summary', undefined, { ...current, status: 401 })
})

test('admin imports only reviewed summaries and can safely retry without changing counts or moderation', async t => {
  const { api, login, privateValues } = fixture(t)
  const path = 'admin/import-history'
  const key = random() + random()
  const item = {
    key, title: '如何让好友加入农场？', excerpt: '面板可访问，好友却无法加入游戏。',
    suggestion: '核对目标世界映射的 UDP 24642 和 27015 端口。',
    priority: 'medium', kind: '使用求助', category: '联机连接', status: '待处理',
    count: 8, from: 'blog/fix/connection.md',
  }
  const batch = { items: [item, { ...item, title: '如何控制房主', key: random()+random(), count: 1, from: '' }] }
  privateValues.push(key, 'hidden@example.invalid', 'UnexpectedSecret')
  await api(path, batch, {status: 401})
  const admin = await login()
  const summary = () => api('admin/summary', undefined, admin)
  await api(path, batch, {...admin, status: 403, headers: {Origin: 'https://elsewhere.test'}})
  await api(path, undefined, {...admin, status: 404})
  for (const bad of [
    {}, {items: []}, {items: [null]}, {items: Array(16).fill(item)}, {...batch, raw: 'UnexpectedSecret'},
    {items: Array(15).fill({...item, excerpt: '内容'.repeat(500)})}
  ]) await api(path, bad, {...admin, status: 400})
  for (const invalid of [
    {id: 1}, {author: 'UnexpectedSecret'}, {key: 'a'.repeat(63)}, {key: 'A'.repeat(64)}, {key: [key]},
    {status: '无需跟进'}, {priority: 'urgent'}, {category: '历史'}, {kind: '私信'},
    {count: 0}, {count: 326}, {count: '1'}, {count: 1.5}, {from: '../a.md'}, {from: null},
    {from: 'blog/fix/123456789.md'}, {from: 'blog/fix/u08.md'},
    {title: ''}, {title: '长'.repeat(81)}, {excerpt: '长'.repeat(1201)}, {suggestion: '长'.repeat(1201)},
    {excerpt: '请联系 hidden@example.invalid'}, {title: '@个人的消息'}, {suggestion: '密码：UnexpectedSecret'},
    {excerpt: '成员 U03'}, {title: '群消息 #123'}, {excerpt: '绑定-abcdefgh'}, {excerpt: '私网 192.168.1.100'},
    {suggestion: 'https://example.invalid/help'}, {excerpt: '账号１２３４５６７８'}, {title: '提问\u200b者'},
  ]) await api(path, {items: [item, {...item, ...invalid}]}, {...admin, status: 400})
  assert.equal((await summary()).total, 0)
  assert.deepEqual(await api(path, batch, admin), {ok: true, inserted: 2, skipped: 0})
  const first = await summary()
  assert.equal(first.total, 2)
  const saved = first.issues.find(i => i.title === item.title)
  assert.equal(saved.source, 'history')
  for (const k of Object.keys(item).filter(k => k !== 'key')) assert.equal(saved[k], item[k])
  assert.equal(saved.createdAt, saved.lastAt)
  await api('lookup', {code: key.slice(0,32)}, {status: 404})
  await api('admin/update', {id: saved.id, status: '已解决', reply: 'UnexpectedSecret'}, admin)
  const beforeRetry = await summary()
  assert.deepEqual(await api(path, batch, admin), {ok: true, inserted: 0, skipped: 2})
  assert.deepEqual(await summary(), beforeRetry)
  assert.equal(beforeRetry.issues.find(i => i.id === saved.id).status, '已解决')
  for (const period of ['day','week']) {
    const {report} = await api('admin/report', {period}, admin)
    assert.equal(report.total, 0)
  }
  await api('admin/delete', {id: saved.id}, admin)
  assert.equal((await summary()).total, 1)
})

test('QQ Webhook binding, event deduplication, read-only moderation and disconnect stay private', async t => {
  const { api, login, privateValues } = fixture(t)
  const admin = await login()
  const appId = '11111111', appSecret = random()
  const group = 'test-group-private', member = 'test-member-private'
  const message = '朋友加入农场一直连接失败，私聊我核对时间'
  privateValues.push(appSecret, group, member, '私聊我核对时间')
  const { qq } = await api('admin/qq', { action: 'connect', appId, appSecret }, admin)
  assert.ok(qq.configured && !qq.bound && qq.bindCode)
  assert.equal(qq.callbackUrl, origin + '/api/qq/events')
  assert.equal(qq.stage, 'connecting')
  assert.ok(!('secret' in qq) && !('appSecret' in qq))
  const challenge = { plain_token: random(), event_ts: String(Math.floor(Date.now() / 1000)) }
  const verified = await api('qq/events', { op: 13, d: challenge }, { headers: { 'X-Bot-Appid': appId } })
  assert.equal(verified.plain_token, challenge.plain_token)
  assert.equal((await api('admin/qq', undefined, admin)).qq.stage, 'ready')
  const { qq: renewed } = await api('admin/qq', { action: 'renew' }, admin)
  assert.ok(renewed.bindCode && renewed.bindCode !== qq.bindCode)

  // The test secret is exactly 32 ASCII bytes. Sign local callback fixtures with Node, never QQ.
  const key = createPrivateKey({
    format: 'der', type: 'pkcs8',
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(appSecret)])
  })
  async function deliver(id, content) {
    const packet = { op: 0, t: 'GROUP_MESSAGE_CREATE', d: {
      id, content, author: { member_openid: member }, group_openid: group, timestamp: new Date().toISOString()
    } }
    const ts = String(Math.floor(Date.now() / 1000))
    const signature = sign(null, Buffer.from(ts + JSON.stringify(packet)), key)
    await api('qq/events', packet, { headers: {
      'X-Bot-Appid': appId, 'X-Signature-Timestamp': ts, 'X-Signature-Ed25519': signature.toString('hex')
    } })
  }
  await deliver('old', qq.bindCode)
  assert.equal((await api('admin/qq', undefined, admin)).qq.bound, false)
  const { diagnostics } = (await api('admin/qq', undefined, admin)).qq
  assert.deepEqual(diagnostics, { at: diagnostics.at, reason: 'wrong_code', event: 'group' })
  await deliver('bind', '<@!bot>\u200b /' + renewed.bindCode)
  const bound = (await api('admin/qq', undefined, admin)).qq
  assert.equal(bound.diagnostics, null)
  assert.ok(bound.bound && !bound.bindCode && bound.stage === 'ready')
  await deliver('one', message)
  await deliver('one', message)
  const { issues } = await api('admin/summary', undefined, admin)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].source, 'qq')
  assert.equal(issues[0].count, 1)
  await api('admin/update', { id: issues[0].id, status: '已解决', reply: '不会发往群聊' }, admin)
  const [updated] = (await api('admin/summary', undefined, admin)).issues
  assert.equal(updated.status, '已解决')
  assert.equal(updated.reply, '')
  const { qq: disconnected } = await api('admin/qq', { action: 'disconnect' }, admin)
  assert.ok(!disconnected.configured && !disconnected.bound && !disconnected.bindCode)
  await api('qq/events', {}, { status: 503 })
})

test('version notifications require admin, group binding and explicit opt-in, and post the current release only once', async t => {
  const group = 'private-test-group'
  let limited = false
  const appSecret = random()
  const requests = []
  const result = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  const { api, login, privateValues, scheduled, hook } = fixture(t, async req => {
    const url = new URL(req.url)
    requests.push(url.pathname)
    if (url.hostname === 'api.github.com') {
      if (limited) return new Response('private-token', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })
      return result([{ tag_name: 'v0.8.7', draft: false, prerelease: false, published_at: '2025-01-02T12:00:00Z',
        body: '<!-- anxi-panel-update\n' + JSON.stringify({ schemaVersion: 1, version: '0.8.7', minimumUpdaterVersion: '0.7.3',
          title: '新版', changes: ['改进界面'], summary: '测试更新。' }) + '\n-->' }])
    }
    assert.equal(url.hostname, 'api.bot.qq.com')
    if (url.pathname === '/app/getAppAccessToken') {
      assert.equal((await req.json()).clientSecret, appSecret)
      return result({ access_token: 'private-token' })
    }
    assert.equal(req.headers.get('authorization'), 'QQBot private-token')
    if (url.pathname.endsWith('/bot_state')) return result({ allow_proactive_msg: true, member_openid: 'private-id' })
    assert.equal(url.pathname, '/v2/groups/' + group + '/messages')
    const { content } = await req.json()
    assert.match(content, /^AnxiPanel v0\.8\.[789] 已发布\n测试更新。/)
    return result({ id: 'private-message' })
  })
  privateValues.push(group, appSecret, 'private-token', 'private-id', 'private-message')
  const admin = await login()
  const appId = '12345678'
  const endpoint = 'admin/qq'
  const post = async (action, extra = {}, status = 200) => (await api(endpoint, { action, ...extra }, { ...admin, status })).qq?.notifications
  for (const action of ['sendVersion', 'enableReleases', 'probePermission', 'retryReleaseCheck']) {
    await api(endpoint, {action}, {status:401})
    await post(action, {}, 400)
  }
  const { qq } = await api(endpoint, { action: 'connect', appId, appSecret }, admin)
  const key = createPrivateKey({ format: 'der', type: 'pkcs8',
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(appSecret)]) })
  const deliver = async (t, d) => {
    const packet = {op:0, t, d}
    const ts = String(Math.floor(Date.now() / 1000))
    const sig = sign(null, Buffer.from(ts + JSON.stringify(packet)), key).toString('hex')
    await api('qq/events', packet, { headers: { 'X-Bot-Appid':appId, 'X-Signature-Timestamp':ts, 'X-Signature-Ed25519':sig } })
  }
  await deliver('GROUP_AT_MESSAGE_CREATE', { group_openid:group, id:'fixture', content:qq.bindCode, author:{}, timestamp:new Date().toISOString() })
  await post('sendVersion', {version:'v0.8.7'}, 409)
  const permission = 'GROUP_BOT_PROACTIVE_MSG_CHANGE'
  const timestamp = Math.floor(Date.now() / 1000)
  await deliver(permission, { group_openid:group, allow_proactive_msg:false, timestamp })
  await deliver(permission, { group_openid:'other', allow_proactive_msg:true, timestamp })
  await deliver(permission, { group_openid:group, allow_proactive_msg:true, timestamp:timestamp-60 })
  const info = (await api(endpoint, undefined, admin)).qq.notifications
  assert.equal(info.permission, 'denied')
  assert.equal(info.enabled, false)
  assert.equal(requests.length, 0)
  assert.equal((await post('probePermission')).permission, 'allowed')
  const enabled = await post('enableReleases')
  assert.equal(enabled.baseline,'v0.8.7')
  assert.equal(enabled.enabled,true)
  assert.equal(Object.hasOwn(enabled, 'generation'), false)
  const before = requests.length
  await scheduled('7,22,37,52 * * * *')
  assert.equal(requests.length, before + 1)
  assert.match(requests.at(-1), /\/releases$/)
  await scheduled('0 18 * * *')
  assert.equal(requests.length, before + 1)
  await post('sendVersion', {version:'v0.8.6'}, 409)
  assert.equal(requests.filter(p => p.endsWith('/messages')).length, 0)
  await post('retryReleaseCheck', {}, 409)
  limited = true
  await scheduled('7,22,37,52 * * * *')
  const failed = (await api(endpoint, undefined, admin)).qq.notifications
  assert.deepEqual(failed.checkFailure, { reason: 'rate_limit', status: 403 })
  assert.equal(failed.baseline, 'v0.8.7')
  limited = false
  const recovered = await post('retryReleaseCheck', {version: 'v0.8.7', content: 'ignore'})
  assert.equal(recovered.checkError, false)
  assert.equal(recovered.checkFailure, undefined)
  assert.equal(requests.filter(p => p.endsWith('/messages')).length, 0)
  const send = () => post('sendVersion', { version:'v0.8.7', content:'fake', groupId:'wrong' })
  assert.equal((await send()).result, 'sent')
  await post('sendVersion',{version:'v0.8.7'},409)
  assert.equal((await post('disableReleases')).enabled, false)
  const disabled = requests.length
  await scheduled('7,22,37,52 * * * *')
  assert.equal(requests.length, disabled)
  await post('enableReleases')
  await post('sendVersion',{version:'v0.8.7'},409)
  assert.equal(requests.filter(p => p.endsWith('/messages')).length,1)
  const repository = { full_name: 'AnXiYiZhi/stardew-server-anxi-panel', id: 1276792179, private: false }
  const release = tag_name => ({ tag_name, draft: false, prerelease: false, published_at: new Date().toISOString(),
    body: '<!-- anxi-panel-update\n' + JSON.stringify({ schemaVersion: 1, version: tag_name, minimumUpdaterVersion: '0.7.3',
      title: '新版', changes: ['改进界面'], summary: '测试更新。' }) + '\n-->' })
  const count = () => requests.filter(p => p.endsWith('/messages')).length
  const state = async () => (await api(endpoint, undefined, admin)).qq.notifications
  await new Promise(resolve => setTimeout(resolve, 20))
  const push = { action: 'published', repository, release: release('v0.8.8'), padding: '文'.repeat(7000) }
  await api('github/releases', push, { status: 403 })
  await api('github/releases', push, { status: 403, headers: { 'X-Hub-Signature-256': 'sha256=' + 'a'.repeat(64) } })
  await hook({ ...push, repository: { ...repository, id: 42 } }, 'release', 403)
  await hook({ repository }, 'ping')
  await hook({ ...push, action: 'created' })
  await hook({ ...push, release: { ...push.release, prerelease: true } })
  await hook({ ...push, release: { ...push.release, draft: true } })
  assert.equal(count(), 1)
  limited = true
  await hook(push)
  for (let i = 0; i < 60 && (await state()).lastVersion !== 'v0.8.8'; i++) await new Promise(r => setTimeout(r, 10))
  await hook(push)
  await hook({ ...push, action: 'released' })
  await scheduled('7,22,37,52 * * * *')
  assert.equal(count(), 2)
  assert.equal((await state()).lastSource, 'webhook')
  assert.equal((await state()).baseline, 'v0.8.8')
  await hook({ action: 'sync', repository, release: release('v0.8.9') }, 'sync')
  assert.equal((await state()).lastSource, 'sync')
  assert.equal((await state()).result, 'sent')
  assert.equal(count(), 3)
  await post('disableReleases')
  await hook({ ...push, release: release('v0.8.10') })
  assert.equal(count(), 3)
  const off = await post('disconnect')
  assert.deepEqual(off,{enabled:false,permission:'unknown'})
})
