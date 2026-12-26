import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPrivateKey, sign } from 'node:crypto'
import { handleQQ } from '../src/qq.mjs'

const URL = 'https://example.invalid/qq'
const APP = '11111111'
const SECRET = 'offline-test-secret'
const TS = String(Math.floor(Date.now() / 1000))
const CODE = '绑定-39581bdf'
const event = (d = {}, t = 'GROUP_MESSAGE_CREATE') => ({
  op: 0, t,
  d: {
    id: 'test-message', group_openid: 'group-A', timestamp: '2026-07-21T08:00:00+08:00',
    author: { member_openid: 'member', bot: false },
    content: '<@member>  启动失败   <@all>',
    attachments: [{ url: 'https://example.invalid/private' }],
    ...d,
  },
})
const challenge = (token = 'testTOKEN', ts = TS) => ({
  op: 13, d: { plain_token: token, event_ts: ts },
})

function post(body, headers = {}) {
  return new Request(URL, { method: 'POST', body, headers: { 'X-Bot-Appid': APP, ...headers } })
}

// Independent Node.js OpenSSL signer. Never connects to a QQ account.
function signed(packet, options = {}) {
  const body = typeof packet === 'string' ? packet : JSON.stringify(packet)
  const ts = options.ts ?? TS
  const seed = Buffer.from(SECRET.repeat(2).slice(0, 32))
  const key = createPrivateKey({
    format: 'der', type: 'pkcs8',
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
  })
  const signature = sign(null, Buffer.from(ts + body), key).toString('hex')
  return post(options.body ?? body, {
    'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': ts, ...options.headers,
  })
}

function fixture(overrides = {}) {
  const messages = []
  const bindings = []
  const states = []
  const options = {
    appId: APP, appSecret: SECRET, groupId: 'group-A',
    onBind(id) { bindings.push(id); options.groupId = id },
    onMessage: message => messages.push(message),
    onStatus(stage) { states.push(stage); options.status = stage },
    ...overrides,
  }
  const receive = request => handleQQ(request, options)
  return { receive, messages, bindings, states }
}

test('QQ callback verification matches Tencent’s published op 13 example', async t => {
  // Public fixture in QQ documentation, event-emit/webhook.html.
  t.mock.method(Date, 'now', () => 1725442341000)
  const { receive, states } = fixture({ appSecret: 'DG5g3B4j9X2KOErG' })
  const token = 'Arq0D5A61EgUu4OxUvOp'
  const r = await receive(post(JSON.stringify(challenge(token, '1725442341'))))
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), {
    plain_token: token,
    signature: '87befc99c42c651b3aac0278e71ada338433ae26fcb24307bdc5ad38c1adc2d01bcfcadc0842edac85e85205028a1132afe09280305f13aa6909ffc2d652c706',
  })
  assert.deepEqual(states, ['ready'])
})

test('QQ signs the timestamp plus the unmodified HTTP body, including whitespace', async t => {
  t.mock.method(Date, 'now', () => 1725442341000)
  const { receive } = fixture({ appSecret: 'naOC0ocQE3shWLAfffVLB1rhYPG7' })
  const body = '{ "op": 0,"d": {}, "t": "GATEWAY_EVENT_NAME"}'
  // sign.html's printed signature does not verify over its displayed body,
  // including against the public key on that page. Use OpenSSL's independently
  // generated signature for those exact bytes, never a reserialized payload.
  const headers = {
    'X-Signature-Ed25519': '2eb9983ebb8bb209e78fd095942f58e442656656e7975d01e64f9023a84b7c964290fdd40e5500c33867ccfe9563b7e0b6bac0e1d42c13e787b304fd51f71102',
    'X-Signature-Timestamp': '1725442341',
  }
  const r = await receive(post(body, headers))
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { op: 12, d: 0 })
  assert.equal((await receive(post(body + ' ', headers))).status, 401)
})

test('QQ accepts a signed challenge but never signs event JSON or a stale token', async () => {
  const { receive, states, messages } = fixture()
  const body = JSON.stringify(challenge())
  assert.equal((await receive(new Request(URL, { method: 'POST', body }))).status, 401)
  assert.equal((await receive(post(body, { 'X-Bot-Appid': 'another' }))).status, 401)
  assert.equal((await receive(signed(challenge(), { body: body + ' ' }))).status, 401)
  for (const invalid of [challenge(JSON.stringify(event())), challenge(''), challenge('abc', '1000000000')]) {
    assert.equal((await receive(post(JSON.stringify(invalid)))).status, 400)
  }
  assert.deepEqual(states, [])
  const r = await receive(signed(challenge()))
  assert.equal(r.status, 200)
  assert.match((await r.json()).signature, /^[a-f0-9]{128}$/)
  assert.deepEqual(states, ['ready'])
  assert.deepEqual(messages, [])
})

test('QQ rejects missing, invalid, stale, mismatched and modified event signatures', async () => {
  const { receive, messages, bindings, states } = fixture()
  const body = JSON.stringify(event())
  const cases = [
    post(body), post(body, { 'X-Signature-Timestamp': TS }),
    signed(event(), { headers: { 'X-Bot-Appid': 'other' } }),
    signed(event(), { body: body + '\n' }),
    signed(event(), { ts: String(Number(TS) - 3600) }),
    signed(event(), { ts: String(Number(TS) + 3600) }),
    signed(event(), { ts: TS + '000' }),
    ...['f', '00'.repeat(64), 'x'.repeat(128)].map(hex =>
      signed(event(), { headers: { 'X-Signature-Ed25519': hex } })),
  ]
  for (const req of cases) assert.equal((await receive(req)).status, 401)
  assert.deepEqual([messages, bindings, states], [[], [], []])
})

test('QQ accepts both group events and passes only the envelope needed for local analysis', async () => {
  const { receive, messages, states } = fixture()
  for (const packet of [event(), event({ id: 'msg-2', content: 'Steam 登录超时' }, 'GROUP_AT_MESSAGE_CREATE')]) {
    const r = await receive(signed(packet))
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { op: 12, d: 0 })
  }
  assert.deepEqual(messages, [
    { id: 'test-message', text: '启动失败', at: Date.UTC(2026, 6, 21) },
    { id: 'msg-2', text: 'Steam 登录超时', at: Date.UTC(2026, 6, 21) },
  ])
  assert.deepEqual(states, ['ready'])
})

test('QQ ignores private, guild, bot, other groups, attachment-only and incomplete messages', async () => {
  const { receive, messages, states } = fixture()
  const ignored = [
    event({}, 'C2C_MESSAGE_CREATE'), event({}, 'AT_MESSAGE_CREATE'), event({}, 'DIRECT_MESSAGE_CREATE'),
    event({ group_openid: 'group-a' }), event({ group_openid: '' }), event({ author: { bot: true } }),
    event({ content: '<@user>' }), event({ id: '' }), event({ content: null }), event({ timestamp: 'invalid' }),
    event({ author: 'invalid' }), event({ author: [] }), { ...event(), op: 1 },
  ]
  for (const packet of ignored) assert.equal((await receive(signed(packet))).status, 200)
  assert.deepEqual(messages, [])
  assert.deepEqual(states, [])
})

test('QQ binding requires an exact verified code and never passes it to the analyzer', async () => {
  const { receive, messages, bindings, states } = fixture({ groupId: '', bindCode: CODE })
  const bind = event({ group_openid: 'group-B', content: '<@bot> ' + CODE })
  await receive(post(JSON.stringify(bind)))
  await receive(signed(event()))
  await receive(signed(event({ content: CODE }, 'C2C_MESSAGE_CREATE')))
  await receive(signed(event({ content: CODE, author: { bot: true } })))
  await receive(signed(event({ content: 'ignore ' + CODE })))
  assert.deepEqual(bindings, [])
  assert.deepEqual(states, [])
  await receive(signed(bind))
  await receive(signed(bind))
  await receive(signed(event({ content: CODE })))
  await receive(signed(event()))
  assert.deepEqual(bindings, ['group-B'])
  assert.deepEqual(states, ['ready'])
  assert.deepEqual(messages, [])
  await receive(signed(event({ group_openid: 'group-B' }, 'GROUP_AT_MESSAGE_CREATE')))
  assert.equal(messages.length, 1)
})

test('binding accepts QQ command prefixes and invisible characters but requires the exact complete secret', async () => {
  for (const content of ['\u200b/' + CODE, '<@!bot>\u200b　' + CODE, '@AnxiPanel 小助手 ' + CODE,
    CODE.replace('-', '－\u200d'), CODE.toUpperCase()]) {
    const { receive, bindings } = fixture({ groupId: '', bindCode: CODE })
    await receive(signed(event({ content }, 'GROUP_AT_MESSAGE_CREATE')))
    assert.deepEqual(bindings, ['group-A'])
  }
  const results = []
  const { receive, bindings } = fixture({ groupId: '', bindCode: CODE, onDiagnostic: (...args) => results.push(args) })
  await receive(signed(event({ content: CODE + ' extra' }, 'GROUP_AT_MESSAGE_CREATE')))
  await receive(signed(event({ content: 'private' })))
  await receive(signed(event({ content: CODE }, 'AT_MESSAGE_CREATE')))
  await receive(signed(event({ content: CODE }), { body: 'modified' }))
  assert.deepEqual(bindings, [])
  assert.deepEqual(results, [['wrong_code','mention'], ['mismatch','group'], ['unrelated','other'], ['signature','unknown']])
})

test('QQ returns non-success for unavailable receivers, oversized streams and storage errors', async () => {
  assert.equal((await fixture({ appSecret: '' }).receive(signed(event()))).status, 503)
  const { receive } = fixture({ onMessage() { throw new Error('private database details') } })
  assert.equal((await receive(new Request(URL))).status, 405)
  assert.equal((await receive(signed('not JSON'))).status, 400)
  assert.equal((await receive(post('', { 'content-length': '9999999' }))).status, 413)
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(256 * 1024))
      controller.enqueue(new Uint8Array(1))
      controller.close()
    },
  })
  assert.equal((await receive(new Request(URL, { method: 'POST', body, duplex: 'half' }))).status, 413)
  const error = await receive(signed(event()))
  assert.equal(error.status, 500)
  assert.equal(await error.text(), '')
})
