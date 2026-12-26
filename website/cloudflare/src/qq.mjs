import { Buffer } from 'node:buffer'

const GROUP_EVENTS = new Set(['GROUP_MESSAGE_CREATE', 'GROUP_AT_MESSAGE_CREATE'])
const MAX_BODY = 256 * 1024
const MAX_SKEW = 300

function present(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function fresh(ts) {
  return typeof ts === 'string' && /^\d{10}$/.test(ts) &&
    Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) <= MAX_SKEW
}

// QQ specifies a 32-byte seed, repeating the UTF-8 secret and truncating to fit.
// RFC 8410 PKCS#8 Ed25519 wrapping. All signature operations use Web Crypto.
async function privateKey(secret) {
  const der = Buffer.alloc(48)
  der.write('302e020100300506032b657004220420', 'hex')
  der.fill(Buffer.from(secret), 16)
  return crypto.subtle.importKey('pkcs8', der, 'Ed25519', true, ['sign'])
}

async function validSignature(key, ts, body, hex) {
  const { x } = await crypto.subtle.exportKey('jwk', key)
  const pub = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x }, 'Ed25519', false, ['verify'])
  return crypto.subtle.verify('Ed25519', pub, Buffer.from(hex, 'hex'), Buffer.concat([Buffer.from(ts), body]))
}

// Bound chunked requests as well as those with an advertised content length.
async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) return null
  if (!request.body) return Buffer.alloc(0)
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks, size)
      size += value.byteLength
      if (size > MAX_BODY) {
        reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
}

function bindingText(text) {
  // Keep the whole code mandatory, allowing only QQ's presentation characters
  // and command prefix. Do not search for codes embedded in another message.
  return text.normalize('NFKC').replace(/\p{Cf}/gu, '').trim()
    .replace(/^@AnxiPanel\s*小助手\s*/i, '').replace(/^\/\s*/, '')
    .replace(/^绑定\s*[-‐‑–—]\s*/, '绑定-').toLowerCase()
}

function deliver({ t, d }, { groupId, bindCode, onBind, onMessage, onDiagnostic, onPermission }) {
  if (t === 'GROUP_BOT_PROACTIVE_MSG_CHANGE') {
    if (groupId && d?.group_openid === groupId && typeof d.allow_proactive_msg === 'boolean' &&
        Number.isSafeInteger(d.timestamp) && d.timestamp > 0 && d.timestamp <= Date.now() / 1000 + MAX_SKEW) {
      onPermission?.(d.allow_proactive_msg, d.timestamp * 1000)
    }
    return
  }
  const group = GROUP_EVENTS.has(t)
  const type = !group ? 'other' : t === 'GROUP_AT_MESSAGE_CREATE' ? 'mention' : 'group'
  const ignored = reason => { if (!groupId) onDiagnostic?.(reason, type) }
  if (!group) return ignored('unrelated')
  if (!present(d?.group_openid)) return ignored('invalid')
  if (present(groupId) && groupId !== d.group_openid) return
  if (!d.author || typeof d.author !== 'object' || Array.isArray(d.author)) return ignored('invalid')
  if (d.author.bot) return ignored('bot')
  if (!present(d.id) || typeof d.timestamp !== 'string') return ignored('invalid')
  const at = Date.parse(d.timestamp)
  if (!Number.isFinite(at)) return ignored('invalid')
  if (!present(d.content)) return ignored('empty')
  const text = d.content.replace(/<@!?[^<>\s]{1,128}>/g, ' ').trim()
  if (!text) return ignored('empty')
  const command = text.length <= 256 ? bindingText(text) : ''

  if (!present(groupId)) {
    if (!command.startsWith('绑定-')) return ignored('mismatch')
    if (!present(bindCode)) return ignored('expired')
    if (command !== bindCode) return ignored('wrong_code')
    if (!onBind || onBind(d.group_openid) === false) return ignored('expired')
  } else {
    if (command.startsWith('绑定-')) return
    onMessage({ id: d.id, text, at })
  }
  return true
}

function reply(status, data) {
  const headers = { 'Cache-Control': 'no-store' }
  if (status === 405) headers.Allow = 'POST'
  return data ? Response.json(data, { status, headers }) : new Response(null, { status, headers })
}

/**
 * One request per delivery. The caller owns persistent binding, message-ID
 * deduplication and status. Pass status (or an idempotent onStatus) across calls.
 */
export async function handleQQ(request, options) {
  if (request.method !== 'POST') return reply(405)
  const { appId, appSecret, onStatus, status } = options
  if (!present(appId) || !present(appSecret)) return reply(503)
  const botId = request.headers.get('x-bot-appid')
  const reject = (code, reason) => {
    if (!options.groupId && (botId || request.headers.has('x-signature-ed25519') ||
        request.headers.get('user-agent')?.startsWith('QQBot'))) options.onDiagnostic?.(reason, 'unknown')
    return reply(code)
  }
  if (botId !== null && botId !== appId) return reject(401, 'app_id')
  const ts = request.headers.get('x-signature-timestamp')
  const hex = request.headers.get('x-signature-ed25519')
  const signed = ts !== null || hex !== null
  if (signed && !fresh(ts)) return reject(401, 'timestamp')
  if (signed && !/^[0-9a-f]{128}$/i.test(hex)) return reject(401, 'signature')

  let body
  try {
    body = await readBody(request)
  } catch {
    return reject(400, 'bad_payload')
  }
  if (!body) return reject(413, 'bad_payload')
  try {
    const key = await privateKey(appSecret)
    if (signed && !(await validSignature(key, ts, body, hex))) return reject(401, 'signature')
    let packet
    try {
      packet = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    } catch {
      return reject(400, 'bad_payload')
    }

    // QQ's URL verification may arrive with only X-Bot-Appid. Never allow
    // this path to sign a serialized event or to forward any group message.
    if (packet?.op === 13) {
      const { event_ts, plain_token } = packet.d ?? {}
      if (!signed && botId !== appId) return reject(401, 'app_id')
      if (!fresh(event_ts) || typeof plain_token !== 'string' ||
        !/^[A-Za-z0-9_+./=-]{1,128}$/.test(plain_token)) return reject(400, 'bad_payload')
      const bytes = await crypto.subtle.sign('Ed25519', key, Buffer.from(event_ts + plain_token))
      if (status !== 'ready') onStatus?.('ready')
      if (!options.groupId) options.onDiagnostic?.('challenge', 'other')
      return reply(200, { plain_token, signature: Buffer.from(bytes).toString('hex') })
    }

    if (!signed) return reject(401, 'unsigned')
    if (packet?.op === 0) {
      const accepted = deliver(packet, options)
      if (accepted && status !== 'ready') onStatus?.('ready')
    } else if (!options.groupId) options.onDiagnostic?.('unrelated', 'other')
    return reply(200, { op: 12, d: 0 })
  } catch {
    // A storage failure must not be ACKed. Never echo the exception or body.
    return reject(500, 'failed')
  }
}
