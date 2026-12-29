import {
  createRouter,
  createStaticHistory,
  lazy,
  useRoute,
  useRouteData as useRouterRouteData,
  type Location,
  type RouteComponentProps,
  type RouteDefinition,
  type RouteMatch,
} from '@fictjs/router'
import {
  createContext,
  hydrate,
  render,
  useContext,
  type Component,
  type FictNode,
} from '@fictjs/runtime'
import { jsx } from '@fictjs/runtime/jsx-runtime'

import {
  payloadId,
  readRoutePayload,
  serializeRoutePayload,
  type RoutePayload,
} from './route-payload'

export interface RouteMeta {
  ssr?: boolean
  stream?: boolean
  prerender?: boolean
  cache?: {
    maxAge?: number
  }
}

export interface RouteModuleExports {
  default?: Component<RouteComponentProps>
  route?: RouteMeta
  load?: (event: unknown) => unknown | Promise<unknown>
  action?: (event: unknown) => unknown | Promise<unknown>
  GET?: (event: unknown) => Response | Promise<Response>
  POST?: (event: unknown) => Response | Promise<Response>
  PUT?: (event: unknown) => Response | Promise<Response>
  DELETE?: (event: unknown) => Response | Promise<Response>
  PATCH?: (event: unknown) => Response | Promise<Response>
}

export interface FileRouteEntry {
  id: string
  path: string
  module: () => Promise<RouteModuleExports>
}

export interface CreateFileRoutesOptions {
  initialData?: Map<string, unknown> | Record<string, unknown>
  dataEndpoint?: string
  fetchData?: ((routeId: string, url: string) => Promise<unknown>) | false
}

export interface FileRoutesProps extends CreateFileRoutesOptions {
  routes: FileRouteEntry[]
  url?: string
}

export function createFileRoutes(
  routes: FileRouteEntry[],
  options: CreateFileRoutesOptions = {},
): RouteDefinition[] {
  const initialData = normalizeInitialData(options.initialData)
  const dataEndpoint = options.dataEndpoint ?? '/_fict/data'

  return routes.map(route => {
    let initialDataConsumed = false

    return {
      key: route.id,
      path: route.path,
      loadingElement: jsx('span', { 'aria-busy': true }),
      component: lazy(async () => {
        const mod = await route.module()
        const Component = mod.default ?? MissingRouteComponent
        return { default: Component }
      }),
      preload: ({ location }) => {
        if (!initialDataConsumed && initialData.has(route.id)) {
          initialDataConsumed = true
          return initialData.get(route.id)
        }

        if (options.fetchData === false) {
          return undefined
        }

        const target = `${location.pathname}${location.search}${location.hash}`
        if (options.fetchData) {
          return options.fetchData(route.id, target)
        }

        return fetchRouteData({
          routeId: route.id,
          url: target,
          dataEndpoint,
        })
      },
    }
  })
}

export async function mountFileRoutes(container: HTMLElement, routes: FileRouteEntry[]) {
  const payload = readRoutePayload(container.ownerDocument)
  if (!payload) return render(() => jsx(FileRoutes, { routes }), container)

  const view = await createHydrationView(routes, payload)
  container.ownerDocument.getElementById(payloadId)?.remove()
  return hydrate(view, container)
}

export function FileRoutes(props: FileRoutesProps): FictNode {
  const createOptions: CreateFileRoutesOptions = {}
  if (props.initialData !== undefined) createOptions.initialData = props.initialData
  if (props.dataEndpoint !== undefined) createOptions.dataEndpoint = props.dataEndpoint
  if (props.fetchData !== undefined) createOptions.fetchData = props.fetchData

  const routeDefinitions = createFileRoutes(props.routes, createOptions)

  const routerOptions = props.url ? { history: createStaticHistory(props.url) } : undefined
  const router = createRouter(routeDefinitions, routerOptions)

  return jsx(router.Router, {})
}

export { serializeRoutePayload }

const PageData = createContext<{ data: unknown } | undefined>(undefined)

// Resolve the first component and its data on both sides before synchronously
// claiming the DOM. Subsequent navigations use the normal client route loaders.
export async function createHydrationView(
  routes: FileRouteEntry[],
  payload: RoutePayload,
  url?: string,
): Promise<() => FictNode> {
  const route = routes.find(entry => entry.id === payload.id)
  if (!route) throw new Error(`[fict-kit] Unknown initial route ${payload.id}`)

  const Component = (await route.module()).default ?? MissingRouteComponent
  const definitions = createFileRoutes(routes, {
    initialData: new Map([[route.id, payload.data]]),
  })
  const initial = definitions.find(entry => entry.key === route.id)!
  delete initial.loadingElement
  if (url) delete initial.preload
  let initialKey: string | undefined
  initial.component = props => {
    initialKey ??= props.location.key
    const loaded = {
      get data() {
        return props.location.key === initialKey && props.data === undefined
          ? payload.data
          : props.data
      },
    }
    return jsx(PageData.Provider, {
      value: loaded,
      children: jsx(Component, {
        ...props,
        get data() {
          return loaded.data
        },
      }),
    })
  }
  const { Router } = createRouter(
    definitions,
    url ? { history: createStaticHistory(url) } : undefined,
  )
  return () => jsx(Router, {})
}

// Preview snapshots need a flat serializable page boundary.
export async function createServerRouter(
  routes: FileRouteEntry[],
  matches: RouteMatch[],
  routeData: Map<string, unknown>,
  url: string,
): Promise<() => FictNode> {
  const match = matches.at(-1)
  const route = routes.find(entry => entry.id === match?.route.key)
  if (!route || !match) throw new Error(`[fict-kit] No matching route for ${url}`)

  const Component = (await route.module()).default ?? MissingRouteComponent
  const data = routeData.get(route.id)
  const history = createStaticHistory(url)
  const { Router } = createRouter([{ key: route.id, path: route.path }], { history })

  // The generic route outlet owns an async preload and reactive children that
  // cannot be serialized in a Preview snapshot. Kit has flat file routes.
  const Page = () =>
    jsx(PageData.Provider, {
      value: { data },
      children: jsx(Component, { params: match.params, location: history.location, data }),
    })

  return () => jsx(Router, { children: jsx(Page, {}) })
}

export function useRouteData<T = unknown>(): () => T | undefined {
  const page = useContext(PageData)
  const current = useRouterRouteData<T>()
  const route = useRoute()
  if (page) return () => page.data as T | undefined

  // A Preview event may resume the page without replaying its provider.
  if (!route.match() && typeof document !== 'undefined') {
    const payload = readRoutePayload(document)
    if (payload) return () => payload.data as T | undefined
  }
  return current
}

interface FetchRouteDataOptions {
  routeId: string
  url: string
  dataEndpoint: string
}

async function fetchRouteData(options: FetchRouteDataOptions): Promise<unknown> {
  const requestUrl = `${options.dataEndpoint}/${encodeURIComponent(
    options.routeId,
  )}?url=${encodeURIComponent(options.url)}`
  const response = await fetch(requestUrl, {
    headers: {
      accept: 'application/json',
    },
  })

  const payload = (await response.json()) as {
    error?: string
    data?: unknown
  }

  if (!response.ok) {
    throw new Error(payload.error ?? `Failed to load route data (${response.status})`)
  }

  if (payload.error) {
    throw new Error(payload.error)
  }

  return payload.data
}

function normalizeInitialData(
  input?: Map<string, unknown> | Record<string, unknown>,
): Map<string, unknown> {
  if (!input) return new Map<string, unknown>()
  if (input instanceof Map) return input
  return new Map<string, unknown>(Object.entries(input))
}

function MissingRouteComponent(props: RouteComponentProps): FictNode {
  return jsx('pre', {
    children: `Route module missing default export for ${props.location.pathname}`,
  })
}

export function buildLocationHref(
  location: Pick<Location, 'pathname' | 'search' | 'hash'>,
): string {
  return `${location.pathname}${location.search}${location.hash}`
}
