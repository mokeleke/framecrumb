import { chromium } from 'playwright'
import { mkdir, mkdtemp, stat, writeFile } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { checkExport } from './walkthrough.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const app = resolve(root, 'dist/index.html')
const cli = resolve(root, 'bin/framecrumb.mjs')
const locale = process.argv[2] ?? 'en'
if (!['en', 'zh'].includes(locale) || process.argv.length > 3)
  throw new Error('Usage: node examples/capture/run.mjs [en|zh]')
if (!(await stat(app).catch(() => null))) throw new Error('Run npm run build first.')
await mkdir(join(root, '.local'), { recursive: true })
const dir = await mkdtemp(join(root, '.local/capture-'))
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 1080, height: 760 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  })
  const { tour, file } = await checkExport(page, pathToFileURL(app).href, locale)
  await tour.save(join(dir, 'tour.crumb'))
  await writeFile(join(dir, 'checklist.gif'), file, { flag: 'wx' })
  console.log('Checked a real GIF download:', file.length, 'bytes')
} finally {
  await browser.close()
}

const render = [
  cli,
  'tour.crumb',
  '--locale',
  locale,
  '--zoom',
  '--max-gif-mb',
  '3',
  '--width',
  '800',
  '--delay',
  '1600',
  '-o',
  'tour.gif',
  '-o',
  'tour.html',
]
for (const args of [render, [...render, '--check']]) {
  const { stdout } = await promisify(execFile)(process.execPath, args, { cwd: dir, windowsHide: true })
  process.stdout.write(stdout)
}
console.log(relative(process.cwd(), dir))
