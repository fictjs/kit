export interface RoutePayload {
  id: string
  data?: unknown
}

export const payloadId = '__FICT_KIT_DATA__'

export function serializeRoutePayload(payload: RoutePayload): string {
  // A loader may return arbitrary text, including a closing script tag.
  const json = JSON.stringify(payload).replace(/</g, '\\u003c')
  return `<script type="application/json" id="${payloadId}">${json}</script>`
}

export function readRoutePayload(doc: Document): RoutePayload | undefined {
  const script = doc.getElementById(payloadId)
  if (!script?.textContent) return undefined
  const payload = JSON.parse(script.textContent) as RoutePayload
  if (typeof payload?.id !== 'string') throw new Error('[fict-kit] Invalid route data.')
  return payload
}
