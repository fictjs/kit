import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { collectDoctorReport, formatDoctorReport, isSupportedNodeVersion } from '../src/doctor'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs.length = 0
})

describe('doctor report', () => {
  it('checks the native compiler Node minimum including the minor version', () => {
    expect(isSupportedNodeVersion('20.20.0')).toBe(false)
    expect(isSupportedNodeVersion('22.17.9')).toBe(false)
    expect(isSupportedNodeVersion('22.18.0')).toBe(true)
    expect(isSupportedNodeVersion('24.0.0')).toBe(true)
  })

  it('warns when routes/build artifacts are missing', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-doctor-'))
    dirs.push(root)

    await fs.writeFile(
      path.join(root, 'package.json'),
      JSON.stringify(
        {
          name: 'test-app',
          private: true,
          dependencies: {
            '@fictjs/kit': '^0.2.0',
            fict: '^0.40.0',
          },
        },
        null,
        2,
      ),
    )

    const report = await collectDoctorReport({ cwd: root })

    expect(getCheck(report, 'routes_count')?.status).toBe('warn')
    expect(getCheck(report, 'out_dir')?.status).toBe('warn')
    expect(getCheck(report, 'client_dir')?.status).toBe('warn')

    const output = formatDoctorReport(report)
    expect(output).toContain('[fict-kit] doctor report')
    expect(output).toContain('summary:')
  })

  it('reports route and build outputs when present', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fict-kit-doctor-'))
    dirs.push(root)

    await writeFixture(root, {
      'package.json': JSON.stringify(
        {
          name: 'test-app',
          private: true,
          dependencies: {
            '@fictjs/kit': '^0.2.0',
            fict: '^0.40.0',
          },
        },
        null,
        2,
      ),
      'src/routes/index.tsx': 'export default function Page() { return null }',
      'dist/client/.vite/manifest.json': '{}',
      'dist/client/index.html': '<main></main>',
      'dist/server/entry.js': '',
    })

    const report = await collectDoctorReport({ cwd: root })

    expect(getCheck(report, 'routes_count')?.status).toBe('ok')
    expect(getCheck(report, 'out_dir')?.status).toBe('ok')
    expect(getCheck(report, 'client_dir')?.status).toBe('ok')
    expect(getCheck(report, 'server_dir')?.status).toBe('ok')
    expect(getCheck(report, 'manifest_file')?.status).toBe('ok')
    expect(getCheck(report, 'adapter_entry')?.status).toBe('ok')
  })
})

function getCheck(
  report: Awaited<ReturnType<typeof collectDoctorReport>>,
  id: string,
): { id: string; status: string } | undefined {
  return report.checks.find(check => check.id === id)
}

async function writeFixture(root: string, files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([relative, content]) => {
      const absolute = path.join(root, relative)
      await fs.mkdir(path.dirname(absolute), { recursive: true })
      await fs.writeFile(absolute, content)
    }),
  )
}
