// Use content negotiation, never crawler identity. A normal navigation stays HTML.
function preferredText(accept) {
  const types = new Map()
  for (const item of (accept || '').toLowerCase().split(',')) {
    const [type, ...params] = item.split(';').map(p => p.trim())
    const q = params.find(p => p.startsWith('q='))
    const weight = q === undefined ? 1 : Number(q.slice(2))
    if (weight >= 0 && weight <= 1) types.set(type, weight)
  }
  const markdown = types.get('text/markdown') || 0
  const plain = types.get('text/plain') || 0
  const html = Math.max(types.get('text/html') || 0, types.get('application/xhtml+xml') || 0)
  if (Math.max(markdown, plain) <= html) return null
  return markdown >= plain ? 'text/markdown' : 'text/plain'
}

export async function serveHome(req, assets) {
  const type = preferredText(req.headers.get('Accept'))
  const target = type === 'text/markdown' ? '/index.md' : '/llms.txt'
  const result = await assets.fetch(type ? new Request(new URL(target, req.url), req) : req)
  const headers = new Headers(result.headers)
  if (!/(^|,)\s*accept\s*(,|$)/i.test(headers.get('Vary') || '')) headers.append('Vary', 'Accept')
  headers.set('Link', '</llms.txt>; rel="describedby"; type="text/plain", </index.md>; rel="alternate"; type="text/markdown"')
  if (type && (result.ok || result.status === 304)) {
    headers.set('Content-Location', target)
    headers.set('Content-Type', type + '; charset=utf-8')
    // Never let a shared HTML cache store the alternate representation of "/".
    headers.set('Cache-Control', 'private, no-store')
  }
  return new Response(result.body, { status: result.status, statusText: result.statusText, headers })
}
