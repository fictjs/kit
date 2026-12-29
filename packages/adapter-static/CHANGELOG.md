# @fictjs/adapter-static

## 0.2.0

### Minor Changes

- Use Kit 0.2 with Fict 0.40 on Node 22.18.0 or newer.
- Stage the site before replacing existing output. Reject unrelated output directories and fail the build on prerender errors.
- Skip API-only routes, preserve the fallback shell and preview the configured output directory.
