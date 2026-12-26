import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { compareVersion, parseRelease, repository as repo } from '../src/releases.mjs'

const repoId = 1276792179
const origin = process.env.FEEDBACK_ORIGIN || ''
const endpoint = origin + '/api/github/releases'

function github(path, args = [], data) {
  return JSON.parse(execFileSync('gh', ['api', '--hostname', 'github.com', 'repos/' + repo + path, ...args], {
    input: data && JSON.stringify(data), encoding: 'utf8', stdio: 'pipe', windowsHide: true,
    timeout: 30000, maxBuffer: 8 * 1024 * 1024
  }))
}

function webhookKey() {
  const file = process.env.FEEDBACK_SECRET_FILE || ''
  if (!isAbsolute(file)) throw new Error('Specify an absolute secret file path.')
  const { GUARD } = JSON.parse(readFileSync(file, 'utf8'))
  if (!/^[0-9a-f]{64}$/.test(GUARD)) throw new Error()
  return createHmac('sha256', GUARD).update('anxipanel/github-release-webhook/v1/' + repoId).digest('hex')
}

function register() {
  const hooks = github('/hooks?per_page=100', ['--paginate', '--slurp']).flat()
  const existing = hooks.filter(hook => hook.config?.url === endpoint)
  if (existing.length) {
    console.log('此地址已有 Webhook，未修改。')
    return
  }
  // Keep the derived key out of command-line arguments and logs.
  const hook = github('/hooks', ['--method', 'POST', '--input', '-'], {
    name: 'web', active: true, events: ['release'],
    config: { url: endpoint, content_type: 'json', insecure_ssl: '0', secret: webhookKey() }
  })
  if (!hook.active || hook.config?.url !== endpoint || hook.events?.join() !== 'release') throw new Error()
  console.log('已注册 GitHub Release Webhook。')
}

async function sync(version) {
  const items = github('/releases?per_page=100', ['--paginate', '--slurp']).flat()
  const valid = items.filter(item => parseRelease(item)).sort((a, b) => compareVersion(a.tag_name, b.tag_name))
  if (valid.at(-1)?.tag_name !== version || items.filter(item => item.tag_name === version).length !== 1) {
    console.error('指定标签与当前最高有效正式版不一致，已取消同步。')
    process.exitCode = 1
    return
  }
  const { id, tag_name, draft, prerelease, published_at, body, html_url } = valid.at(-1)
  const payload = JSON.stringify({
    action: 'sync', repository: { id: repoId, full_name: repo, private: false },
    release: { id, tag_name, draft, prerelease, published_at, body, html_url }
  })
  const signature = createHmac('sha256', webhookKey()).update(payload).digest('hex')
  const result = await fetch(endpoint, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(45000), body: payload,
    headers: { 'Content-Type': 'application/json', 'X-Anxi-Event': 'sync', 'X-Hub-Signature-256': 'sha256=' + signature }
  })
  console.log('同步请求 HTTP ' + result.status)
  if (!result.ok) process.exitCode = 1
}

const [action, version] = process.argv.slice(2)
if (!(action === '--register' && process.argv.length === 3) &&
    !(action === '--sync' && process.argv.length === 4 && /^v\d+\.\d+\.\d+$/.test(version))) {
  console.error('node scripts/github-releases.mjs --register | --sync v0.8.8')
  process.exitCode = 2
} else {
  try {
    const target = new URL(origin)
    if (target.protocol !== 'https:' || target.origin !== origin) throw new Error('Specify an HTTPS origin.')
    const info = github('')
    if (info.id !== repoId || info.full_name !== repo || info.private !== false) throw new Error()
    if (action === '--register') register()
    else await sync(version)
  } catch {
    console.error('操作未确认。请检查 GitHub 仓库和反馈中心状态后再决定是否重试。')
    process.exitCode = 1
  }
}
