import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Publish the scaffolder last so that both choices in a new app are installable.
const packages = ['kit', 'adapter-node', 'adapter-static', 'create-fict']
const [command, directory] = process.argv.slice(2)
assert.ok(command === 'pack' || command === 'publish')
const destination = resolve(directory)
const { RELEASE_TAG: tag } = process.env
assert.match(tag, /^v\d+\.\d+\.\d+$/)
const registry = 'https://registry.npmjs.org/'
const plan = []
for (const slug of packages) {
  const cwd = resolve('packages', slug)
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
  const { name, version } = manifest
  assert.equal(name, '@fictjs/' + slug)
  assert.equal('v' + version, tag, 'Unexpected package version for ' + name)
  assert.equal(manifest.repository.url, 'git+https://github.com/fictjs/kit.git')
  assert.equal(manifest.publishConfig.access, 'public')
  assert.ok(!manifest.private)

  if (command === 'pack') {
    mkdirSync(destination, { recursive: true })
    // pnpm resolves workspace ranges in the packaged manifest.
    execFileSync('pnpm', ['pack', '--pack-destination', destination], { cwd, stdio: 'inherit' })
  }
  const file = join(destination, 'fictjs-' + slug + '-' + version + '.tgz')
  const packed = JSON.parse(
    execFileSync('tar', ['-xOf', file, 'package/package.json'], { encoding: 'utf8' }),
  )
  assert.equal(packed.name, name)
  assert.equal(packed.version, version)
  assert.ok(!JSON.stringify(packed).includes('workspace:'))
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64')
  console.log(name + '@' + version, integrity)
  plan.push({ name, version, file, integrity })
}

if (command === 'publish') {
  assert.equal(process.env.GITHUB_REPOSITORY, 'fictjs/kit')
  assert.equal(process.env.GITHUB_EVENT_NAME, 'release')
  assert.equal(process.env.GITHUB_REF, 'refs/tags/' + tag)
  const pending = []
  for (const { name, file, version, integrity } of plan) {
    const response = await fetch(new URL(name.replace('/', '%2f'), registry))
    if (!response.ok) throw new Error('Could not check ' + name + ' (HTTP ' + response.status + ')')
    const metadata = await response.json()
    const latest = metadata['dist-tags'].latest
    if (latest && latest.localeCompare(version, 'en', { numeric: true }) > 0) {
      throw new Error('Refusing to replace ' + name + '@' + latest + ' with ' + version)
    }
    const published = metadata.versions[version]
    if (published) {
      // A rerun after a partial publish must never accept a different artifact.
      assert.equal(published.dist.integrity, integrity)
      console.log('Already published', name, version)
      continue
    }
    pending.push(file)
  }
  for (const file of pending) {
    execFileSync(
      'npm',
      [
        'publish',
        file,
        '--registry',
        registry,
        '--access',
        'public',
        '--provenance',
        '--tag',
        'latest',
      ],
      { stdio: 'inherit' },
    )
  }
}
