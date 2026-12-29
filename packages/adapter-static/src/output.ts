import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { AdapterContext } from '@fictjs/kit'

export const metadataFile = '.fict-adapter-static.json'

function contains(parent: string, child: string) {
  const relative = path.relative(parent, child)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

export function outputFile(root: string, name: string) {
  const file = path.resolve(root, name)
  if (path.isAbsolute(name) || file === root || !contains(root, file)) {
    throw new Error(`[adapter-static] Invalid output path: ${name}`)
  }
  return file
}

async function canonicalPath(input: string): Promise<string> {
  try {
    return await fs.realpath(input)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return path.join(await canonicalPath(path.dirname(input)), path.basename(input))
  }
}

async function checkOutput(context: AdapterContext, target: string) {
  const real = await canonicalPath(target)
  const inputs = [
    context.clientDir,
    context.serverDir,
    context.kitConfig.appRoot,
    context.kitConfig.routesDir,
  ]
  for (const source of inputs) {
    const input = await canonicalPath(source)
    if (contains(real, input) || contains(input, real)) {
      throw new Error(`[adapter-static] Output overlaps a build input: ${target}`)
    }
  }

  const stat = await fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!stat) return false
  if (!stat.isDirectory())
    throw new Error(`[adapter-static] Expected an output directory: ${target}`)
  if (!(await fs.readdir(target)).length) return true

  const meta = await fs.readFile(path.join(target, metadataFile), 'utf8').catch(() => '')
  if (!meta || JSON.parse(meta).adapter !== '@fictjs/adapter-static') {
    throw new Error(`[adapter-static] Refusing to replace an unrelated directory: ${target}`)
  }
  return true
}

export async function stageOutput(
  context: AdapterContext,
  target: string,
  build: (site: string) => Promise<void>,
) {
  const existing = await checkOutput(context, target)
  const parent = path.dirname(target)
  await fs.mkdir(parent, { recursive: true })
  const work = await fs.mkdtemp(path.join(parent, '.fict-static-'))
  const site = path.join(work, 'site')
  const backup = path.join(work, 'previous')
  let hasBackup = false
  try {
    await build(site)
    if (existing) {
      await fs.rename(target, backup)
      hasBackup = true
    }
    try {
      await fs.rename(site, target)
    } catch (error) {
      if (hasBackup) await fs.rename(backup, target)
      hasBackup = false
      throw error
    }
    hasBackup = false
  } finally {
    // Leave the backup intact if even the restore failed.
    if (!hasBackup) await fs.rm(work, { recursive: true, force: true })
  }
}
