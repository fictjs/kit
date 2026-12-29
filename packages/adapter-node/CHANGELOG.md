# @fictjs/adapter-node

## 0.2.0

### Minor Changes

- Use Kit 0.2 with Fict 0.40 on Node 22.18.0 or newer.
- Preserve cookies and request origins through the Node server. Set `ORIGIN` to the public origin behind a reverse proxy.
- Serve assets asynchronously, protect the client root and redirect requests for the HTML shell to the rendered home page.
- Use the configured entry for `preview`, `inspect` and `doctor`.
