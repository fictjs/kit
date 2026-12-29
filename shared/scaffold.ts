export const ESLINT_VERSION_RANGE = '^10.17.0'
export const ESLINT_JS_VERSION_RANGE = '^10.0.1'
export const TYPESCRIPT_ESLINT_VERSION_RANGE = '^8.79.0'
export const ESLINT_PRETTIER_VERSION_RANGE = '^10.2.0'
export const VITEST_VERSION_RANGE = '^5.1.2'
export const TAILWIND_VERSION_RANGE = '^3.4.19'
export const POSTCSS_VERSION_RANGE = '^8.5.35'
export const AUTOPREFIXER_VERSION_RANGE = '^10.7.1'
export const PLAYWRIGHT_VERSION_RANGE = '^1.66.1'

export const ESLINT_CONFIG_SOURCE = `import eslint from '@eslint/js'
import { defineConfig } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import tseslint from 'typescript-eslint'

export default defineConfig(
  {
    ignores: ['dist/**', '.fict/**', 'node_modules/**', 'playwright-report/**', 'test-results/**'],
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { globals: { module: 'readonly', require: 'readonly' } },
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
)
`

export const VITEST_CONFIG_SOURCE = `import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
})
`

export const TEST_SOURCE = `import { describe, expect, it } from 'vitest'

import { loadConfig } from '@fictjs/kit/config'

describe('app', () => {
  it('loads the route configuration', async () => {
    const config = await loadConfig()
    expect(config.routesDir).toBeTruthy()
  })
})
`

export const TAILWIND_CONFIG_SOURCE = `import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],
  theme: {
    extend: {},
  },
  plugins: [],
}

export default config
`

export const POSTCSS_CONFIG_SOURCE = `module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}
`

export const TAILWIND_STYLES_SOURCE = `@tailwind base;
@tailwind components;
@tailwind utilities;
`

export const PLAYWRIGHT_CONFIG_SOURCE = `import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
  },
  webServer: {
    command: 'fict-kit dev --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
  },
})
`

export const PLAYWRIGHT_TEST_SOURCE = `import { expect, test } from '@playwright/test'

test('home page renders', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Fict Kit' })).toBeVisible()
})
`
