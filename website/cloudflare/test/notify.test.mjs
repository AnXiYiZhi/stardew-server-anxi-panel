import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkReleases, initialNotices, probePermission, publicNotifications, queueRelease } from '../src/notify.mjs'

function sample(tag_name, at = Date.now() - 1000) {
  const metadata = { schemaVersion: 1, version: tag_name.slice(1), minimumUpdaterVersion: '0.7.3',
    title: '新版', summary: '世界切换更方便。', changes: ['切换'] }
  return { draft: false, prerelease: false, tag_name, published_at: new Date(at).toISOString(),
    body: '<!-- anxi-panel-update\n' + JSON.stringify(metadata) + '\n-->' }
}

function fixture() {
  const state = {
    q: { groupId: 'bound-group', appId: '12345', secret: 'ciphertext',
      notices: { generation: 'private-generation', baseline: 'v0.8.7', startedAt: Date.now() - 10000 } },
    feed: [sample('v0.8.8'), sample('v0.8.7')],
    sent: [], requests: [], send: () => Response.json({ id: 'message-id' }),
    token: () => Response.json({ access_token: 'private-token' }),
    probe: () => Response.json({ allow_proactive_msg: true, member_openid: 'private-id' })
  }
  const deps = { read: () => structuredClone(state.q), write: val => { state.q = JSON.parse(JSON.stringify(val)) },
    decrypt: async secret => { assert.equal(secret, 'ciphertext'); return 'fixture-secret' } }
  const request = async (url, opts) => {
    state.requests.push(url)
    assert.equal(opts.redirect, 'manual')
    if (url.startsWith('https://api.github.com/')) return Response.json(state.feed)
    if (url === 'https://api.bot.qq.com/app/getAppAccessToken') {
      assert.deepEqual(JSON.parse(opts.body), { appId: '12345', clientSecret: 'fixture-secret' })
      return state.token()
    }
    assert.equal(opts.headers.Authorization, 'QQBot private-token')
    if (url === 'https://api.bot.qq.com/v2/groups/bound-group/bot_state') {
      assert.equal(opts.body, undefined)
      return state.probe()
    }
    assert.equal(url, 'https://api.bot.qq.com/v2/groups/bound-group/messages')
    const body = JSON.parse(opts.body)
    assert.deepEqual(Object.keys(body).sort(), ['content', 'msg_type'])
    assert.equal(body.msg_type, 0)
    assert.equal(state.q.notices.result, 'sending')
    state.sent.push(body.content)
    return state.send()
  }
  state.start = () => initialNotices('private-generation', request)
  state.check = version => checkReleases(deps, request, version)
  state.verify = () => probePermission(state.q, deps.decrypt, request)
  state.public = () => publicNotifications(state.q)
  return state
}

test('a verified release survives token failure and races without exposing its payload or repeating delivery', async () => {
  const s = fixture()
  const item = { version: 'v0.8.8', summary: '发布。', publishedAt: Date.now() - 100 }
  assert.equal(queueRelease(s.q, { ...item, publishedAt: s.q.notices.startedAt }, 'webhook'), undefined)
  assert.equal(queueRelease(s.q, { ...item, version: 'v0.8.7' }, 'webhook'), undefined)
  s.q = queueRelease(s.q, item, 'webhook')
  assert.equal(queueRelease(s.q, item, 'webhook'), undefined)
  assert.equal(Object.hasOwn(s.public(), 'pending'), false)
  const token = s.token
  s.token = () => Response.json({code: 100016})
  await s.check()
  assert.equal(s.public().result, 'auth')
  assert.equal(s.q.notices.pending.length, 1)
  s.token = token
  await Promise.all([s.check(), s.check()])
  assert.equal(s.q.notices.pending, undefined)
  assert.equal(s.sent.length, 1)
  assert.equal(s.public().lastSource, 'webhook')
  assert.equal(s.requests.some(p => p.startsWith('https://api.github.com/')), false)
  assert.equal(queueRelease(s.q, item, 'sync'), undefined)
  await s.check()
  assert.equal(s.sent.length, 1)
})

test('disabled, unbound and initial setup never contact QQ or announce history', async () => {
  const s = fixture()
  const original = s.q
  s.q = {}
  await s.check()
  s.q = { ...original, notices: {} }
  await s.check()
  assert.equal(s.requests.length, 0)
  s.q.notices = await s.start()
  assert.equal(s.q.notices.baseline, 'v0.8.8')
  s.feed.unshift(sample('v0.8.9'))
  await s.check()
  assert.ok(s.requests.every(url => url.startsWith('https://api.github.com/')))
  assert.equal(s.sent.length, 0)
})

test('read-only permission query distinguishes denied and allowlist-restricted without returning group or token', async () => {
  const s = fixture()
  assert.deepEqual(await s.verify(), { permission: 'allowed' })
  s.probe = () => Response.json({ allow_proactive_msg: false })
  assert.deepEqual(await s.verify(), { permission: 'denied' })
  s.probe = () => Response.json({ err_code: 11253, message:'private' }, { status: 403 })
  assert.deepEqual(await s.verify(), { permission: 'restricted', permissionCode: 11253 })
  assert.equal(s.sent.length, 0)
})

test('parallel and repeated checks never send duplicate notices, multiple releases remain ordered', async () => {
  const s = fixture()
  s.feed.unshift(sample('v0.8.10'))
  await Promise.all([s.check(), s.check()])
  assert.equal(s.sent.length, 1)
  assert.match(s.sent[0], /^AnxiPanel v0\.8\.8 更新说明/)
  await s.check()
  await s.check()
  assert.equal(s.sent.length, 2)
  assert.match(s.sent[1], /v0\.8\.10 已发布/)
  assert.equal(s.public().result, 'sent')
  assert.doesNotMatch(JSON.stringify(s.public()), /private|group|bound-|secret|message-id|ciphertext/)
})

test('disconnect, opt-out, replaced subscription and permission changes during auth stop sends', async () => {
  for (const change of [
    s => { s.q = {} }, s => { delete s.q.notices.generation },
    s => { s.q.notices.generation = 'another' }, s => { s.q.permission = false }
  ]) {
    const s = fixture()
    s.token = () => { change(s); return Response.json({ access_token: 'private-token' }) }
    await s.check()
    assert.equal(s.sent.length, 0)
  }
})

test('only an explicit URL refusal permits retry without URL, quotas and timeouts never retry', async () => {
  for (const code of [40054010, 40034105, 40034100, 0]) {
    const s = fixture()
    s.send = () => {
      if (!code) throw Error('timeout')
      if (s.sent.length === 2) return Response.json({ id: 'accepted' })
      return Response.json({ code }, { status: 400 })
    }
    await s.check()
    await s.check()
    if (code === 40054010) {
      assert.equal(s.sent.length, 2)
      assert.doesNotMatch(s.sent[1], /https?:/)
      assert.equal(s.public().result, 'sent')
    } else {
      assert.equal(s.sent.length, 1)
      assert.equal(s.public().result, code ? 'rejected' : 'uncertain')
      if (code === 40034105) assert.equal(s.public().permission, 'denied')
    }
  }
})

test('upstream failure and token failure can recover before sending', async () => {
  const s = fixture()
  s.feed = []
  await s.check()
  assert.equal(s.public().checkError, true)
  assert.equal(s.public().checkFailure.reason, 'no_releases')
  assert.equal(s.q.notices.baseline, 'v0.8.7')
  s.feed = [sample('v0.8.8')]
  const token = s.token
  s.token = () => Response.json({ code: 100016 })
  await s.check()
  assert.equal(s.public().result, 'auth')
  assert.equal(s.public().checkFailure, undefined)
  assert.equal(s.sent.length, 0)
  s.token = token
  await s.check()
  assert.equal(s.public().result, 'sent')
  assert.equal(s.sent.length, 1)
})

test('explicit prior-version notice preserves the cursor and never announces the newer baseline', async () => {
  const s = fixture()
  s.feed = [sample('v0.8.7'), sample('v0.8.6'), sample('v0.8.5')]
  s.q.notices = await s.start()
  assert.deepEqual(s.public().available, ['v0.8.7','v0.8.6'])
  await s.check('v0.8.5')
  assert.equal(s.sent.length, 0)
  await s.check('v0.8.6')
  await s.check('v0.8.6')
  await s.check()
  assert.equal(s.sent.length, 1)
  assert.match(s.sent[0], /^AnxiPanel v0\.8\.6 更新说明\n/)
  assert.equal(s.public().baseline, 'v0.8.7')
  assert.deepEqual(s.public().available, ['v0.8.7'])
  s.q.notices.startedAt = Date.now() - 5000
  s.feed.unshift(sample('v0.8.8'))
  await s.check()
  assert.equal(s.sent.length, 2)
  assert.match(s.sent[1], /^AnxiPanel v0\.8\.8 已发布\n/)
  assert.ok(!s.sent.join('').includes('v0.8.7'))
})
