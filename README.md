# Fict Kit

[![CI](https://github.com/fictjs/kit/actions/workflows/ci.yml/badge.svg)](https://github.com/fictjs/kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@fictjs/kit.svg)](https://www.npmjs.com/package/@fictjs/kit)
![license](https://img.shields.io/npm/l/@fictjs/kit)

Fict Kit builds [Fict](https://github.com/fictjs/fict) apps with Vite, file-based routes, server rendering and deployment adapters.

Kit 0.2 requires Node.js 22.18.0 or newer, Fict 0.40, and Vite `^7.3.8` or `^8.4.6`. New projects use Vite 8.

## Features

- **File-based routing** -- Pages map to files in `src/routes/` with dynamic params, optional params, and catch-all segments
- **Server-side rendering** -- Render the matched route and its data on the server, then hydrate the page in the browser
- **Preview resumability** -- Opt into snapshots and lazy event handlers for SSR-only applications
- **Data loading** -- Co-located `load()` functions for server-side data fetching, automatically available to components
- **API routes** -- Export HTTP method handlers (`GET`, `POST`, etc.) directly from route files
- **Actions** -- Form submissions and mutations via `action()` exports with redirect support
- **Server hooks** -- Middleware-style `handle()` and `handleError()` hooks via `hooks.server.ts`
- **Automatic tree-shaking** -- Server-only code (`load`, `action`, HTTP methods) is stripped from client bundles at build time
- **Typed routes** -- Generated TypeScript declarations for route IDs, params, and a typed `href()` helper
- **Deployment adapters** -- Build for Node.js servers or static hosting with a single config change
- **CLI tooling** -- `dev`, `build`, `preview`, `sync`, `inspect`, `doctor`, and `add` commands
- **Vite 7 and 8** -- Use the Kit CLI or integrate the Vite plugin directly

## Quick Start

### Create a New Project

```bash
# npm
npm exec --yes --package=@fictjs/create-fict@latest -- create-fict my-app --yes

# pnpm
pnpm dlx @fictjs/create-fict@latest my-app

# Scaffold with options
pnpm dlx @fictjs/create-fict@latest my-app --adapter node --tailwind --vitest
```

After creating the app, run `cd my-app`, `npm install` and `npm run dev`.

### Upgrade an existing project

Update Kit, the adapter and all Fict peers in one install. For a 0.1 Node project, keep your existing lockfile and run the following commands in the app directory.

```bash
npm pkg set \
  'dependencies.@fictjs/kit=^0.2.0' \
  'dependencies.@fictjs/adapter-node=^0.2.0' \
  'dependencies.fict=^0.40.0' \
  'dependencies.@fictjs/router=^0.40.0' \
  'dependencies.@fictjs/runtime=^0.40.0' \
  'dependencies.@fictjs/ssr=^0.40.0' \
  'devDependencies.@fictjs/vite-plugin=^0.40.0' \
  'devDependencies.vite=^7.3.8' \
  'devDependencies.@types/node=^22.20.8'
npm install --strict-peer-deps
npx fict-kit sync
npx fict-kit build
npx fict-kit doctor
```

Use `@fictjs/adapter-static` for a static project. If the project already uses Vite 8, use `vite@^8.4.6`. Include `.fict/generated` in `tsconfig.json` for generated types. Review the [rendering defaults](#rendering-and-preview-resumability) before enabling Preview.

## Project Structure

```
my-app/
  fict.config.ts          # Kit configuration
  index.html              # HTML shell
  src/
    entry-client.ts       # Client entry (imports virtual module)
    hooks.server.ts       # Server hooks (optional)
    routes/
      index.tsx           # → /
      about.tsx           # → /about
      users/
        [id].tsx          # → /users/:id
        [[lang]].tsx      # → /users/:lang? (optional param)
      blog/
        [...slug].tsx     # → /blog/*slug (catch-all)
```

Files starting with `_` or `.` are ignored by the router.

## Configuration

```ts
// fict.config.ts
import node from '@fictjs/adapter-node'
import { defineConfig } from '@fictjs/kit/config'

export default defineConfig({
  appRoot: 'src',
  routesDir: 'src/routes',
  adapter: node(),
  ssr: {
    enabled: true,
    stream: false,
    resumable: false,
})
```

The Kit CLI configures Vite automatically. When running Vite directly, register the plugin in `vite.config.ts`.

```ts
// vite.config.ts
import { fictKit } from '@fictjs/kit/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [fictKit()],
})
```

## Routing

### Pages

Every file in `src/routes/` becomes a route. The component is the default export:

```tsx
// src/routes/about.tsx
export default function AboutPage() {
  return <h1>About</h1>
}
```

### Dynamic Routes

| File Pattern         | URL Pattern    | Example Match         |
| -------------------- | -------------- | --------------------- |
| `users/[id].tsx`     | `/users/:id`   | `/users/42`           |
| `docs/[[lang]].tsx`  | `/docs/:lang?` | `/docs` or `/docs/en` |
| `blog/[...slug].tsx` | `/blog/*slug`  | `/blog/2026/hello`    |

### Data Loading

Export a `load()` function to fetch data on the server. Access it in the component with `useRouteData()`:

```tsx
// src/routes/index.tsx
import { useRouteData } from '@fictjs/kit/router'

export async function load() {
  const posts = await db.posts.findMany()
  return { posts }
}

export default function HomePage() {
  const data = useRouteData<Awaited<ReturnType<typeof load>>>()

  return (
    <ul>
      {data()?.posts.map(post => (
        <li key={post.id}>{post.title}</li>
      ))}
    </ul>
  )
}
```

Return JSON-compatible data from `load()`. Kit embeds it in the page for hydration, so only return data the browser should receive. Kit removes server-only exports and their unused dependencies from client bundles. Keep intentional side-effect imports browser-safe.

### Route Parameters

Dynamic segments are passed to `load()` via `event.params`:

```tsx
// src/routes/users/[id].tsx
import { useRouteData } from '@fictjs/kit/router'

export async function load(event: { params: Record<string, string | undefined> }) {
  const user = await db.users.findById(event.params.id)
  return { user }
}

export default function UserPage() {
  const data = useRouteData<Awaited<ReturnType<typeof load>>>()
  return <h1>User {data()?.user?.name}</h1>
}
```

### API Routes

Export HTTP method handlers to create API endpoints:

```tsx
// src/routes/api/users.ts
export async function GET(event) {
  const users = await db.users.findMany()
  return Response.json(users)
}

export async function POST(event) {
  const body = await event.request.json()
  const user = await db.users.create(body)
  return Response.json(user, { status: 201 })
}
```

### Actions

Submit mutations to the matching route with `?__fict_action=1`, for example `<form method="post" action="/todos?__fict_action=1">`. The action endpoint accepts POST, PUT, PATCH and DELETE.

```tsx
import { redirect } from '@fictjs/kit/server'

export async function action(event) {
  const formData = await event.request.formData()
  await db.todos.create({ title: formData.get('title') })
  return redirect(303, '/todos')
}
```

### Route Metadata

Control per-route behavior with the `route` export:

```tsx
export const route = {
  ssr: true, // Set false for a client-only page
  prerender: true, // Prerender at build time
  cache: { maxAge: 120 }, // Cache-Control header (seconds)
}
```

## Server Hooks

Create `src/hooks.server.ts` to add middleware and error handling:

```ts
import type { RequestEvent } from '@fictjs/kit/server'

export async function handle(event: RequestEvent, resolve: () => Promise<Response>) {
  // Run before route handling
  const start = performance.now()

  const response = await resolve()

  // Run after route handling
  console.log(`${event.request.method} ${event.url.pathname} - ${performance.now() - start}ms`)
  return response
}

export function handleError(error: unknown, event: RequestEvent) {
  console.error(`Unhandled error on ${event.url.pathname}:`, error)
}
```

## Rendering and Preview resumability

By default, Kit renders on the server and hydrates the existing DOM. A route with `ssr: false` mounts in the browser and fetches its data from the Kit server.

> **Preview** requires SSR snapshots. When a route disables SSR or uses dynamic route metadata, the CLI warns and selects standard hydration for the whole application. Restart the dev server after changing this setting. For direct Vite integration, only use `fictKit({ resumable: true })` when every page supports SSR.

To opt in with the Kit CLI, update `fict.config.ts`.

```ts
export default defineConfig({
  ssr: { resumable: true },
  resumability: {
    events: ['click', 'input', 'change', 'submit'],
    prefetch: {
      visibility: true, // Prefetch handlers when elements become visible
      visibilityMargin: '200px',
      hover: true, // Prefetch on hover
      hoverDelay: 50, // ms before prefetch on hover
    },
  },
})
```

## CLI

```bash
fict-kit dev           # Start the dev server (route edits reload the page)
fict-kit build         # Build for production (client + server bundles)
fict-kit preview       # Preview production build locally
fict-kit sync          # Generate type declarations for routes and virtual modules
fict-kit inspect       # Print resolved config, routes, and diagnostics as JSON
fict-kit doctor        # Run environment and build diagnostics
fict-kit add <feature> # Add features to an existing project
```

### `fict-kit dev`

```bash
fict-kit dev [--config <path>] [--host] [--port <number>] [--open]
```

### `fict-kit build`

```bash
fict-kit build [--config <path>]
```

Outputs client assets to `dist/client/` and server bundle to `dist/server/`. If an adapter is configured, it runs the adapter to produce deployable output.

### `fict-kit add`

```bash
fict-kit add tailwind vitest playwright
```

Supported features: `adapter-node`, `adapter-static`, `eslint`, `vitest`, `tailwind`, `playwright`

Existing tool configurations, scripts, styles and test files are preserved. Review files listed by `add` and run your package manager's install command. Switching adapters updates the exported `defineConfig` call. Review the routes when switching to a static deployment.

## Adapters

### Node Adapter

Produces a standalone Node.js HTTP server:

```bash
npm install @fictjs/adapter-node
```

```ts
// fict.config.ts
import node from '@fictjs/adapter-node'
import { defineConfig } from '@fictjs/kit/config'

export default defineConfig({
  adapter: node({
    outFile: 'index.js', // relative to the Kit output directory
    host: '0.0.0.0', // default
    port: 3000, // default
  }),
})
```

```bash
fict-kit build
node dist/index.js
```

Deploy `dist/client`, `dist/server` and the Node entry together with the app dependencies. Behind a reverse proxy, set `ORIGIN` to the public origin, for example `https://app.example.com`.

### Static Adapter

Generates static HTML with optional prerendering:

```bash
npm install @fictjs/adapter-static
```

```ts
// fict.config.ts
import static_ from '@fictjs/adapter-static'
import { defineConfig } from '@fictjs/kit/config'

export default defineConfig({
  adapter: static_({
    outDir: 'static', // relative to the Kit output directory
    fallback: '404.html', // default
    prerender: true, // default
  }),
})
```

Deploy the contents of `dist/static`. Link to generated pages with `<a href="/about/">`. A file host cannot run Kit's data, action or API endpoints. Dynamic paths need a server or separately generated pages.

## Type Generation

Run `fict-kit sync` to generate TypeScript declarations in `.fict/generated/`:

- **`routes.d.ts`** -- `RouteId` union type and `RouteParamsMap` for typed params
- **`links.d.ts`** -- Typed `href()` function for building route URLs
- **`virtual-modules.d.ts`** -- Module declarations for virtual imports
- **`env.d.ts`** -- `ImportMetaEnv` with `PUBLIC_*` environment variables

## Packages

| Package                                             | Description                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| [`@fictjs/kit`](packages/kit)                       | Core framework -- CLI, Vite plugin, router, server handler, client runtime |
| [`@fictjs/adapter-node`](packages/adapter-node)     | Node.js deployment adapter                                                 |
| [`@fictjs/adapter-static`](packages/adapter-static) | Static site generation adapter                                             |
| [`@fictjs/create-fict`](packages/create-fict)       | Project scaffolder                                                         |

## Releasing

The public packages share a release tag. Run `pnpm version-packages`, align the adapter peer and generated template ranges, and run the checks below. Publishing a stable GitHub release tagged `vX.Y.Z` runs `release.yml`. It checks each package version and publishes the packed Kit, adapters and scaffolder in that order. A retry checks the integrity of previously published archives before continuing.

## Contributing

### Prerequisites

- Node.js >= 22.18.0
- pnpm >= 9

### Setup

```bash
git clone https://github.com/fictjs/kit.git
cd kit
pnpm install
```

### Development

```bash
pnpm dev              # Watch mode for all packages
pnpm build            # Build all packages
pnpm test             # Run all tests
pnpm lint             # Lint
pnpm typecheck        # Type check
```

### Commit Convention

```bash
# Format: type(scope): message
feat(kit): add streaming SSR support
fix(adapter-node): handle graceful shutdown
```

## License

[MIT](LICENSE)
