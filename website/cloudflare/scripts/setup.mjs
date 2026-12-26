import { createHmac, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Production output must be outside the source tree, in a private directory.
// Use exclusive writes so an existing deployment can never be silently re-keyed.
const local = process.argv[2] === '--local'
const dir = process.argv[3]
if (!local && (process.argv[2] !== '--init' || !dir)) throw Error('Usage: node scripts/setup.mjs --local | --init <private directory>')
const GUARD = randomBytes(32).toString('hex')
const password = randomBytes(24).toString('base64url')
const ADMIN_HASH = createHmac('sha256', GUARD).update(password).digest('hex')
const save = (name, value) => writeFileSync(name, value, { flag: 'wx', mode: 0o600 })
if (local) {
  save('.dev.vars', 'GUARD=' + GUARD + '\nADMIN_HASH=' + ADMIN_HASH + '\n')
  save('.dev.vars.password', password)
} else {
  save(resolve(dir, 'secrets.json'), JSON.stringify({ GUARD, ADMIN_HASH }))
  save(resolve(dir, '管理员登录.txt'), password)
}
