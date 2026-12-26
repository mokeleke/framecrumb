import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { buildApp } from './build.mjs'
import { packCli } from './pack-cli.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = (path) => resolve(root, 'dist', path)
const app = dist('index.html')
const site = (path) => dist('site/' + path)
const release = (path) => dist('release/' + path)
const url = (path) => pathToFileURL(path).href
const lookup = (page, name) => page.getByRole('button', { name, exact: true })

await buildApp()
await mkdir(site('examples'), { recursive: true })
await mkdir(release(''), { recursive: true })
const bytes = await readFile(app)
const checksum = createHash('sha256').update(bytes).digest('hex')
const cli = await packCli({ output: release('framecrumb-cli.tgz') })
const sum = checksum + '  Framecrumb.html\n' + cli.sha256 + '  framecrumb-cli.tgz\n'
await Promise.all([
  copyFile(app, release('Framecrumb.html')),
  writeFile(release('SHA256SUMS'), sum),
  copyFile(app, site('index.html')),
  copyFile(resolve(root, 'docs/assets/social.png'), site('social.png')),
])

const browser = await chromium.launch()
try {
  const context = await browser.newContext({ locale: 'en-US', offline: true, acceptDownloads: true })
  const unexpected = []
  context.on('request', (request) => {
    if (/^https?:/i.test(request.url())) unexpected.push(request.url().slice(0, 140))
  })
  const page = await context.newPage()
  page.on('pageerror', (err) => unexpected.push(err.message))
  async function save(label, name) {
    const [download] = await Promise.all([page.waitForEvent('download'), lookup(page, label).click()])
    const path = site('examples/' + name)
    await download.saveAs(path)
    return readFile(path)
  }
  // Build public examples by downloading the release app's own exports.
  // The network is disabled. No external files, credentials or test traces are read.
  await page.goto(url(release('Framecrumb.html')) + '?lang=en')
  await page.locator('.demo-screen img').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await save('Download example: Clickable guide', 'postcard.html')
  const sheet = await save('Download example: Step sheet', 'steps.png')
  assert.equal(sheet.readUInt32BE(0), 0x89504e47)
  const gif = await save('Download example: Animated GIF', 'postcard.gif')
  assert.equal(gif.subarray(0, 3).toString(), 'GIF')
  const zip = unzipSync(await save('Download example: Markdown', 'postcard.zip'))
  assert.ok(zip['README.md'] && zip['images/step-04.png'])
  assert.equal(Object.keys(zip).length, 5)
  await lookup(page, '中文').click()
  await save('下载示例文件 · 交互指南', 'postcard.zh.html')
  for (const [name, first, second] of [
    ['postcard.html', 'Choose the twilight palette', 'Turn on the postmark'],
    ['postcard.zh.html', '选择暮色配色', '打开邮戳'],
  ]) {
    await page.goto(url(site('examples/' + name)))
    await page.getByRole('heading', { name: first, exact: true }).waitFor()
    await page.locator('section:visible .pin').click()
    await page.getByRole('heading', { name: second, exact: true }).waitFor()
    assert.ok(page.url().endsWith('#step-2'))
  }
  assert.deepEqual(unexpected, [])
} finally {
  await browser.close()
}

// Do not deploy stale development files or anything placed alongside a build.
async function verify(folder, allowlist) {
  const names = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink(), 'Unexpected symbolic link ' + entry.name)
    if (entry.isDirectory()) assert.equal(entry.name, 'examples')
    names.push(entry.name)
  }
  assert.deepEqual(
    names.sort(),
    allowlist.sort(),
    'Unexpected files in ' + folder + '. Start from a clean build folder.',
  )
}
await verify(site('examples'), [
  'postcard.html',
  'postcard.zh.html',
  'postcard.gif',
  'steps.png',
  'postcard.zip',
])
await verify(site(''), ['index.html', 'social.png', 'examples'])
await verify(release(''), ['Framecrumb.html', 'framecrumb-cli.tgz', 'SHA256SUMS'])
assert.deepEqual(await readFile(site('index.html')), await readFile(release('Framecrumb.html')))
console.log('Verified both interactive examples, GIF, PNG and Markdown offline.')
console.log(sum.trim())
