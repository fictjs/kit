import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadConfig, mergeConfigDefaults } from '../src/config'
import { selectRenderMode } from '../src/core/routes/preview'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs.length = 0
  vi.restoreAllMocks()
})

describe('loadConfig', () => {
  it('selects hydration for mixed applications before compiling either bundle', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-mode-'))
    dirs.push(root)
    const requested = mergeConfigDefaults({ ssr: { resumable: true } }, root)
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await fs.mkdir(requested.routesDir, { recursive: true })
    const page = path.join(requested.routesDir, 'index.tsx')
    await fs.writeFile(page, 'export const route = { ssr: true } as const')
    expect((await selectRenderMode(requested)).ssr.resumable).toBe(true)
    expect(warning).not.toHaveBeenCalled()
    await fs.writeFile(page, "throw new Error('must not execute')\nexport const route = { ssr: false }")
    expect((await selectRenderMode(requested)).ssr).toMatchObject({ enabled: true, resumable: false })
    expect(warning).toHaveBeenCalledWith(expect.stringContaining(page))
    expect(requested.ssr.resumable).toBe(true)
  })

  it('opts into Preview only for SSR builds', () => {
    expect(mergeConfigDefaults({}).ssr.resumable).toBe(false)
    expect(mergeConfigDefaults({ ssr: true }).ssr.resumable).toBe(false)
    expect(mergeConfigDefaults({ ssr: { resumable: true } }).ssr.resumable).toBe(true)
    expect(mergeConfigDefaults({ ssr: { enabled: false, resumable: true } }).ssr.resumable).toBe(false)
  })

  it('throws when explicit config path does not exist', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-config-'))
    dirs.push(root)

    await expect(loadConfig(root, 'missing.config.ts')).rejects.toThrow('Config file not found')
  })

  it('uses defaults when no config file is present and no explicit path is provided', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-config-'))
    dirs.push(root)

    const config = await loadConfig(root)
    expect(config.root).toBe(root)
    expect(config.appRoot).toBe(path.join(root, 'src'))
    expect(config.routesDir).toBe(path.join(root, 'src/routes'))
  })
})
