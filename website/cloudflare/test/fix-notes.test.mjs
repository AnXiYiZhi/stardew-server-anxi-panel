import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'

const docs = new URL('../website/docs/', import.meta.url)
const read = path => readFile(new URL(path, docs), 'utf8')

test('修复提示链接与更新日志中的正式版本及标题一致', async () => {
  const releases = new Map()
  for (const [, version, suffix] of (await read('changelog.md')).matchAll(/^## (v\d+\.\d+\.\d+)(?:（([^）]+)）)?\s*$/gm)) {
    releases.set(version, version.replaceAll('.', '-') + (suffix ? '-' + suffix : ''))
  }
  const pages = ['faq/index.md', 'faq/known-issues.md', 'handbook/install.md']
  for (const part of await readdir(new URL('blog/', docs), { recursive: true })) {
    if (part.endsWith('.md')) pages.push('blog/' + part.replaceAll('\\', '/'))
  }
  let checked = 0
  for (const path of pages) {
    for (const line of (await read(path)).split(/\r?\n/)) {
      if (!line.startsWith('::: tip ') || !line.includes('已解决')) continue
      const note = /^::: tip \[(v\d+\.\d+\.\d+) 已解决\]\(\/changelog#([^)]+)\)(?: · .+)?$/.exec(line)
      assert.ok(note, path + ' 修复标题格式不正确，' + line)
      assert.equal(note[2], releases.get(note[1]), path + ' 请核对 ' + note[1] + ' 的更新日志锚点')
      checked++
    }
  }
  assert.ok(checked > 0)
})
