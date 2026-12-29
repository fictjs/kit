import { promises as fs } from 'node:fs'

import * as t from '@babel/types'

import type { ResolvedFictKitConfig } from '../../config'

import { assertNoRouteErrors, scanRoutes } from './scan'

// A Preview handler is compiled to a QRL that needs an SSR snapshot. Treat
// dynamic metadata conservatively without running application code at build time.
export function supportsPreview(program: t.Program): boolean {
  for (const node of program.body) {
    if (t.isExportAllDeclaration(node) && node.exportKind !== 'type') return false
    if (!t.isExportNamedDeclaration(node) || node.exportKind === 'type') continue
    if (
      node.specifiers.some(
        ({ exported }) =>
          t.isIdentifier(exported, { name: 'route' }) ||
          t.isStringLiteral(exported, { value: 'route' }),
      )
    )
      return false
    const declaration = node.declaration
    if (!declaration || !t.getOuterBindingIdentifiers(declaration).route) continue
    if (!t.isVariableDeclaration(declaration, { kind: 'const' })) return false
    const route = declaration.declarations.find(d => t.isIdentifier(d.id, { name: 'route' }))
    let value = route?.init
    while (t.isTSAsExpression(value) || t.isTSSatisfiesExpression(value)) value = value.expression
    if (!t.isObjectExpression(value)) return false
    for (const property of value.properties) {
      if (t.isSpreadElement(property) || property.computed) return false
      if (
        t.isIdentifier(property.key, { name: 'ssr' }) ||
        t.isStringLiteral(property.key, { value: 'ssr' })
      ) {
        if (!t.isObjectProperty(property) || !t.isBooleanLiteral(property.value, { value: true }))
          return false
      }
    }
  }
  return true
}

export async function selectRenderMode(config: ResolvedFictKitConfig) {
  if (!config.ssr.resumable) return config
  const { parseAsync } = await import('@babel/core')
  const { routes, diagnostics } = await scanRoutes({ routesDir: config.routesDir })
  assertNoRouteErrors(diagnostics)
  for (const { file } of routes) {
    const ast = await parseAsync(await fs.readFile(file, 'utf8'), {
      filename: file,
      parserOpts: { plugins: ['jsx', 'typescript'] },
      babelrc: false,
      configFile: false,
    })
    if (ast && supportsPreview(ast.program)) continue
    console.warn(
      '[fict-kit] Preview requires SSR on every page. Using standard hydration for this app because ' +
        file +
        ' disables SSR or has dynamic route metadata.',
    )
    return { ...config, ssr: { ...config.ssr, resumable: false } }
  }
  return config
}
