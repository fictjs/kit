import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'

import { parseSync, traverse } from '@babel/core'
import * as t from '@babel/types'

import {
  AUTOPREFIXER_VERSION_RANGE,
  ESLINT_CONFIG_SOURCE,
  ESLINT_JS_VERSION_RANGE,
  ESLINT_PRETTIER_VERSION_RANGE,
  ESLINT_VERSION_RANGE,
  PLAYWRIGHT_CONFIG_SOURCE,
  PLAYWRIGHT_TEST_SOURCE,
  PLAYWRIGHT_VERSION_RANGE,
  POSTCSS_CONFIG_SOURCE,
  POSTCSS_VERSION_RANGE,
  TAILWIND_CONFIG_SOURCE,
  TAILWIND_STYLES_SOURCE,
  TAILWIND_VERSION_RANGE,
  TEST_SOURCE,
  TYPESCRIPT_ESLINT_VERSION_RANGE,
  VITEST_CONFIG_SOURCE,
  VITEST_VERSION_RANGE,
} from '../../../shared/scaffold'

import { resolveConfigPath } from './config'

export type AddFeature =
  | 'adapter-node'
  | 'adapter-static'
  | 'eslint'
  | 'vitest'
  | 'tailwind'
  | 'playwright'

export interface AddFeaturesOptions {
  cwd?: string
  configFile?: string
  features: string[]
}

export interface AddFeaturesResult {
  cwd: string
  applied: AddFeature[]
  files: string[]
  preserved: string[]
}

const FEATURE_ALIASES: Record<string, AddFeature> = {
  node: 'adapter-node',
  'adapter-node': 'adapter-node',
  static: 'adapter-static',
  'adapter-static': 'adapter-static',
  eslint: 'eslint',
  vitest: 'vitest',
  tailwind: 'tailwind',
  playwright: 'playwright',
}

const ADAPTER_FEATURES: AddFeature[] = ['adapter-node', 'adapter-static']
const INTERNAL_ADAPTER_VERSION_RANGE = '^0.2.0'

export function listSupportedAddFeatures(): AddFeature[] {
  return ['adapter-node', 'adapter-static', 'eslint', 'vitest', 'tailwind', 'playwright']
}

export async function addFeatures(options: AddFeaturesOptions): Promise<AddFeaturesResult> {
  if (options.features.length === 0) {
    throw new Error('[fict-kit] No features provided. Try: fict-kit add tailwind vitest')
  }

  const cwd = path.resolve(options.cwd ?? process.cwd())
  const configFilePath = options.configFile
    ? path.resolve(cwd, options.configFile)
    : resolveConfigPath(cwd) ?? path.join(cwd, 'fict.config.ts')

  const resolvedFeatures = resolveAddFeatures(options.features)
  const files = new Set<string>()
  const packageJsonPath = path.join(cwd, 'package.json')
  const packageJson = await readPackageJson(packageJsonPath)

  const scripts = packageJson.scripts ?? {}
  const dependencies = packageJson.dependencies ?? {}
  const devDependencies = packageJson.devDependencies ?? {}

  const preserved = new Set<string>()
  async function scaffold(file: string, content: string) {
    // An existing config may use a different extension. Do not shadow it.
    if (file.includes('.config.')) {
      const stem = file.slice(0, file.lastIndexOf('.'))
      for (const ext of ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts']) {
        const candidate = stem + '.' + ext
        if (existsSync(path.join(cwd, candidate))) {
          preserved.add(candidate)
          return
        }
      }
    }

    const target = path.join(cwd, file)
    await fs.mkdir(path.dirname(target), { recursive: true })
    try {
      await fs.writeFile(target, content, { flag: 'wx' })
      files.add(file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      preserved.add(file)
    }
  }

  function addTool(name: string, version: string) {
    if (!dependencies[name]) devDependencies[name] ??= version
  }

  const adapterFeature = findAdapterFeature(resolvedFeatures)
  if (adapterFeature) {
    const adapter = adapterFeature === 'adapter-static' ? 'static' : 'node'
    const selected = '@fictjs/' + adapterFeature
    const previous = adapter === 'static' ? '@fictjs/adapter-node' : '@fictjs/adapter-static'
    const { changed, source } = await updateAdapterConfig(configFilePath, adapter)
    dependencies[selected] = INTERNAL_ADAPTER_VERSION_RANGE
    delete devDependencies[selected]
    if (!source.includes(previous)) {
      delete dependencies[previous]
      delete devDependencies[previous]
    }
    if (changed) files.add(path.relative(cwd, configFilePath))
  }

  if (resolvedFeatures.includes('eslint')) {
    scripts.lint ??= 'eslint .'
    addTool('eslint', ESLINT_VERSION_RANGE)
    addTool('@eslint/js', ESLINT_JS_VERSION_RANGE)
    addTool('typescript-eslint', TYPESCRIPT_ESLINT_VERSION_RANGE)
    addTool('eslint-config-prettier', ESLINT_PRETTIER_VERSION_RANGE)

    await scaffold('eslint.config.js', ESLINT_CONFIG_SOURCE)
  }

  if (resolvedFeatures.includes('vitest')) {
    scripts.test ??= 'vitest run'
    scripts['test:watch'] ??= 'vitest'
    addTool('vitest', VITEST_VERSION_RANGE)

    await scaffold('vitest.config.ts', VITEST_CONFIG_SOURCE)
    await scaffold('test/app.test.ts', TEST_SOURCE)
  }

  if (resolvedFeatures.includes('tailwind')) {
    addTool('tailwindcss', TAILWIND_VERSION_RANGE)
    addTool('postcss', POSTCSS_VERSION_RANGE)
    addTool('autoprefixer', AUTOPREFIXER_VERSION_RANGE)

    await scaffold('tailwind.config.ts', TAILWIND_CONFIG_SOURCE)
    await scaffold('postcss.config.cjs', POSTCSS_CONFIG_SOURCE)
    await scaffold('src/styles.css', TAILWIND_STYLES_SOURCE)
    if (await ensureStylesImport(path.join(cwd, 'src/entry-client.ts'))) {
      files.add('src/entry-client.ts')
    }
  }

  if (resolvedFeatures.includes('playwright')) {
    scripts['test:e2e'] ??= 'playwright test'
    addTool('@playwright/test', PLAYWRIGHT_VERSION_RANGE)

    await scaffold('playwright.config.ts', PLAYWRIGHT_CONFIG_SOURCE)
    await scaffold('e2e/app.spec.ts', PLAYWRIGHT_TEST_SOURCE)
  }

  packageJson.scripts = sortKeys(scripts)
  packageJson.dependencies = sortKeys(dependencies)
  packageJson.devDependencies = sortKeys(devDependencies)
  await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`)

  return {
    cwd,
    applied: resolvedFeatures,
    preserved: [...preserved].sort(),
    files: [...files].sort((left, right) => left.localeCompare(right)),
  }
}

function resolveAddFeatures(rawFeatures: string[]): AddFeature[] {
  const tokens = rawFeatures.flatMap(feature => feature.split(','))
  const resolved: AddFeature[] = []

  for (const token of tokens) {
    const normalized = token.trim().toLowerCase()
    if (!normalized) continue

    const feature = Object.hasOwn(FEATURE_ALIASES, normalized)
      ? FEATURE_ALIASES[normalized]
      : undefined
    if (!feature) {
      const supported = listSupportedAddFeatures().join(', ')
      throw new Error(`[fict-kit] Unknown add feature "${token}". Supported: ${supported}`)
    }

    if (!resolved.includes(feature)) {
      resolved.push(feature)
    }
  }

  const adapter = findAdapterFeature(resolved)
  if (!adapter) {
    return resolved
  }

  return [adapter, ...resolved.filter(item => !ADAPTER_FEATURES.includes(item))]
}

function findAdapterFeature(features: AddFeature[]): AddFeature | undefined {
  let adapter: AddFeature | undefined
  for (const feature of features) {
    if (ADAPTER_FEATURES.includes(feature)) {
      adapter = feature
    }
  }
  return adapter
}

async function updateAdapterConfig(configFilePath: string, adapter: 'node' | 'static') {
  if (!existsSync(configFilePath)) {
    const source = buildDefaultAdapterConfig(adapter)
    await writeFile(configFilePath, source)
    return { changed: true, source }
  }

  const source = await fs.readFile(configFilePath, 'utf8')
  const ast = parseConfigAst(source, configFilePath)
  const { config, property } = resolveAdapterProperty(ast, configFilePath)
  const adapterPackage = '@fictjs/adapter-' + adapter
  const declaration = ast.program.body.find(
    (node): node is t.ImportDeclaration =>
      t.isImportDeclaration(node) &&
      node.importKind !== 'type' &&
      node.source.value === adapterPackage,
  )
  const existing = declaration?.specifiers.find(specifier => t.isImportDefaultSpecifier(specifier))
  let name = existing?.local.name ?? (adapter === 'static' ? 'staticAdapter' : 'node')

  if (
    existing &&
    property &&
    t.isCallExpression(property.value) &&
    t.isIdentifier(property.value.callee, { name })
  ) {
    // Re-applying the same adapter must preserve the user's options.
    return { changed: false, source }
  }

  if (!existing) {
    traverse(ast, {
      Program({ scope }) {
        if (scope.hasBinding(name) || scope.hasGlobal(name)) {
          name = scope.generateUidIdentifier(name).name
        }
      },
    })
  }
  const call = name + '()'
  let next: string
  if (!property) {
    next = insertTopLevelAdapterProperty(source, config, call, configFilePath)
  } else {
    const { start, end } = property.value
    if (start == null || end == null) throw unsafeConfig(configFilePath)
    next = replaceRange(source, start, end, property.shorthand ? 'adapter: ' + call : call)
  }
  if (!existing) {
    next = `import ${name} from '${adapterPackage}'\n${next}`
  }
  next = normalizeTrailingNewline(removeUnusedAdapterImports(next, configFilePath))
  await writeFile(configFilePath, next)
  return { changed: true, source: next }
}

function buildDefaultAdapterConfig(adapter: 'node' | 'static'): string {
  if (adapter === 'static') {
    return `import staticAdapter from '@fictjs/adapter-static'\nimport { defineConfig } from '@fictjs/kit/config'\n\nexport default defineConfig({\n  appRoot: 'src',\n  routesDir: 'src/routes',\n  adapter: staticAdapter(),\n})\n`
  }

  return `import node from '@fictjs/adapter-node'\nimport { defineConfig } from '@fictjs/kit/config'\n\nexport default defineConfig({\n  appRoot: 'src',\n  routesDir: 'src/routes',\n  adapter: node(),\n})\n`
}

async function readPackageJson(packageJsonPath: string): Promise<{
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}> {
  if (!existsSync(packageJsonPath)) {
    throw new Error(`[fict-kit] package.json not found: ${packageJsonPath}`)
  }

  const source = await fs.readFile(packageJsonPath, 'utf8')
  return JSON.parse(source) as {
    scripts?: Record<string, string>
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  }
}

async function ensureStylesImport(filePath: string): Promise<boolean> {
  const line = "import './styles.css'\n"
  if (!existsSync(filePath)) {
    await writeFile(filePath, line + "import 'virtual:fict-kit/entry-client'\n")
    return true
  }

  const source = await fs.readFile(filePath, 'utf8')
  if (/^\s*import\s*['"]\.\/styles\.css['"]/m.test(source)) return false

  await writeFile(filePath, line + source)
  return true
}

async function writeFile(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, content)
}

function normalizeTrailingNewline(source: string): string {
  return source.endsWith('\n') ? source : `${source}\n`
}

function sortKeys<T extends Record<string, string>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b))) as T
}

function removeUnusedAdapterImports(source: string, configFilePath: string): string {
  const ast = parseConfigAst(source, configFilePath)
  const removableRanges: { start: number; end: number }[] = []

  traverse(ast, {
    Program(programPath) {
      for (const statementPath of programPath.get('body')) {
        if (!statementPath.isImportDeclaration()) continue
        const importSource = statementPath.node.source.value
        if (importSource !== '@fictjs/adapter-node' && importSource !== '@fictjs/adapter-static') {
          continue
        }

        const defaultSpecifier = statementPath.node.specifiers.find(specifier =>
          t.isImportDefaultSpecifier(specifier),
        )
        // A combined declaration may also import live named exports.
        if (!defaultSpecifier || statementPath.node.specifiers.length !== 1) continue
        const binding = statementPath.scope.getBinding(defaultSpecifier.local.name)
        if (!binding?.referenced) {
          const start = statementPath.node.start
          const end = statementPath.node.end
          if (start != null && end != null) {
            removableRanges.push({ start, end })
          }
        }
      }
      programPath.stop()
    },
  })

  if (removableRanges.length === 0) {
    return source
  }

  return removeSourceRanges(source, removableRanges)
}

function unsafeConfig(file: string): Error {
  return new Error(
    `[fict-kit] Could not safely update ${file}. Please set adapter manually in your config.`,
  )
}

function resolveAdapterProperty(ast: t.File, configFilePath: string) {
  const exported = ast.program.body.find(node => t.isExportDefaultDeclaration(node))?.declaration
  if (!t.isCallExpression(exported) || !t.isIdentifier(exported.callee)) {
    throw unsafeConfig(configFilePath)
  }
  const callee = exported.callee.name
  const isKitConfig = ast.program.body.some(
    node =>
      t.isImportDeclaration(node) &&
      ['@fictjs/kit/config', '@fictjs/kit'].includes(node.source.value) &&
      node.specifiers.some(
        specifier =>
          t.isImportSpecifier(specifier) &&
          t.isIdentifier(specifier.imported, { name: 'defineConfig' }) &&
          specifier.local.name === callee,
      ),
  )
  const config = exported.arguments[0]
  if (!isKitConfig || !t.isObjectExpression(config)) throw unsafeConfig(configFilePath)

  // Do not guess which property wins when other keys can override the adapter.
  let found: t.ObjectProperty | undefined
  for (const property of config.properties) {
    if (t.isSpreadElement(property) || property.computed) throw unsafeConfig(configFilePath)
    if (
      t.isIdentifier(property.key, { name: 'adapter' }) ||
      t.isStringLiteral(property.key, { value: 'adapter' })
    ) {
      if (found || !t.isObjectProperty(property)) throw unsafeConfig(configFilePath)
      found = property
    }
  }
  return { config, property: found }
}

function parseConfigAst(source: string, configFilePath: string): t.File {
  const ast = parseSync(source, {
    sourceType: 'module',
    babelrc: false,
    configFile: false,
    filename: configFilePath,
    parserOpts: {
      plugins: ['typescript'],
    },
  })

  if (!ast) {
    throw new Error(
      `[fict-kit] Could not safely update ${configFilePath}. Please set adapter manually in your config.`,
    )
  }

  return ast
}

function insertTopLevelAdapterProperty(
  source: string,
  objectExpression: t.ObjectExpression,
  adapterCall: string,
  configFilePath: string,
): string {
  const objectStart = objectExpression.start
  if (objectStart == null) {
    throw new Error(
      `[fict-kit] Could not safely update ${configFilePath}. Please set adapter manually in your config.`,
    )
  }

  const insertPos = objectStart + 1
  const firstProperty = objectExpression.properties[0]
  if (!firstProperty) {
    return `${source.slice(0, insertPos)}\n  adapter: ${adapterCall},\n${source.slice(insertPos)}`
  }

  const firstStart = firstProperty.start
  if (firstStart == null) {
    throw new Error(
      `[fict-kit] Could not safely update ${configFilePath}. Please set adapter manually in your config.`,
    )
  }

  const lineStart = source.lastIndexOf('\n', firstStart) + 1
  const indent = source.slice(lineStart, firstStart) || '  '
  if (lineStart > insertPos) {
    return `${source.slice(0, insertPos)}\n${indent}adapter: ${adapterCall},${source.slice(
      insertPos,
    )}`
  }

  return `${source.slice(0, insertPos)} adapter: ${adapterCall},${source.slice(insertPos)}`
}

function replaceRange(source: string, start: number, end: number, value: string): string {
  return `${source.slice(0, start)}${value}${source.slice(end)}`
}

function removeSourceRanges(source: string, ranges: { start: number; end: number }[]): string {
  const sorted = [...ranges].sort((left, right) => right.start - left.start)
  let next = source

  for (const range of sorted) {
    let end = range.end
    if (next[end] === '\r' && next[end + 1] === '\n') {
      end += 2
    } else if (next[end] === '\n') {
      end += 1
    }

    next = `${next.slice(0, range.start)}${next.slice(end)}`
  }

  return next
}
