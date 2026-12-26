import assert from 'node:assert/strict'
import { test } from 'node:test'
import { serveHome } from '../src/knowledge.mjs'

const assets = {
  async fetch(request) {
    const url = new URL(request.url)
    assert.equal(url.origin, 'https://example.test')
    const html = url.pathname === '/'
    const body = html ? 'website' : 'answers'
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: {
        'Content-Type': html ? 'text/html' : 'application/octet-stream',
        'Vary': 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
        'X-Test-Path': url.pathname + url.search,
      }
    })
  }
}

for (const [accept, target] of [
  ['*/*', null],
  ['text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', null],
  ['text/html, text/markdown;q=0.7', null],
  ['text/markdown, text/html', null],
  ['text/plain;q=0, text/markdown;q=0', null],
  ['text/markdown;q=invalid', null],
  ['text/markdown', '/index.md'],
  ['text/markdown; charset=utf-8, text/html;q=0.1', '/index.md'],
  ['TEXT/PLAIN', '/llms.txt'],
  ['text/markdown;q=0.6,text/plain;q=0.8', '/llms.txt']
]) {
  test('homepage format for ' + accept, async () => {
    const response = await serveHome(new Request('https://example.test/?campaign=example', {
      headers: { Accept: accept, 'User-Agent': 'Browser' }
    }), assets)
    assert.equal(response.headers.get('X-Test-Path'), target || '/?campaign=example')
    assert.equal(response.headers.get('Content-Location'), target)
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.match(response.headers.get('Vary'), /^Accept-Encoding, Accept$/)
    assert.match(response.headers.get('Link'), /<\/llms\.txt>; rel="describedby"/)
    assert.match(response.headers.get('Link'), /<\/index\.md>; rel="alternate"/)
    if (target) {
      assert.match(response.headers.get('Cache-Control'), /no-store/)
      assert.equal(response.headers.get('Content-Type'), (target.endsWith('.md') ? 'text/markdown' : 'text/plain') + '; charset=utf-8')
    }
    assert.equal(await response.text(), target ? 'answers' : 'website')
  })
}

test('HEAD, default HTML and Markdown requests stay independent', async () => {
  const root = 'https://example.test/'
  const first = await serveHome(new Request(root, { method: 'HEAD', headers: { Accept: 'text/markdown' } }), assets)
  assert.equal(first.body, null)
  assert.equal(first.headers.get('Content-Location'), '/index.md')
  const html = await serveHome(new Request(root, { headers: { 'User-Agent': 'documentation-bot' } }), assets)
  assert.equal(html.headers.get('Content-Type'), 'text/html')
  assert.equal(await html.text(), 'website')
})
