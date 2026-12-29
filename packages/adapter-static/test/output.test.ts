import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { mergeConfigDefaults } from '../../kit/src/config'
import { adapterStatic } from '../src'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })))
})

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-static-output-'))
  dirs.push(root)
  const kitConfig = mergeConfigDefaults({}, root)
  const { outDir } = kitConfig
  const clientDir = path.join(outDir, 'client')
  const serverDir = path.join(outDir, 'server')
  await fs.mkdir(clientDir, { recursive: true })
  await fs.mkdir(serverDir, { recursive: true })
  await fs.writeFile(path.join(clientDir, 'index.html'), '<main><!--app-html--></main>')
  return { kitConfig, clientDir, serverDir, outDir }
}

describe('static output', () => {
  it('rejects overlapping inputs, unrelated directories and escaped fallback files', async () => {
    const ctx = await fixture()
    const keep = path.join(ctx.kitConfig.root, 'keep')
    await fs.mkdir(keep)
    await fs.writeFile(path.join(keep, 'note'), 'keep')
    const link = path.join(ctx.outDir, 'link')
    await fs.symlink(ctx.clientDir, link, 'dir')
    for (const outDir of ['..', 'client', 'server', 'client/site', 'link/site', '../src']) {
      await expect(adapterStatic({ outDir }).adapt(ctx)).rejects.toThrow('overlaps')
    }
    await expect(adapterStatic({ outDir: keep }).adapt(ctx)).rejects.toThrow('unrelated')
    await expect(adapterStatic({ fallback: '../../oops.html' }).adapt(ctx)).rejects.toThrow(
      'Invalid output',
    )
    expect(await fs.readFile(path.join(keep, 'note'), 'utf8')).toBe('keep')
    expect(await fs.readdir(ctx.clientDir)).toEqual(['index.html'])
    expect(await fs.readdir(ctx.outDir)).not.toContain('oops.html')
  })

  it('only replaces the last successful output after a complete build', async () => {
    const ctx = await fixture()
    const adapter = adapterStatic()
    await adapter.adapt(ctx)
    const index = path.join(ctx.outDir, 'static/index.html')
    await fs.writeFile(path.join(ctx.clientDir, 'index.html'), 'version two')
    await expect(adapterStatic({ serverEntry: 'missing.js' }).adapt(ctx)).rejects.toThrow()
    expect(await fs.readFile(index, 'utf8')).toBe('<main><!--app-html--></main>')
    await adapter.adapt(ctx)
    expect(await fs.readFile(index, 'utf8')).toBe('version two')
    expect((await fs.readdir(ctx.outDir)).sort()).toEqual(['client', 'server', 'static'])
  })
})
