import { spawn, type ChildProcess } from 'node:child_process'
import { promises as fs } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import { scaffoldProject, type CreateFictOptions } from '../../create-fict/src/index'

const dirs: string[] = []
const childProcesses: ChildProcess[] = []

const kitPackageRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const repoRoot = path.resolve(kitPackageRoot, '..', '..')
const adapterNodePackageRoot = path.join(repoRoot, 'packages', 'adapter-node')
const adapterStaticPackageRoot = path.join(repoRoot, 'packages', 'adapter-static')
const fixtureRootBase = path.join(kitPackageRoot, '.tmp-tests')
const cliBinPath = path.join(kitPackageRoot, 'bin', 'fict-kit.js')

afterEach(async () => {
  await Promise.allSettled(childProcesses.map(child => stopChildProcess(child)))
  childProcesses.length = 0

  await Promise.allSettled(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs.length = 0
})

beforeAll(async () => {
  await runCommand('pnpm', ['--filter', '@fictjs/kit', 'build'], repoRoot)
  await runCommand('pnpm', ['--filter', '@fictjs/adapter-node', 'build'], repoRoot)
  await runCommand('pnpm', ['--filter', '@fictjs/adapter-static', 'build'], repoRoot)
}, 120_000)

describe('cli e2e', () => {
  it('changes adapters through the installed ESM command', async () => {
    const root = await createFixture('cli-adapter')
    await runCliCommand(['add', 'adapter-static'], root)
    const config = path.join(root, 'fict.config.ts')
    expect(await fs.readFile(config, 'utf8')).toContain('adapter: staticAdapter()')
    await runCliCommand(['add', 'node'], root)
    expect(await fs.readFile(config, 'utf8')).toContain('adapter: node()')
  }, 30_000)

  it('passes one or more feature names to the built add command', async () => {
    const root = await createFixture('cli-add', { eslint: false, vitest: false })
    await runCliCommand(['add', 'vitest'], root)
    await runCliCommand(['add', 'tailwind', 'eslint,playwright'], root)
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
    expect(manifest.devDependencies).toMatchObject({
      vitest: expect.any(String),
      tailwindcss: expect.any(String),
      eslint: expect.any(String),
      '@playwright/test': expect.any(String),
    })
  }, 30_000)

  it(
    'runs build and preview commands for a scaffolded app',
    async () => {
      const fixtureRoot = await createFixture('cli-e2e')
      await fs.writeFile(path.join(fixtureRoot, 'src/routes/session.ts'), `
        export function GET({ request, url }) {
          const headers = new Headers()
          headers.append('set-cookie', 'a=1; Path=/')
          headers.append('set-cookie', 'b=2; Path=/; HttpOnly')
          return Response.json({ origin: url.origin, cookie: request.headers.get('cookie') }, { headers })
        }
      `)
      await fs.writeFile(path.join(fixtureRoot, 'src/routes/relative.ts'), `
        export async function GET(event) { return event.fetch('/session') }
      `)
      await linkWorkspacePackage(fixtureRoot, '@fictjs/kit', kitPackageRoot)
      await linkWorkspacePackage(fixtureRoot, '@fictjs/adapter-node', adapterNodePackageRoot)

      await runCliCommand(['build'], fixtureRoot)

      await expect(fs.stat(path.join(fixtureRoot, 'dist', 'client', 'index.html'))).resolves.toBeDefined()
      await expect(fs.stat(path.join(fixtureRoot, 'dist', 'server', 'entry-server.js'))).resolves.toBeDefined()
      await expect(fs.stat(path.join(fixtureRoot, 'dist', 'index.js'))).resolves.toBeDefined()

      const port = await getAvailablePort()
      const previewProcess = spawn(
        process.execPath,
        [cliBinPath, 'preview', '--host', '127.0.0.1', '--port', String(port)],
        {
          cwd: fixtureRoot,
          env: process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      childProcesses.push(previewProcess)

      let logs = ''
      previewProcess.stdout?.on('data', chunk => {
        logs += chunk.toString()
      })
      previewProcess.stderr?.on('data', chunk => {
        logs += chunk.toString()
      })

      const baseUrl = `http://127.0.0.1:${port}`
      await waitForHttpReady(`${baseUrl}/`, previewProcess, () => logs)

      const homeResponse = await fetch(`${baseUrl}/`)
      expect(homeResponse.status).toBe(200)
      const homeHtml = await homeResponse.text()
      expect(homeHtml.match(/id="app"/g)).toHaveLength(1)
      expect(homeHtml.replace(/<!--.*?-->/g, '')).toContain('<h1>Fict Kit</h1>')
      expect(homeHtml).toContain('href="/about"')
      expect(homeHtml).not.toContain('id="__FICT_SNAPSHOT__"')
      expect(homeHtml).toContain('id="__FICT_KIT_DATA__"')
      expect(homeHtml).toContain('"id":"index"')

      const aboutResponse = await fetch(`${baseUrl}/about`)
      expect(aboutResponse.status).toBe(200)
      const aboutHtml = await aboutResponse.text()
      expect(aboutHtml).toContain('"id":"about"')

      expect(aboutHtml).toContain('<h1>About</h1>')

      const user = await fetch(`${baseUrl}/users/42`)
      expect(user.status).toBe(200)
      expect((await user.text()).replace(/<!--.*?-->/g, '')).toContain('<h1>User 42</h1>')
      expect((await fetch(`${baseUrl}/missing`)).status).toBe(404)
      const relative = await fetch(`${baseUrl}/relative`, { headers: { cookie: 'session=ok' } })
      expect(relative.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/; HttpOnly'])
      expect(await relative.json()).toEqual({ origin: baseUrl, cookie: 'session=ok' })
      const index = await fetch(`${baseUrl}/index.html?q=1`, { redirect: 'manual' })
      expect(index.status).toBe(308)
      expect(index.headers.get('location')).toBe('/?q=1')
      expect((await fetch(`${baseUrl}/bad%.js`)).status).toBe(400)
      expect((await fetch(`${baseUrl}/.vite/manifest.json`)).status).toBe(404)
      const assets = path.join(fixtureRoot, 'dist/client')
      await fs.mkdir(path.join(assets, 'directory.js'))
      await fs.writeFile(path.join(assets, 'test.css'), 'body {}')
      await fs.symlink(path.join(fixtureRoot, 'package.json'), path.join(assets, 'outside.json'))
      expect((await fetch(`${baseUrl}/directory.js`)).status).toBe(404)
      expect((await fetch(`${baseUrl}/outside.json`)).status).toBe(403)
      const head = await fetch(`${baseUrl}/test.css`, { method: 'HEAD' })
      expect(head.headers.get('content-length')).toBe('7')
      expect(await head.text()).toBe('')
      expect(await (await fetch(`${baseUrl}/test.css`)).text()).toBe('body {}')
      expect(logs).toContain('Node server running')
    },
    180_000,
  )

  it(
    'runs build and preview commands for a scaffolded static app',
    async () => {
      const fixtureRoot = await createFixture('cli-e2e-static', { adapter: 'static' })
      // A previous Node build must never take precedence over the selected adapter.
      await fs.mkdir(path.join(fixtureRoot, 'dist/server'), { recursive: true })
      await fs.writeFile(path.join(fixtureRoot, 'dist/index.js'), 'throw new Error("stale Node entry")')
      await fs.writeFile(path.join(fixtureRoot, 'dist/server/obsolete.js'), 'stale')
      await linkWorkspacePackage(fixtureRoot, '@fictjs/kit', kitPackageRoot)
      await linkWorkspacePackage(fixtureRoot, '@fictjs/adapter-static', adapterStaticPackageRoot)

      await runCliCommand(['build'], fixtureRoot)

      await expect(fs.stat(path.join(fixtureRoot, 'dist', 'static', 'index.html'))).resolves.toBeDefined()
      await expect(fs.stat(path.join(fixtureRoot, 'dist/server/obsolete.js'))).rejects.toThrow()
      await expect(
        fs.stat(path.join(fixtureRoot, 'dist', 'static', 'about', 'index.html')),
      ).resolves.toBeDefined()
      await expect(
        fs.stat(path.join(fixtureRoot, 'dist', 'static', '.fict-adapter-static.json')),
      ).resolves.toBeDefined()

      const port = await getAvailablePort()
      const previewProcess = spawn(
        process.execPath,
        [cliBinPath, 'preview', '--host', '127.0.0.1', '--port', String(port)],
        {
          cwd: fixtureRoot,
          env: process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      childProcesses.push(previewProcess)

      let logs = ''
      previewProcess.stdout?.on('data', chunk => {
        logs += chunk.toString()
      })
      previewProcess.stderr?.on('data', chunk => {
        logs += chunk.toString()
      })

      const baseUrl = `http://127.0.0.1:${port}`
      await waitForHttpReady(`${baseUrl}/`, previewProcess, () => logs)

      const rootResponse = await fetch(`${baseUrl}/`)
      expect(rootResponse.status).toBe(200)
      const staticHome = await rootResponse.text()
      expect(staticHome).toContain('href="/about/"')
      expect(staticHome).not.toContain('/users/42')

      const aboutResponse = await fetch(`${baseUrl}/about/`)
      expect(aboutResponse.status).toBe(200)
      const aboutHtml = await aboutResponse.text()
      expect(aboutHtml).toContain('"id":"about"')
      expect(aboutHtml).toContain('<h1>About</h1>')
      expect(logs).not.toContain('Node server running')
    },
    180_000,
  )
})

async function createFixture(prefix: string, options: CreateFictOptions = {}): Promise<string> {
  await fs.mkdir(fixtureRootBase, { recursive: true })
  const fixtureRoot = await fs.mkdtemp(path.join(fixtureRootBase, `${prefix}-`))
  dirs.push(fixtureRoot)

  await scaffoldProject(fixtureRoot, { template: 'minimal', yes: true, ...options })
  return fixtureRoot
}

async function linkWorkspacePackage(
  fixtureRoot: string,
  packageName: string,
  packageRoot: string,
): Promise<void> {
  const [scope, name] = packageName.split('/')
  if (!scope || !name) {
    throw new Error(`Invalid package name: ${packageName}`)
  }

  const scopeDir = path.join(fixtureRoot, 'node_modules', scope)
  await fs.mkdir(scopeDir, { recursive: true })

  const linkPath = path.join(scopeDir, name)
  try {
    await fs.symlink(packageRoot, linkPath, 'dir')
  } catch (error) {
    const maybeErr = error as NodeJS.ErrnoException
    if (maybeErr.code !== 'EEXIST') {
      throw error
    }
  }
}

async function runCliCommand(args: string[], cwd: string): Promise<void> {
  await runCommand(process.execPath, [cliBinPath, ...args], cwd)
}

async function runCommand(command: string, args: string[], cwd: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let output = ''
    child.stdout?.on('data', chunk => {
      output += chunk.toString()
    })
    child.stderr?.on('data', chunk => {
      output += chunk.toString()
    })

    child.on('error', reject)
    child.on('close', code => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`Command failed: ${command} ${args.join(' ')}\n${output}`))
    })
  })
}

async function getAvailablePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to resolve an ephemeral port'))
        return
      }

      const port = address.port
      server.close(error => {
        if (error) {
          reject(error)
          return
        }
        resolve(port)
      })
    })
  })
}

async function waitForHttpReady(
  url: string,
  child: ChildProcess,
  getLogs: () => string,
): Promise<void> {
  const start = Date.now()
  const timeoutMs = 15_000

  while (Date.now() - start < timeoutMs) {
    if (child.exitCode !== null) {
      throw new Error(
        `Preview server exited before becoming ready (code: ${child.exitCode}).\n${getLogs()}`,
      )
    }

    try {
      const response = await fetch(url)
      if (response.status < 500) {
        return
      }
    } catch {
      // Server not listening yet.
    }

    await sleep(150)
  }

  throw new Error(`Timed out waiting for ${url}.\n${getLogs()}`)
}

async function stopChildProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) {
    return
  }

  child.kill('SIGTERM')
  await waitForChildExit(child, 3_000)

  if (child.exitCode === null) {
    child.kill('SIGKILL')
    await waitForChildExit(child, 3_000)
  }
}

async function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (child.exitCode !== null) {
      return
    }
    await sleep(50)
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms))
}
