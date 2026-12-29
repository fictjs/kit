# @fictjs/kit

## 0.2.0

### Minor Changes

- Upgrade to Fict 0.40.0. Use Node 22.18.0 or newer and Vite `^7.3.8` or `^8.4.6`. Update Kit and the chosen adapter together and keep the Fict packages on the same 0.40 line.
- Render and hydrate matched routes by default. Set `ssr.resumable` to `true` for Preview. The CLI falls back to standard hydration for mixed SSR and client-only routes.
- Compile route modules in both environments. Remove server-only exports and their dependencies from client bundles.
- Check request methods, action targets and missing pages. Preserve same-origin request credentials and multiple response cookies.
- Keep existing tool configuration and use the configured adapter output for preview and diagnostics.

### Patch Changes

- Fix Vite virtual module resolution so SSR builds can reliably resolve
  `virtual:fict-kit/entry-server` when ids are normalized with rooted prefixes.
