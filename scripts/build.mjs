import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = async (path) => (await readFile(resolve(root, path), 'utf8')).replaceAll('\r\n', '\n')

async function notices() {
  const packages = [
    'react',
    'react-dom',
    'scheduler',
    'lucide-react',
    'fflate',
    'gifenc',
    '@fontsource-variable/inter',
    '@fontsource-variable/manrope',
  ]
  return (
    await Promise.all(
      packages.map(async (name) => {
        const directory = 'node_modules/' + name
        const manifest = JSON.parse(await read(directory + '/package.json'))
        return `${name} ${manifest.version}\n\n${(await read(directory + (name === 'gifenc' ? '/LICENSE.md' : '/LICENSE'))).trim()}`
      }),
    )
  ).join('\n\n----\n\n')
}

/** Same build for file://, GitHub Pages and localhost. No service worker or server state. */
export async function buildApp() {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: ['src/main.tsx'],
    outdir: 'dist',
    bundle: true,
    target: ['es2022'],
    define: { 'process.env.NODE_ENV': '"production"' },
    minify: true,
    legalComments: 'inline',
    loader: {
      '.woff2': 'dataurl',
      '.webp': 'dataurl',
      '.webm': 'dataurl',
      '.srt': 'text',
      '.md': 'text',
      '.zip': 'dataurl',
    },
    format: 'iife',
    write: false,
    charset: 'utf8',
    logLevel: 'warning',
  })
  const js = outputFiles.find((file) => file.path.endsWith('.js')).text
  const css = outputFiles.find((file) => file.path.endsWith('.css')).text
  const html = (await read('src/shell.html'))
    .replace('/*FRAMECRUMB_CSS*/', () => css)
    .replace('/*FRAMECRUMB_JS*/', () => js.replaceAll(/<\/script/gi, '<\\/script'))
    .replace(
      '<!--NOTICES-->',
      () => '<!--\n' + 'Framecrumb · MIT\n' + awaitedNotices.replaceAll('--', '—') + '\n-->',
    )
  await mkdir(resolve(root, 'dist'), { recursive: true })
  await writeFile(resolve(root, 'dist/index.html'), html)
  console.log(`Built dist/index.html · ${(Buffer.byteLength(html) / 1024).toFixed(0)} KiB`)
}
const awaitedNotices = (await read('LICENSE')) + '\n\n' + (await notices())
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildApp()
