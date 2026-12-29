# @fictjs/adapter-static

[![CI](https://github.com/fictjs/kit/actions/workflows/ci.yml/badge.svg)](https://github.com/fictjs/kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@fictjs/adapter-static.svg)](https://www.npmjs.com/package/@fictjs/adapter-static)
![license](https://img.shields.io/npm/l/@fictjs/adapter-static)

Static site generation adapter for [Fict Kit](https://github.com/fictjs/kit). Copies client assets to a static output directory, prerenders static routes, and generates a fallback page for SPA navigation.

## Installation

Use with `@fictjs/kit@^0.2.0`, Fict 0.40 and Node.js 22.18.0 or newer.

```bash
npm install @fictjs/adapter-static
# or
pnpm add @fictjs/adapter-static
```

## Usage

```ts
// fict.config.ts
import staticAdapter from '@fictjs/adapter-static'
import { defineConfig } from '@fictjs/kit/config'

export default defineConfig({
  adapter: staticAdapter(),
})
```

Build and deploy:

```bash
fict-kit build
# Deploy dist/static/ to any static hosting provider
```

## Options

```ts
staticAdapter({
  outDir: 'static', // Relative to Kit outDir, normally dist/
  fallback: '404.html', // Fallback HTML file name (default: '404.html')
  prerender: true, // Prerender static routes (default: true)
  serverEntry: undefined, // Custom server entry path (auto-detected by default)
})
```

## Prerendering

When `prerender` is enabled (the default), the adapter automatically prerenders all static routes -- routes without dynamic parameters (`:id`), optional parameters (`:lang?`), or catch-all segments (`*slug`).

You can opt individual routes out of prerendering:

```tsx
// src/routes/dashboard.tsx
export const route = {
  prerender: false,
}
```

## What It Produces

```
dist/static/
  index.html          # Prerendered home page
  about/
    index.html        # Prerendered /about
  404.html            # Fallback for client-side routing
  assets/             # Vite-built static assets (JS, CSS, images)
  .fict-adapter-static.json  # Build metadata
```

## Deployment

The output directory can be deployed to any static hosting provider:

- Netlify, Vercel, Cloudflare Pages
- GitHub Pages
- AWS S3 + CloudFront
- nginx, Apache, or any file server

Use normal document links such as `<a href="/about/">` for generated pages. A static host has no Kit server for `/_fict/data`, actions or API requests. Configure the fallback for unknown URLs if your app can render them entirely on the client.

Builds skip API-only routes and stop if a selected page cannot be prerendered. The adapter stages the new site and replaces an existing nonempty output directory only if it contains Kit's `.fict-adapter-static.json` marker.

## License

[MIT](../../LICENSE)
