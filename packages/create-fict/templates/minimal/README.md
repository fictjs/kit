# Fict Kit App

Use Node.js 22.18.0 or newer. This app uses Fict 0.40 and Vite 8.

```bash
npm install
npm run dev
```

Edit pages in `src/routes`. Run `npm run typecheck` to regenerate route declarations and check TypeScript.

```bash
npm run build
npm run preview
```

For the Node adapter, deploy the build and dependencies and run `node dist/index.js`. Set `ORIGIN` to the public origin behind a reverse proxy.

For the static adapter, deploy `dist/static` and use document links to prerendered pages. File hosts cannot serve Kit data, action or API requests.
