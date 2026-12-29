import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Both the CLI and contract suites import the published entry points. Build once
// before starting workers so tsup never cleans dist while a fixture is using it.
export default function setup() {
  execFileSync(
    'pnpm',
    ['--filter', '@fictjs/adapter-node...', '--filter', '@fictjs/adapter-static...', 'build'],
    { cwd: fileURLToPath(new URL('../../../', import.meta.url)), stdio: 'inherit' },
  )
}
