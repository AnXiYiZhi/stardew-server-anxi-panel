import assert from 'node:assert/strict'
import { test } from 'node:test'
import { announcement, compareVersion, releases } from '../src/releases.mjs'

const now = Date.parse('2026-12-22T18:00:00Z')
const published_at = '2026-12-22T16:30:30Z'
const summary = '面板更新后，可以直接看到游戏组件是否还需要检查。'
function entry(tag_name = 'v0.8.7', overrides = {}, fields = {}) {
  const policy = {
    version: tag_name.slice(1), schemaVersion: 1, blocked: false,
    minimumUpdaterVersion: '0.7.3', title: '更新中心', summary, changes: ['显示进度'], ...overrides,
  }
  return {
    tag_name, draft: false, prerelease: false, published_at,
    body: '正文 @所有人 https://example.invalid/\n<!-- anxi-panel-update\n' + JSON.stringify(policy) + '\n-->',
    ...fields,
  }
}
const mock = items => async () => Response.json(items)

test('固定读取公开发布列表，按数字版本升序，只返回正式通知需要的字段', async () => {
  let requested
  const result = await releases(async (url, options) => {
    requested = { url, ...options }
    return Response.json([
      entry('v0.10.0', { version: 'v0.10.0' }),
      entry('v0.8.7'),
      entry('v0.8.10', { blocked: undefined }, { published_at: '2026-12-22T17:00:00.001Z' }),
      entry('v0.8.5', { summary: '修复 .140 运行栈下的存档上传按钮。' }),
    ])
  }, now)
  assert.equal(requested.url, 'https://api.github.com/repos/AnXiYiZhi/stardew-server-anxi-panel/releases?per_page=20')
  assert.ok(new Headers(requested.headers).get('User-Agent'))
  assert.equal(new Headers(requested.headers).has('Authorization'), false)
  assert.equal(requested.redirect, 'manual')
  assert.ok(requested.signal instanceof AbortSignal)
  assert.deepEqual(result.map(r => r.version), ['v0.8.5', 'v0.8.7', 'v0.8.10', 'v0.10.0'])
  assert.deepEqual(result[1], { version: 'v0.8.7', publishedAt: Date.parse(published_at), summary })
  assert.equal(result[2].publishedAt, now - 3600000 + 1)
  assert.equal(compareVersion('v1.0.0', 'v1.0.0'), 0)
  assert.ok(compareVersion('v1.0.0', 'v0.12.0') > 0)
  assert.throws(() => compareVersion('v1.0.0-rc', 'v0.12.0'))
})

test('排除候选版、异常标记、未来时间、暂停版及重复标签', async () => {
  const items = [
    entry('v0.8.6'), entry('v0.8.6', { blocked: true }), entry('v0.8.7'),
    entry('v0.8.8', {}, { draft: true }), entry('v0.8.9', {}, { prerelease: true }),
    entry('v0.8.10', {}, { draft: undefined }), entry('v0.8.11', {}, { prerelease: 'false' }),
    entry('v0.8.12', { blocked: true }), entry('v0.8.13', { blocked: 'false' }),
    entry('v0.8.14', {}, { published_at: '2026-12-22T18:00:01Z' }),
    entry('v0.8.15', {}, { published_at: '2026-02-30T12:00:00Z' }),
    entry('v0.8.16', {}, { published_at: null }), entry('v0.8.17', {}, { published_at: 'invalid' }),
    entry('v0.8.18-rc.1'), entry('v0.8.01'), entry('0.8.19'),
    entry('v0.8.20+build'), entry('candidate-0.8.21'), entry('v0.8.9007199254740993'), null,
  ]
  assert.deepEqual((await releases(mock(items), now)).map(r => r.version), ['v0.8.7'])
})

test('只接受与标签精确匹配的结构化升级说明', async () => {
  const items = [
    entry('v0.8.7'), entry('v0.8.8', { schemaVersion: 2 }), entry('v0.8.9', { version: '0.8.7' }),
    entry('v0.8.10', { title: '' }), entry('v0.8.11', { changes: [] }),
    entry('v0.8.12', { minimumUpdaterVersion: '0.7.2' }), entry('v0.8.13', { summary: ' ' }),
    entry('v0.8.14', {}, { body: '<!-- anxi-panel-update\nmalformed\n-->' }),
    entry('v0.8.15', {}, { body: entry('v0.8.15').body.repeat(2) }),
    entry('v0.8.16', {}, { body: '仅正文' }), entry('v0.8.17', {}, { body: null }),
    entry('v0.8.18', {}, { body: entry('v0.8.18').body.slice(0, -3) }),
  ]
  assert.deepEqual((await releases(mock(items), now)).map(r => r.version), ['v0.8.7'])
})

test('只用固定仓库链接，可完全关闭链接，拒绝非法版本或缺失摘要', async () => {
  const item = { version: 'v0.8.7', summary, html_url: 'https://example.invalid' }
  const plain = 'AnxiPanel v0.8.7 已发布\n' + summary
  assert.equal(announcement(item, false), plain)
  assert.equal(announcement(item), plain + '\nhttps://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.7')
  assert.throws(() => announcement({ ...item, version: 'v0.8.7/../../other' }))
  for (const unsafe of ['   ', null, 42, {}]) {
    assert.throws(() => announcement({ ...item, summary: unsafe }, false))
    await assert.rejects(releases(mock([entry('v0.8.7', { summary: unsafe })]), now))
  }
})

test('摘要有网址、提及、控制符、模板或超长时，保留正式版并使用本地文案', async () => {
  const fallback = '更新内容请查看官方发布说明。升级前请先备份存档。'
  const expected = 'AnxiPanel v0.8.7 已发布\n' + fallback
  for (const unsafe of ['@所有人', '＠成员', 'https://example.org', 'example.org', '例子．com', 'example。com',
    '192.0.2.1', '一\n二', 'A\u202EB', 'X\u200DY', '{{data}}', '$' + '{token}', '<qqbot-at-everyone />',
    '**标题**', '[消息]', '更新'.repeat(100)]) {
    const [release] = await releases(mock([entry('v0.8.7', { summary: unsafe })]), now)
    assert.equal(release.summary, fallback)
    assert.equal(announcement(release), expected + '\nhttps://github.com/AnXiYiZhi/stardew-server-anxi-panel/releases/tag/v0.8.7')
    assert.equal(announcement({ version: 'v0.8.7', summary: unsafe }, false), expected)
  }
})

test('无有效版本、HTTP 拒绝、解析和网络异常仅报告通用错误', async () => {
  for (const request of [
    mock([]), mock({ message: 'hidden' }), mock([entry('v0.8.8', { blocked: true })]),
    async () => Response.json([entry()], { status: 403 }),
    async () => new Response('hidden'), async () => { throw new Error('hidden') },
  ]) await assert.rejects(releases(request, now), { message: '暂时无法获取有效的正式版本。' })
})
