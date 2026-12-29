import type { NodePath, PluginObj } from '@babel/core'
import * as t from '@babel/types'
import type { Plugin } from 'vite'

import { supportsPreview } from '../routes/preview'

const serverExports = new Set([
  'load',
  'action',
  'GET',
  'POST',
  'PUT',
  'DELETE',
  'PATCH',
  'HEAD',
  'OPTIONS',
])

function stripRouteExports(program: NodePath<t.Program>): void {
  const serverBindings = new Set<string>()
  const originallyUnused = new Set(
    Object.values(program.scope.bindings)
      .filter(binding => !binding.referenced)
      .map(binding => binding.identifier.name),
  )

  for (const statement of program.get('body')) {
    if (statement.isExportAllDeclaration()) {
      // A wildcard cannot export the page default and may expose server handlers.
      statement.remove()
      continue
    }
    if (!statement.isExportNamedDeclaration()) continue

    const { declaration, source, specifiers } = statement.node
    if (!declaration) {
      statement.node.specifiers = specifiers.filter(specifier => {
        const name = t.isIdentifier(specifier.exported)
          ? specifier.exported.name
          : specifier.exported.value
        if (!source && t.isExportSpecifier(specifier) && serverExports.has(name)) {
          serverBindings.add(specifier.local.name)
        }
        return name === 'route' || name === 'default'
      })
      if (!statement.node.specifiers.length) statement.remove()
      continue
    }

    const names = Object.keys(t.getOuterBindingIdentifiers(declaration))
    for (const name of names) {
      if (serverExports.has(name)) serverBindings.add(name)
    }
    // A helper may be used by both the page and a loader. Remove its export,
    // then decide whether to retain its declaration from the live references.
    if (names.includes('route')) {
      statement.replaceWithMultiple([
        declaration,
        t.exportNamedDeclaration(null, [
          t.exportSpecifier(t.identifier('route'), t.identifier('route')),
        ]),
      ])
    } else {
      statement.replaceWith(declaration)
    }
  }

  program.scope.crawl()
  const bindings = Object.values(program.scope.bindings)
  const declarations = new Set(bindings.map(binding => binding.path))
  const dependencies = new Map<NodePath, Set<NodePath>>()
  const live = new Set<NodePath>()

  for (const binding of bindings) {
    if (originallyUnused.has(binding.identifier.name)) live.add(binding.path)
    for (const ref of binding.referencePaths) {
      if (ref.findParent(parent => parent.isTSType())) continue
      const owner = ref.findParent(parent => declarations.has(parent))
      if (!owner) {
        live.add(binding.path)
        continue
      }
      const deps = dependencies.get(owner) ?? new Set<NodePath>()
      deps.add(binding.path)
      dependencies.set(owner, deps)
    }
  }

  // Set iteration also visits newly-added dependencies, including cycles.
  for (const path of live) {
    for (const dependency of dependencies.get(path) ?? []) live.add(dependency)
  }
  for (const name of serverBindings) {
    const binding = program.scope.bindings[name]
    if (binding && live.has(binding.path)) {
      throw binding.path.buildCodeFrameError(
        `[fict-kit] Client route depends on server export "${name}".`,
      )
    }
  }

  for (const path of declarations) {
    if (live.has(path) || path.removed) continue
    const parent = path.parentPath
    if (parent?.isImportDeclaration() && parent.node.specifiers.length === 1) parent.remove()
    else path.remove()
  }
}

const treeShakeTransform: PluginObj = { visitor: { Program: stripRouteExports } }

const previewTransform: PluginObj = {
  visitor: {
    Program(program) {
      if (!supportsPreview(program.node)) {
        throw program.buildCodeFrameError(
          '[fict-kit] Preview requires SSR on every page. Disable resumable or restart fict-kit to select standard hydration.',
        )
      }
      stripRouteExports(program)
    },
  },
}

export async function transformClientRoute(code: string, filename: string, resumable = false) {
  const babel = await import('@babel/core')
  const result = await babel.transformAsync(code, {
    plugins: [resumable ? previewTransform : treeShakeTransform],
    parserOpts: { plugins: ['jsx', 'typescript'] },
    filename,
    sourceMaps: true,
    configFile: false,
    babelrc: false,
  })
  if (result?.code == null) return
  return { code: result.code, map: result.map ?? null }
}

// Keep canonical IDs so Fict compiles the result in Vite's client graph.
export function kitTreeShake(routeFiles: ReadonlySet<string>, resumable = false): Plugin {
  return {
    name: 'fict-kit:tree-shake',
    enforce: 'pre',
    async transform(code, id, options) {
      if (options?.ssr) return
      const [filename, query] = id.split('?')
      if (!filename || !routeFiles.has(filename)) return
      if (
        query &&
        [...new URLSearchParams(query).keys()].some(key => !['import', 't', 'v'].includes(key))
      ) {
        return
      }
      return transformClientRoute(code, filename, resumable)
    },
  }
}
