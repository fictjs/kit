# @fictjs/create-fict

[![CI](https://github.com/fictjs/kit/actions/workflows/ci.yml/badge.svg)](https://github.com/fictjs/kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@fictjs/create-fict.svg)](https://www.npmjs.com/package/@fictjs/create-fict)
![license](https://img.shields.io/npm/l/@fictjs/create-fict)

Scaffolder for [Fict Kit](https://github.com/fictjs/kit) projects. Creates a new Fict Kit application with file-based routing, SSR, and your choice of tooling.

## Usage

Use Node.js 22.18.0 or newer. The starter includes Kit 0.2, Fict 0.40 and Vite 8.

```bash
# npm
npm exec --yes --package=@fictjs/create-fict@latest -- create-fict my-app --yes

# pnpm
pnpm dlx @fictjs/create-fict@latest my-app

# npx
npx @fictjs/create-fict@latest my-app
```

Without flags, the CLI runs interactively, prompting you to select an adapter, ESLint, Vitest, Tailwind CSS, and Playwright.

## Options

```bash
create-fict [dir] [options]

Options:
  --template <name>     Template name (default: minimal)
  --adapter <adapter>   Deployment adapter: node or static (default: node)
  --eslint              Include ESLint config (default: true)
  --no-eslint           Exclude ESLint config
  --vitest              Include Vitest setup (default: true)
  --no-vitest           Exclude Vitest setup
  --tailwind            Include Tailwind CSS setup (default: false)
  --playwright          Include Playwright e2e setup (default: false)
  --force               Overwrite target directory if it exists
  --yes                 Use defaults and preserve non-empty directories
```

`--yes` skips prompts and stops if the target is nonempty. Only use `--force` if you intend to delete its contents. The CLI refuses to delete the working directory, its ancestors or the template directory.

## Examples

```bash
# Quick start with all defaults (node adapter, eslint, vitest)
pnpm dlx @fictjs/create-fict@latest my-app --yes

# Static site with Tailwind
pnpm dlx @fictjs/create-fict@latest my-blog --adapter static --tailwind --yes

# Disable Vitest in non-interactive mode
pnpm dlx @fictjs/create-fict@latest my-app --no-vitest --yes

# Full setup with all tooling
pnpm dlx @fictjs/create-fict@latest my-app --tailwind --playwright --yes
```

## Generated Project Structure

```
my-app/
  fict.config.ts          # Kit configuration with adapter
  index.html              # HTML shell
  tsconfig.json           # TypeScript config
  package.json            # Dependencies and scripts
  src/
    entry-client.ts       # Client entry point
    routes/
      index.tsx           # Home page with data loading
      about.tsx           # About page
      users/
        [id].tsx          # Dynamic route with params (Node only)
  eslint.config.js        # (if --eslint)
  vitest.config.ts        # (if --vitest)
  test/
    app.test.ts           # (if --vitest)
  tailwind.config.ts      # (if --tailwind)
  postcss.config.cjs      # (if --tailwind)
  src/styles.css          # (if --tailwind)
  playwright.config.ts    # (if --playwright)
  e2e/
    app.spec.ts           # (if --playwright)
```

The static starter links directly to `/about/` so file hosts can serve the generated HTML without a data endpoint.

## Scripts

The generated project includes:

```bash
pnpm dev       # Start the development server
pnpm typecheck # Generate declarations and check TypeScript
pnpm build     # Build for production
pnpm preview   # Preview production build
pnpm sync      # Generate route type declarations
pnpm inspect   # Print config and diagnostics
pnpm lint      # Lint with ESLint (if enabled)
pnpm test      # Run tests with Vitest (if enabled)
pnpm test:e2e  # Run e2e tests with Playwright (if enabled)
```

## Programmatic API

```ts
import { scaffoldProject } from '@fictjs/create-fict'

const result = await scaffoldProject('/path/to/my-app', {
  adapter: 'node',
  eslint: true,
  vitest: true,
  tailwind: false,
  playwright: false,
})
```

## License

[MIT](../../LICENSE)
