import { promises as fs } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'

import fict from '@fictjs/vite-plugin'
import type { Plugin, PluginOption, ViteDevServer } from 'vite'

import { loadConfig, type ResolvedFictKitConfig } from '../config'
import { kitTreeShake } from '../core/picks/tree-shake'
import { assertNoRouteErrors, scanRoutes } from '../core/routes/scan'
import type { RouteRecord } from '../core/routes/types'
import {
  VIRTUAL_ENTRY_CLIENT,
  VIRTUAL_ENTRY_SERVER,
  VIRTUAL_ROUTES_CLIENT,
  VIRTUAL_ROUTES_SERVER,
  generateEntryClientCode,
  generateEntryServerCode,
  generateRoutesModuleCode,
  toViteImportPath,
} from '../core/routes/virtual-modules'
import type { RouteModuleExports } from '../router'
import {
  createRequestHandler,
  type HandlerOptions,
  type RenderContext,
  type ServerRouteEntry,
} from '../server'

export interface FictKitPluginOptions {
  config?: string
  compiler?: Record<string, unknown>
  resumable?: boolean
}

export function fictKit(options: FictKitPluginOptions = {}): PluginOption[] {
  const resumable = options.resumable ?? false
  let root = process.cwd()
  let routes: RouteRecord[] = []
  let kitConfig: ResolvedFictKitConfig | undefined
  let routesModule = 'export default []'
  let entryClientModule = 'export {}'
  let entryServerModule = 'export {}'

  const routeFiles = new Set<string>()

  const ensureKitConfig = async (cwd: string): Promise<ResolvedFictKitConfig> => {
    if (!kitConfig || kitConfig.root !== cwd) {
      kitConfig = await loadConfig(cwd, options.config)
    }
    return kitConfig
  }

  const rebuildRoutes = async (): Promise<void> => {
    if (!kitConfig) {
      return
    }

    const result = await scanRoutes({ routesDir: kitConfig.routesDir })
    assertNoRouteErrors(result.diagnostics)

    routes = result.routes
    routeFiles.clear()
    for (const route of routes) routeFiles.add(normalizeSlashes(route.file))
    routesModule = generateRoutesModuleCode({ routes, root })
    entryClientModule = generateEntryClientCode(kitConfig.resumability, resumable)
    const hooksFile = await resolveHooksFile(kitConfig.appRoot)
    const hooksModuleId = hooksFile ? toViteImportPath(hooksFile, root) : undefined
    const entryServerOptions: { hooksModuleId?: string; resumable: boolean } = { resumable }
    if (hooksModuleId !== undefined) {
      entryServerOptions.hooksModuleId = hooksModuleId
    }
    entryServerModule = generateEntryServerCode(entryServerOptions)
  }

  const setupWatcher = async (server: ViteDevServer) => {
    if (!kitConfig) return

    server.watcher.add(kitConfig.routesDir)
    server.watcher.on('all', async (_event, file) => {
      const routesRoot = normalizeSlashes(path.resolve(kitConfig!.routesDir))
      const changedFile = normalizeSlashes(path.resolve(file))
      if (!changedFile.startsWith(routesRoot)) {
        return
      }

      await rebuildRoutes()
      invalidateVirtualModule(server, VIRTUAL_ROUTES_CLIENT)
      invalidateVirtualModule(server, VIRTUAL_ROUTES_SERVER)
      invalidateVirtualModule(server, VIRTUAL_ENTRY_CLIENT)
      invalidateVirtualModule(server, VIRTUAL_ENTRY_SERVER)
      server.ws.send({ type: 'full-reload', path: '*' })
    })
  }

  const setupDevMiddleware = (server: ViteDevServer) => {
    server.middlewares.use(async (req, res, next) => {
      if (!kitConfig) {
        return next()
      }

      const rawUrl = req.originalUrl ?? req.url ?? '/'
      const parsedUrl = new URL(rawUrl, 'http://fict.local')

      if (!shouldHandleKitRequest(req, parsedUrl)) {
        return next()
      }

      try {
        const entryModule = await server.ssrLoadModule(VIRTUAL_ENTRY_SERVER)
        const render = resolveRender(entryModule)
        const hooks = resolveHooks(entryModule)

        const handlerOptions: HandlerOptions = {
          mode: 'dev',
          routes: createDevServerRouteEntries(server, routes, root),
          getTemplate: async url => {
            const templatePath = path.resolve(root, 'index.html')
            const template = await fs.readFile(templatePath, 'utf8')
            return server.transformIndexHtml(`${url.pathname}${url.search}`, template)
          },
          render,
          ssrEnabled: kitConfig.ssr.enabled,
        }
        if (hooks) {
          handlerOptions.hooks = hooks
        }

        const handler = createRequestHandler(handlerOptions)

        const webRequest = await toWebRequest(req, parsedUrl)
        const webResponse = await handler(webRequest)
        await writeWebResponse(res, webResponse)
      } catch (error) {
        if (error instanceof Error) {
          server.ssrFixStacktrace(error)
        }
        return next(error as Error)
      }
    })
  }

  const corePlugin: Plugin = {
    name: 'fict-kit:core',
    enforce: 'pre',
    async config(rawConfig) {
      root = path.resolve(rawConfig.root ?? process.cwd())
      const resolvedConfig = await ensureKitConfig(root)

      return {
        // These imports live in virtual entries that Vite's initial scan cannot see.
        optimizeDeps: { exclude: ['@fictjs/kit/client', '@fictjs/kit/router'] },
        resolve: {
          alias: {
            '~': resolvedConfig.appRoot,
          },
        },
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        if (!bundle || !resumable) return
        const asset = bundle['fict.manifest.json']
        const manifest = asset?.type === 'asset' ? Buffer.from(asset.source).toString('utf8') : '{}'
        return [
          {
            tag: 'script',
            attrs: { type: 'application/json', id: '__FICT_KIT_MANIFEST__' },
            children: manifest.replace(/</g, '\\u003c'),
            injectTo: 'head',
          },
        ]
      },
    },
    async configResolved(resolvedConfig) {
      root = path.resolve(resolvedConfig.root)
      await ensureKitConfig(root)
      await rebuildRoutes()
    },
    async buildStart() {
      await ensureKitConfig(root)
      await rebuildRoutes()
    },
    async configureServer(server) {
      root = path.resolve(server.config.root)
      await ensureKitConfig(root)
      await rebuildRoutes()
      installDevManifestProxy(root)
      await setupWatcher(server)
      setupDevMiddleware(server)
    },
    resolveId(id) {
      const virtualId = resolveKnownVirtualId(id)
      if (virtualId) {
        return virtualId
      }

      return null
    },
    load(id) {
      const virtualId = resolveKnownVirtualId(id)
      if (virtualId === VIRTUAL_ROUTES_CLIENT) return routesModule
      if (virtualId === VIRTUAL_ROUTES_SERVER) return routesModule
      if (virtualId === VIRTUAL_ENTRY_CLIENT) return entryClientModule
      if (virtualId === VIRTUAL_ENTRY_SERVER) return entryServerModule
      return null
    },
  }

  return [
    corePlugin,
    kitTreeShake(routeFiles),
    fict({
      ...(options.compiler ?? {}),
      resumable,
    }),
  ]
}

function createDevServerRouteEntries(
  server: ViteDevServer,
  routes: RouteRecord[],
  root: string,
): ServerRouteEntry[] {
  return routes.map(route => {
    const moduleId = toViteImportPath(route.file, root)
    return {
      id: route.id,
      path: route.routePath,
      module: async () => {
        return (await server.ssrLoadModule(moduleId)) as RouteModuleExports
      },
    }
  })
}

function resolveRender(entryModule: Record<string, unknown>): (ctx: RenderContext) => Promise<string> {
  const render = entryModule.render
  if (typeof render !== 'function') {
    throw new Error('[fict-kit] virtual:fict-kit/entry-server must export render(ctx).')
  }

  return async context => {
    return String(await render(context))
  }
}

function resolveHooks(entryModule: Record<string, unknown>): HandlerOptions['hooks'] | undefined {
  const value = entryModule.hooks
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const hooksModule = value as {
    handle?: unknown
    handleError?: unknown
  }
  type HandleHook = NonNullable<NonNullable<HandlerOptions['hooks']>['handle']>
  type HandleErrorHook = NonNullable<NonNullable<HandlerOptions['hooks']>['handleError']>

  const hooks: NonNullable<HandlerOptions['hooks']> = {}
  if (typeof hooksModule.handle === 'function') {
    hooks.handle = hooksModule.handle as HandleHook
  }
  if (typeof hooksModule.handleError === 'function') {
    hooks.handleError = hooksModule.handleError as HandleErrorHook
  }

  return hooks.handle || hooks.handleError ? hooks : undefined
}

function shouldHandleKitRequest(
  req: IncomingMessage & { originalUrl?: string | undefined },
  url: URL,
): boolean {
  if (url.pathname.startsWith('/_fict/data/') || url.pathname.startsWith('/_fict/action/')) {
    return true
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    return true
  }

  const pathname = url.pathname
  if (
    pathname.startsWith('/@') ||
    pathname.startsWith('/__vite') ||
    pathname.startsWith('/node_modules') ||
    pathname.startsWith('/__fict-devtools__') ||
    pathname === '/favicon.ico'
  ) {
    return false
  }

  const base = path.posix.basename(pathname)
  if (base.includes('.')) {
    return false
  }

  const accept = req.headers.accept ?? ''
  return accept.includes('text/html') || accept.includes('*/*')
}

async function toWebRequest(
  req: IncomingMessage & { originalUrl?: string | undefined },
  url: URL,
): Promise<Request> {
  const method = (req.method ?? 'GET').toUpperCase()
  const headers = new Headers()

  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      headers.set(key, value.join(', '))
    } else {
      headers.set(key, value)
    }
  }

  if (method === 'GET' || method === 'HEAD') {
    return new Request(url.href, { method, headers })
  }

  const body = await readIncomingMessage(req)
  const arrayBuffer = body.buffer.slice(
    body.byteOffset,
    body.byteOffset + body.byteLength,
  ) as ArrayBuffer
  return new Request(url.href, {
    method,
    headers,
    body: arrayBuffer,
  })
}

async function readIncomingMessage(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []

  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk))
  }

  return Buffer.concat(chunks)
}

async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status

  response.headers.forEach((value, key) => {
    res.setHeader(key, value)
  })

  if (!response.body) {
    res.end()
    return
  }

  const body = Buffer.from(await response.arrayBuffer())
  res.end(body)
}

function installDevManifestProxy(root: string): void {
  const globalState = globalThis as Record<string, unknown>
  const existing = globalState.__FICT_MANIFEST__

  if (!existing || typeof existing !== 'object') {
    globalState.__FICT_MANIFEST__ = new Proxy(
      {},
      {
        get(_target, key) {
          if (typeof key !== 'string') return undefined
          if (key.startsWith('virtual:fict-handler:')) {
            return `/@id/${key}`
          }
          return undefined
        },
      },
    )
  }

  globalState.__FICT_SSR_BASE__ = root
}

function invalidateVirtualModule(server: ViteDevServer, id: string): void {
  const module = server.moduleGraph.getModuleById(id)
  if (!module) return
  server.moduleGraph.invalidateModule(module)
}

function normalizeSlashes(input: string): string {
  return input.replace(/\\/g, '/')
}

const KNOWN_VIRTUAL_MODULE_IDS = [
  VIRTUAL_ROUTES_CLIENT,
  VIRTUAL_ROUTES_SERVER,
  VIRTUAL_ENTRY_CLIENT,
  VIRTUAL_ENTRY_SERVER,
] as const

function resolveKnownVirtualId(inputId: string): (typeof KNOWN_VIRTUAL_MODULE_IDS)[number] | null {
  const normalized = normalizeSlashes(inputId)

  for (const virtualId of KNOWN_VIRTUAL_MODULE_IDS) {
    if (normalized === virtualId) {
      return virtualId
    }

    if (normalized === `\0${virtualId}`) {
      return virtualId
    }

    if (normalized.endsWith(`/${virtualId}`)) {
      return virtualId
    }
  }

  return null
}

async function resolveHooksFile(appRoot: string): Promise<string | undefined> {
  const candidates = [
    'hooks.server.ts',
    'hooks.server.tsx',
    'hooks.server.js',
    'hooks.server.mjs',
    'hooks.server.cjs',
  ]

  for (const candidate of candidates) {
    const absolute = path.join(appRoot, candidate)
    if (await pathExists(absolute)) {
      return absolute
    }
  }

  return undefined
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}
