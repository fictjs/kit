import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { addFeatures } from '../src/add'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs.length = 0
})

describe('addFeatures', () => {
  it('switches node adapter to static adapter', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)

    await writeFixture(root, {
      'package.json': JSON.stringify(
        {
          name: 'test-app',
          private: true,
          dependencies: {
            '@fictjs/adapter-node': '^0.1.0',
          },
        },
        null,
        2,
      ),
      'fict.config.ts':
        "import node from '@fictjs/adapter-node'\nimport { defineConfig } from '@fictjs/kit/config'\n\nexport default defineConfig({\n  appRoot: 'src',\n  routesDir: 'src/routes',\n  adapter: node(),\n})\n",
    })

    const result = await addFeatures({
      cwd: root,
      features: ['static'],
    })

    expect(result.applied).toContain('adapter-static')
    expect(result.files).toContain('fict.config.ts')

    const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }

    expect(packageJson.dependencies['@fictjs/adapter-static']).toBe('^0.1.0')
    expect(packageJson.dependencies['@fictjs/adapter-node']).toBeUndefined()

    const config = await fs.readFile(path.join(root, 'fict.config.ts'), 'utf8')
    expect(config).toContain("@fictjs/adapter-static")
    expect(config).not.toContain("@fictjs/adapter-node")
    expect(config).toContain('adapter: staticAdapter()')
  })

  it('only updates top-level adapter property when nested adapter keys exist', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)

    await writeFixture(root, {
      'package.json': JSON.stringify(
        {
          name: 'test-app',
          private: true,
          dependencies: {
            '@fictjs/adapter-node': '^0.1.0',
          },
        },
        null,
        2,
      ),
      'fict.config.ts':
        "import node from '@fictjs/adapter-node'\nimport { defineConfig } from '@fictjs/kit/config'\n\nexport default defineConfig({\n  appRoot: 'src',\n  compiler: {\n    adapter: node(),\n  },\n  adapter: node(),\n})\n",
    })

    await addFeatures({
      cwd: root,
      features: ['static'],
    })

    const config = await fs.readFile(path.join(root, 'fict.config.ts'), 'utf8')
    expect(config).toContain("@fictjs/adapter-static")
    expect(config).toContain('compiler: {\n    adapter: node(),\n  }')
    expect(config).toContain('adapter: staticAdapter()')
  })

  it('uses the imported alias in the exported config and preserves existing options', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)
    const config = path.join(root, 'fict.config.mts')
    const initial = [
      "import site from '@fictjs/adapter-static'",
      "import { defineConfig as configure } from '@fictjs/kit/config'",
      "const presets = configure({ appRoot: 'base' })",
      "export default configure({ adapter: site({ outDir: 'www' }) })",
    ].join('\n')
    await writeFixture(root, { 'package.json': '{}', 'fict.config.mts': initial })
    await addFeatures({ cwd: root, features: ['static'] })
    expect(await fs.readFile(config, 'utf8')).toBe(initial)
    expect(await fs.readdir(root)).not.toContain('fict.config.ts')
    await addFeatures({ cwd: root, features: ['node'] })
    const next = await fs.readFile(config, 'utf8')
    expect(next).toContain("const presets = configure({ appRoot: 'base' })")
    expect(next).toContain('export default configure({ adapter: node() })')
  })

  it('uses a distinct local name and retains dependencies referenced by other config keys', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)
    await writeFixture(root, {
      'package.json': JSON.stringify({ dependencies: { '@fictjs/adapter-node': 'workspace:*' } }),
      'fict.config.ts': [
        "import { defineConfig } from '@fictjs/kit/config'",
        "import node from '@fictjs/adapter-node'",
        "const staticAdapter = 'other'",
        'export default defineConfig({ compiler: { fallback: node(), staticAdapter }, adapter: node() })',
      ].join('\n'),
    })

    await addFeatures({ cwd: root, features: ['static'] })
    const next = await fs.readFile(path.join(root, 'fict.config.ts'), 'utf8')
    expect(next).toContain("import _staticAdapter from '@fictjs/adapter-static'")
    expect(next).toContain('adapter: _staticAdapter()')
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
    expect(pkg.dependencies['@fictjs/adapter-node']).toBe('workspace:*')
  })

  it('adds tailwind playwright eslint and vitest scaffolding', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)

    await writeFixture(root, {
      'package.json': JSON.stringify(
        {
          name: 'test-app',
          private: true,
          scripts: {
            dev: 'fict-kit dev',
          },
          dependencies: {
            fict: '^0.10.0',
            '@fictjs/kit': '^0.1.0',
          },
          devDependencies: {},
        },
        null,
        2,
      ),
      "src/entry-client.ts": "import 'virtual:fict-kit/entry-client'\n",
    })

    await addFeatures({
      cwd: root,
      features: ['tailwind', 'playwright', 'eslint', 'vitest'],
    })

    const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
      devDependencies: Record<string, string>
    }

    expect(packageJson.scripts.lint).toBe('eslint .')
    expect(packageJson.scripts.test).toBe('vitest run')
    expect(packageJson.scripts['test:e2e']).toBe('playwright test')
    expect(packageJson.devDependencies.tailwindcss).toBe('^3.4.19')
    expect(packageJson.devDependencies['@playwright/test']).toBe('^1.66.1')

    await expect(fs.stat(path.join(root, 'tailwind.config.ts'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(root, 'playwright.config.ts'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(root, 'eslint.config.js'))).resolves.toBeDefined()
    await expect(fs.stat(path.join(root, 'vitest.config.ts'))).resolves.toBeDefined()

    const entryClient = await fs.readFile(path.join(root, 'src/entry-client.ts'), 'utf8')
    expect(entryClient).toContain("import './styles.css'")
  })

  it('keeps existing project files, scripts and pinned tools when reapplying features', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)
    const existing = {
      'eslint.config.mjs': 'export default []\n',
      'test/app.test.ts': '// local suite\n',
      'e2e/app.spec.ts': '// local e2e suite\n',
      'src/styles.css': 'main { color: red; }\n',
      'src/entry-client.ts': 'import "./styles.css";\n',
    }
    await writeFixture(root, {
      ...existing,
      'package.json': JSON.stringify({
        scripts: { test: 'npm run test:custom' },
        dependencies: { postcss: '8.5.35' },
        devDependencies: { vitest: '5.1.1' },
      }),
    })

    const options = { cwd: root, features: ['tailwind', 'playwright', 'vitest', 'eslint'] }
    const result = await addFeatures(options)
    expect(result.files).toContain('vitest.config.ts')
    expect(result.preserved).toContain('eslint.config.mjs')
    expect((await addFeatures(options)).files).toEqual([])
    expect(await fs.readdir(root)).not.toContain('eslint.config.js')
    for (const [file, content] of Object.entries(existing)) {
      expect(await fs.readFile(path.join(root, file), 'utf8')).toBe(content)
    }
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
    expect(pkg.scripts.test).toBe('npm run test:custom')
    expect(pkg.devDependencies.vitest).toBe('5.1.1')
    expect(pkg.devDependencies.postcss).toBeUndefined()
  })

  it('throws on unknown feature', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)

    await writeFixture(root, {
      'package.json': JSON.stringify({ name: 'test-app', private: true }, null, 2),
    })

    await expect(
      addFeatures({
        cwd: root,
        features: ['constructor'],
      }),
    ).rejects.toThrow('Unknown add feature')
  })

  it('throws when existing config cannot be safely updated', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-add-'))
    dirs.push(root)

    await writeFixture(root, {
      'package.json': JSON.stringify(
        {
          name: 'test-app',
          private: true,
          dependencies: {
            '@fictjs/adapter-node': '^0.1.0',
          },
        },
        null,
        2,
      ),
      'fict.config.ts': 'export default { adapter: "custom" }\n',
    })

    await expect(
      addFeatures({
        cwd: root,
        features: ['static'],
      }),
    ).rejects.toThrow('Could not safely update')
  })
})

async function writeFixture(root: string, files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([relative, content]) => {
      const absolute = path.join(root, relative)
      await fs.mkdir(path.dirname(absolute), { recursive: true })
      await fs.writeFile(absolute, content)
    }),
  )
}
