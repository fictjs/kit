import type { IncomingMessage, ServerResponse } from 'node:http'

/** Use the direct request authority unless the deployment pins its public origin. */
export function resolveRequestUrl(
  req: IncomingMessage,
  target = req.url ?? '/',
  origin?: string,
): URL | undefined {
  const protocol = 'encrypted' in req.socket && req.socket.encrypted ? 'https' : 'http'
  const authority = origin || (req.headers.host && `${protocol}://${req.headers.host}`)
  if (!authority || !target.startsWith('/')) return undefined
  try {
    const base = new URL(authority)
    if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password)
      return undefined
    if (base.pathname !== '/' || base.search || base.hash) return undefined
    const url = new URL(target, base)
    if (url.origin !== base.origin || url.username || url.password) return undefined
    return url
  } catch {
    return undefined
  }
}

export async function toWebRequest(req: IncomingMessage, url: URL): Promise<Request> {
  const method = (req.method ?? 'GET').toUpperCase()
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item)
    } else {
      headers.set(key, value)
    }
  }

  if (method === 'GET' || method === 'HEAD') return new Request(url, { method, headers })

  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return new Request(url, { method, headers, body: Buffer.concat(chunks) })
}

export async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    if (key !== 'set-cookie') res.setHeader(key, value)
  })
  const cookies = response.headers.getSetCookie()
  if (cookies.length) res.setHeader('set-cookie', cookies)

  if (!response.body || res.req.method === 'HEAD') {
    await response.body?.cancel()
    res.end()
    return
  }
  res.end(Buffer.from(await response.arrayBuffer()))
}
