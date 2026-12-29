import { expect, it } from 'vitest'

import { readRoutePayload, serializeRoutePayload } from '../src/route-payload'

it('round-trips loaded text without closing the data script', () => {
  const payload = { id: 'index', data: { text: '</script><b>user text</b>', count: 0 } }
  const script = serializeRoutePayload(payload)
  expect(script.match(/<\/script>/g)).toHaveLength(1)
  const textContent = script.slice(script.indexOf('>') + 1, -'</script>'.length)
  const doc = { getElementById: () => ({ textContent }) } as unknown as Document
  expect(readRoutePayload(doc)).toEqual(payload)
})
