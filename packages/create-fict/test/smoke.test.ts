import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { scaffoldProject } from '../src/index'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs.length = 0
})

describe('create-fict', () => {
  it('scaffolds project with default features', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)

    const targetDir = path.join(root, 'my-app')
    await scaffoldProject(targetDir, { template: 'minimal' })

    const packageJson = JSON.parse(await fs.readFile(path.join(targetDir, 'package.json'), 'utf8')) as {
      name: string
      dependencies: Record<string, string>
      devDependencies: Record<string, string>
      scripts: Record<string, string>
    }

    expect(packageJson.name).toBe('my-app')
    await expect(fs.stat(path.join(targetDir, 'src/routes/users/[id].tsx'))).resolves.toBeDefined()
    expect(await fs.readFile(path.join(targetDir, '.gitignore'), 'utf8')).toContain('node_modules')
    expect(await fs.readdir(targetDir)).not.toContain('_gitignore')
    expect(packageJson.scripts.typecheck).toBe('fict-kit sync && tsc --noEmit')
    for (const dependency of ['@fictjs/router', '@fictjs/runtime', '@fictjs/ssr']) {
      expect(packageJson.dependencies[dependency]).toBe(packageJson.dependencies.fict)
    }
    expect(packageJson.devDependencies['@fictjs/vite-plugin']).toBe(packageJson.dependencies.fict)
    expect(packageJson.devDependencies.vite).toBeDefined()
    expect(packageJson.dependencies['@fictjs/adapter-node']).toBe('^0.1.0')
    expect(packageJson.scripts.lint).toBe('eslint .')
    expect(packageJson.scripts.test).toBe('vitest run')
    expect(packageJson.scripts['test:e2e']).toBeUndefined()
    expect(packageJson.devDependencies['tailwindcss']).toBeUndefined()
    expect(packageJson.devDependencies['@playwright/test']).toBeUndefined()

    await expect(fs.stat(path.join(targetDir, 'eslint.config.js'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(targetDir, 'vitest.config.ts'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(targetDir, 'tailwind.config.ts'))).rejects.toThrow()
    await expect(fs.stat(path.join(targetDir, 'playwright.config.ts'))).rejects.toThrow()
  })

  it('supports static adapter without eslint/vitest', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)

    const targetDir = path.join(root, 'my-static-app')
    await scaffoldProject(targetDir, {
      template: 'minimal',
      adapter: 'static',
      eslint: false,
      vitest: false,
    })

    const packageJson = JSON.parse(await fs.readFile(path.join(targetDir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      scripts: Record<string, string>
    }

    expect(packageJson.dependencies['@fictjs/adapter-static']).toBe('^0.1.0')
    expect(packageJson.dependencies['@fictjs/adapter-node']).toBeUndefined()
    expect(packageJson.scripts.lint).toBeUndefined()
    expect(packageJson.scripts.test).toBeUndefined()

    const config = await fs.readFile(path.join(targetDir, 'fict.config.ts'), 'utf8')
    expect(config).toContain("@fictjs/adapter-static")
    const home = await fs.readFile(path.join(targetDir, 'src/routes/index.tsx'), 'utf8')
    expect(home).toContain('<a href="/about/">')
    expect(home).not.toContain('/users/')
    expect(await fs.readdir(path.join(targetDir, 'src/routes'))).not.toContain('users')

    await expect(fs.stat(path.join(targetDir, 'eslint.config.js'))).rejects.toThrow()
    await expect(fs.stat(path.join(targetDir, 'vitest.config.ts'))).rejects.toThrow()
    await expect(fs.stat(path.join(targetDir, 'tailwind.config.ts'))).rejects.toThrow()
    await expect(fs.stat(path.join(targetDir, 'playwright.config.ts'))).rejects.toThrow()
  })

  it('supports tailwind and playwright features', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)

    const targetDir = path.join(root, 'my-feature-app')
    await scaffoldProject(targetDir, {
      template: 'minimal',
      tailwind: true,
      playwright: true,
    })

    const packageJson = JSON.parse(await fs.readFile(path.join(targetDir, 'package.json'), 'utf8')) as {
      devDependencies: Record<string, string>
      scripts: Record<string, string>
    }

    expect(packageJson.devDependencies.tailwindcss).toBe('^3.4.19')
    expect(packageJson.devDependencies.postcss).toBe('^8.5.35')
    expect(packageJson.devDependencies.autoprefixer).toBe('^10.7.1')
    expect(packageJson.devDependencies['@playwright/test']).toBe('^1.66.1')
    expect(packageJson.scripts['test:e2e']).toBe('playwright test')

    await expect(fs.stat(path.join(targetDir, 'tailwind.config.ts'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(targetDir, 'postcss.config.cjs'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(targetDir, 'src/styles.css'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(targetDir, 'playwright.config.ts'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(targetDir, 'e2e/app.spec.ts'))).resolves.toBeDefined()

    const entryClient = await fs.readFile(path.join(targetDir, 'src/entry-client.ts'), 'utf8')
    expect(entryClient).toContain("import './styles.css'")
  })

  it('throws for invalid adapter values', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)

    const targetDir = path.join(root, 'invalid-adapter')
    await expect(
      scaffoldProject(targetDir, {
        template: 'minimal',
        adapter: 'foo' as unknown as 'node',
      }),
    ).rejects.toThrow('Invalid adapter "foo"')
  })

  it('preserves existing files for defaults and --yes', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)

    const targetDir = path.join(root, 'existing')
    await fs.mkdir(targetDir, { recursive: true })
    await fs.writeFile(path.join(targetDir, 'keep.txt'), 'keep')

    await expect(scaffoldProject(targetDir, { template: 'minimal' })).rejects.toThrow(
      'Target directory is not empty',
    )
    await expect(scaffoldProject(targetDir, { yes: true })).rejects.toThrow('Use --force')
    await expect(scaffoldProject(targetDir, { force: true, adapter: 'bad' as 'node' })).rejects.toThrow(
      'Invalid adapter',
    )
    await expect(scaffoldProject(targetDir, { force: true, template: '..' })).rejects.toThrow(
      'Unknown template',
    )
    expect(await fs.readFile(path.join(targetDir, 'keep.txt'), 'utf8')).toBe('keep')
  })

  it('does not follow symlink targets, even with --force', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)
    const real = path.join(root, 'project')
    const link = path.join(root, 'link')
    await fs.mkdir(real)
    await fs.symlink(real, link, 'dir')
    await expect(scaffoldProject(link, { force: true })).rejects.toThrow('symlink')
    expect(await fs.readdir(real)).toEqual([])
  })

  it('overwrites non-empty directory with explicit --force', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'create-fict-'))
    dirs.push(root)

    const targetDir = path.join(root, 'overwrite')
    await fs.mkdir(targetDir, { recursive: true })
    await fs.writeFile(path.join(targetDir, 'old.txt'), 'old')

    await scaffoldProject(targetDir, { template: 'minimal', yes: true, force: true })

    await expect(fs.stat(path.join(targetDir, 'old.txt'))).rejects.toThrow()
    await expect(fs.stat(path.join(targetDir, 'src/entry-client.ts'))).resolves.toBeDefined()
  })
})
