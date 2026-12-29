import { describe, expect, it } from 'vitest'

import { transformClientRoute } from '../src/core/picks/tree-shake'

async function transform(code: string) {
  return (await transformClientRoute(code, 'page.tsx'))?.code
}

describe('client route exports', () => {
  it('drops server imports, aliases and transitive helpers but retains shared JSX helpers', async () => {
    const code = await transform(`
      import './style.css'
      import { readFileSync } from 'node:fs'
      import { Button, internal } from './parts'
      export const route = { ssr: false }, action = () => internal()
      export function label() { return "title" }
      const read = () => readFileSync('./private')
      function run() { return { name: label(), value: read() } }
      export { run as load }
      export { POST } from './server-only'
      export default function Page() {
        const data = useRouteData<ReturnType<typeof run>>()
        return <Button>{label()} {data()?.name}</Button>
      }
    `)
    expect(code).not.toMatch(/node:fs|private|internal|action|server-only|function run/)
    expect(code).toContain('style.css')
    expect(code).toContain('Button')
    expect(code).toContain('function label')
    expect(code).toContain('export default function Page')
    expect(code).toContain('export { route }')
  })

  it('rejects client-only routes added after Preview compilation starts', async () => {
    for (const source of [
      'export const route = { ssr: false }',
      'export const route = { ...options }',
      'export const route = getMetadata()',
      "export { metadata as route } from './config'",
    ]) {
      await expect(transformClientRoute(source, 'page.tsx', true)).rejects.toThrow(
        'Preview requires SSR on every page',
      )
    }
    await expect(
      transformClientRoute('export const route = { prerender: true }', 'page.tsx', true),
    ).resolves.toBeDefined()
  })

  it('handles single declarators, cycles and API-only routes', async () => {
    expect(await transform('export const GET = () => "server"')).toBe('')
    const code = await transform(`
      const left = () => right()
      const right = () => left()
      export function load() { return right() }
      const Page = () => <main>client</main>
      export { Page as default }
    `)
    expect(code).not.toMatch(/left|right|load/)
    expect(code).toContain('client')
  })

  it('rejects a live client dependency on a server export', async () => {
    await expect(
      transform(`
      export function load() { return 'server' }
      export default function Page() { return <main>{load()}</main> }
    `),
    ).rejects.toThrow('Client route depends on server export "load"')
  })

  it('preserves re-exported pages and explicit imports for side effects', async () => {
    const code = await transform(`
      import './register'
      export * from './api'
      export { default, route, GET } from './page'
    `)
    expect(code).toContain('register')
    expect(code).toContain('default, route')
    expect(code).not.toMatch(/GET|api/)
  })
})
