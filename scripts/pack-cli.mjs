import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { gzipSync } from 'fflate'
import { buildBrowser } from '../src/cli/renderer.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path) => readFile(join(root, path), 'utf8')
const defaultOutput = join(root, 'dist/release/framecrumb-cli.tgz')
const executable = 'bin/framecrumb.mjs'

// Only regular files with short, fixed ASCII names are needed here. Encode the
// ustar entries in memory so neither npm config, checkout permissions nor
// filesystem timestamps affect the package, even when building on Windows.
function tarEntry(name, source) {
  const data = Buffer.from(source.replaceAll('\r\n', '\n'))
  const header = Buffer.alloc(512)
  const octal = (offset, width, n) => header.write(n.toString(8).padStart(width - 1, '0'), offset, 'ascii')
  header.write('package/' + name, 0, 'ascii')
  octal(100, 8, name === executable ? 0o755 : 0o644)
  octal(108, 8, 0) // uid
  octal(116, 8, 0) // gid
  octal(124, 12, data.length)
  octal(136, 12, 0) // mtime
  header.fill(32, 148, 156)
  header.write('0', 156, 'ascii')
  header.write('ustar\0' + '00', 257, 'ascii')
  const sum = header.reduce((n, byte) => n + byte, 0)
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii')
  return [header, data, Buffer.alloc((512 - (data.length % 512)) % 512)]
}

async function notices(dependencies) {
  const blocks = []
  for (const name of ['fflate', 'gifenc', 'esbuild', 'playwright', 'pngjs']) {
    const dir = 'node_modules/' + name + '/'
    const { version } = JSON.parse(await read(dir + 'package.json'))
    if (dependencies[name] !== version)
      throw new Error('Unexpected version of ' + name + '. Run npm ci first.')
    const license = await read(dir + (['gifenc', 'esbuild'].includes(name) ? 'LICENSE.md' : 'LICENSE'))
    const notice = name === 'playwright' ? await read(dir + 'NOTICE') : ''
    blocks.push(name + ' ' + version + '\n\n' + notice + license.trim())
  }
  return blocks.join('\n\n----\n\n') + '\n'
}

function checkBundles(cli, browser, dependencies) {
  for (const file of Object.keys(cli.metafile.inputs)) {
    if (![executable, 'src/cli/files.mjs', 'src/cli/renderer.mjs'].includes(file))
      throw new Error('Review unexpected CLI input: ' + file)
  }
  for (const file of Object.keys(browser.metafile.inputs)) {
    if (!/^src\/.+\.ts$/.test(file) && !/^node_modules\/(fflate|gifenc)\//.test(file))
      throw new Error('Review dependency licensing before shipping: ' + file)
  }
  for (const bundle of [cli, browser]) {
    if (bundle.outputFiles.length !== 1) throw new Error('Expected exactly one JavaScript file per bundle.')
    for (const { path } of Object.values(bundle.metafile.outputs)[0].imports) {
      if (bundle === browser || (!path.startsWith('node:') && !Object.hasOwn(dependencies, path)))
        throw new Error('Unexpected runtime import: ' + path)
    }
  }
}

export async function packCli({ output = defaultOutput } = {}) {
  const path = resolve(output)
  if (!/\.(tgz|tar\.gz)$/.test(path)) throw new Error('Choose a .tgz or .tar.gz output file.')
  const pkg = JSON.parse(await read('package.json'))
  const dependencies = {
    fflate: pkg.dependencies.fflate,
    playwright: pkg.devDependencies.playwright,
    pngjs: pkg.devDependencies.pngjs,
  }
  const manifest = {
    name: 'framecrumb',
    version: pkg.version,
    private: true,
    type: 'module',
    description: 'Generate and check visual guides from Playwright traces, recordings or screenshots.',
    license: pkg.license,
    repository: pkg.repository,
    engines: pkg.engines,
    bin: { framecrumb: executable },
    exports: {
      './playwright': { types: './playwright.d.mts', default: './playwright.mjs' },
      './package.json': './package.json',
      './bin/framecrumb.mjs': './bin/framecrumb.mjs',
      './lib/browser.js': './lib/browser.js',
    },
    dependencies,
  }
  const [cli, browser, thirdParty, readme, license, capture, captureTypes, shell] = await Promise.all([
    build({
      absWorkingDir: root,
      entryPoints: [executable],
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      target: 'node22',
      define: { FRAMECRUMB_RELEASE: 'true' },
      minifySyntax: true,
      treeShaking: true,
      metafile: true,
      write: false,
      logLevel: 'silent',
    }),
    buildBrowser(),
    notices({ ...pkg.dependencies, ...pkg.devDependencies }),
    read('docs/install-cli.md'),
    read('LICENSE'),
    read('src/playwright/capture.mjs'),
    read('src/playwright/capture.d.mts'),
    read('src/cli/shell.html'),
  ])
  checkBundles(cli, browser, dependencies)
  const tar = Buffer.concat([
    ...tarEntry('package.json', JSON.stringify(manifest, null, 2) + '\n'),
    ...tarEntry(executable, cli.outputFiles[0].text),
    ...tarEntry('lib/browser.js', browser.outputFiles[0].text),
    ...tarEntry('lib/shell.html', shell),
    ...tarEntry('playwright.mjs', capture),
    ...tarEntry('playwright.d.mts', captureTypes),
    ...tarEntry('LICENSE', license),
    ...tarEntry('THIRD_PARTY_NOTICES.txt', thirdParty),
    ...tarEntry('README.md', readme),
    Buffer.alloc(1024),
  ])
  if (tar.includes(root) || tar.includes(root.replaceAll('\\', '/')))
    throw new Error('A checkout path leaked into the CLI package.')
  const archive = gzipSync(tar, { level: 9, mtime: 0 })
  const sha256 = createHash('sha256').update(archive).digest('hex')
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, archive, { flag: 'wx' })
    await rename(temp, path)
  } catch (error) {
    if (error.code !== 'EEXIST') await unlink(temp).catch(() => {})
    throw error
  }
  return { path, bytes: archive.byteLength, sha256 }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 3) throw new Error('Usage: node scripts/pack-cli.mjs [output.tgz]')
  const { path, bytes, sha256 } = await packCli({ output: process.argv[2] })
  console.log('Packed ' + path + ' (' + bytes + ' bytes)\nSHA-256 ' + sha256)
}
