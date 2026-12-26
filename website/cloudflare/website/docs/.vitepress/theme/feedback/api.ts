import { withBase } from 'vitepress'

export async function api(path: string, body?: unknown): Promise<any> {
  const request: RequestInit = { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(20000) }
  if (body !== undefined) {
    request.method = 'POST'
    request.headers = { 'Content-Type': 'application/json' }
    request.body = JSON.stringify(body)
  }
  let result, response
  try {
    response = await fetch(withBase('/api/' + path), request)
    result = await response.json()
  } catch {
    throw new Error('暂时无法连接反馈中心，请检查网络后重试。')
  }
  if (!response.ok) throw Object.assign(new Error(result.error || '请求失败，请稍后重试。'), { status: response.status })
  return result
}
