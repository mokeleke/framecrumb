import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const root = fileURLToPath(new URL('../', import.meta.url))
const packer = new URL('../scripts/pack-cli.mjs', import.meta.url).href
type Packed = { path: string; bytes: number; sha256: string }
const { packCli } = (await import(packer)) as { packCli: (options: { output: string }) => Promise<Packed> }

// Read the small, fixed ustar subset independently of the packer. No files from
// the archive are extracted or executed by the unit suite.
function inspect(archive: Buffer) {
  assert.equal(archive.readUInt32LE(4), 0, 'gzip timestamp')
  const tar = gunzipSync(archive)
  const files = new Map<string, string>()
  let offset = 0
  while (offset < tar.length - 1024) {
    const header = Buffer.from(tar.subarray(offset, offset + 512))
    const octal = (at: number, width: number) => parseInt(header.toString('ascii', at, at + width), 8)
    const name = header.toString('ascii', 0, header.indexOf(0))
    assert.equal(header.toString('ascii', 257, 263), 'ustar\0')
    assert.equal(header[156], 48, 'only regular files')
    assert.equal(octal(100, 8), name === 'package/bin/framecrumb.mjs' ? 0o755 : 0o644)
    for (const [at, width] of [
      [108, 8],
      [116, 8],
      [136, 12],
    ])
      assert.equal(octal(at, width), 0)
    const size = octal(124, 12)
    const checksum = octal(148, 8)
    header.fill(32, 148, 156)
    assert.equal(
      header.reduce((sum, byte) => sum + byte, 0),
      checksum,
      name,
    )
    assert.ok(size > 0 && size < 1024 * 1024)
    assert.ok(!files.has(name))
    offset += 512
    files.set(name, tar.toString('utf8', offset, offset + size))
    offset += Math.ceil(size / 512) * 512
  }
  assert.deepEqual(tar.subarray(offset), Buffer.alloc(1024))
  return files
}

test('release CLI is reproducible, executable and independent of checkout paths and build dependencies', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'framecrumb cli package-'))
  const paths = [join(dir, 'first.tgz'), join(dir, 'second.tgz')]
  t.after(async () => {
    await Promise.all(
      paths.map((path) =>
        unlink(path).catch((error) => {
          if (error.code !== 'ENOENT') throw error
        }),
      ),
    )
    await rmdir(dir)
  })
  const results = await Promise.all(paths.map((output) => packCli({ output })))
  const [archive, other] = await Promise.all(paths.map((path) => readFile(path)))
  assert.deepEqual(archive, other)
  const sha256 = createHash('sha256').update(archive).digest('hex')
  assert.deepEqual(
    results,
    paths.map((path) => ({ path, bytes: archive.length, sha256 })),
  )
  const files = inspect(archive)
  assert.deepEqual([...files.keys()].sort(), [
    'package/LICENSE',
    'package/README.md',
    'package/THIRD_PARTY_NOTICES.txt',
    'package/bin/framecrumb.mjs',
    'package/lib/browser.js',
    'package/lib/shell.html',
    'package/package.json',
    'package/playwright.d.mts',
    'package/playwright.mjs',
  ])
  for (const source of files.values()) {
    assert.ok(!source.includes(root) && !source.includes(root.replaceAll('\\', '/')))
    assert.doesNotMatch(source, /file:\/\/\/|[A-Za-z]:[\\/]Users[\\/]|\/Users\/[^/]+\/|\/home\/[^/]+\//)
  }
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const release = JSON.parse(files.get('package/package.json')!)
  assert.deepEqual(release.bin, { framecrumb: 'bin/framecrumb.mjs' })
  assert.deepEqual(release.dependencies, {
    fflate: pkg.dependencies.fflate,
    playwright: pkg.devDependencies.playwright,
    pngjs: pkg.devDependencies.pngjs,
  })
  assert.deepEqual(release.exports['./playwright'], {
    types: './playwright.d.mts',
    default: './playwright.mjs',
  })
  assert.match(files.get('package/playwright.mjs')!, /export function createGuide/)
  assert.match(files.get('package/playwright.d.mts')!, /export function createGuide/)
  assert.equal(release.version, pkg.version)
  assert.equal(release.name, 'framecrumb')
  assert.equal(release.private, true)
  assert.equal(release.scripts, undefined)
  assert.equal(release.devDependencies, undefined)
  const cli = files.get('package/bin/framecrumb.mjs')!
  assert.ok(cli.startsWith('#!/usr/bin/env node\n'))
  assert.match(cli, /lib\/browser\.js/)
  assert.doesNotMatch(cli, /esbuild|browser\.ts|sourceMappingURL/)
  assert.match(files.get('package/lib/browser.js')!, /FramecrumbCLI/)
  const shell = files.get('package/lib/shell.html')!
  assert.match(shell, /default-src 'none'/)
  assert.doesNotMatch(shell, /<script|https?:/i)
  assert.match(files.get('package/LICENSE')!, /MIT License/)
  for (const name of ['fflate', 'gifenc', 'esbuild', 'playwright', 'pngjs'])
    assert.ok(files.get('package/THIRD_PARTY_NOTICES.txt')!.includes(name + ' '))
  assert.ok(
    files
      .get('package/README.md')!
      .includes('playwright@' + release.dependencies.playwright + ' install --only-shell chromium'),
  )
  await assert.rejects(packCli({ output: join(dir, 'package.json') }), /Choose a .tgz/)
})
