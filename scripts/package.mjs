import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { buildApp } from './build.mjs'
import { packCli } from './pack-cli.mjs'
import { buildFirstGuide } from './first-guide.mjs'
import { buildLesson } from './learn.mjs'
import { buildWordLesson } from './word-lesson.mjs'
import { buildZoomLesson } from './zoom-lesson.mjs'
import { buildFlashLesson } from './flash-lesson.mjs'
import { buildVideoLesson } from './video-lesson.mjs'
import { buildBugReports } from './bug-report.mjs'
import { buildTraceLesson } from './trace-lesson.mjs'
import { buildMotionLesson } from './motion-lesson.mjs'
import { buildReviewLesson } from './review-lesson.mjs'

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

await buildLesson(site('learn'))
await buildFirstGuide({ app: release('Framecrumb.html'), outDir: site('examples') })

// The public comparisons must be reproducible with the documented CLI.
for (const [locale, suffix, title] of [
  ['en', '', 'Launch checklist'],
  ['zh', '.zh', '发布清单'],
]) {
  const base = 'examples/review' + suffix
  execFileSync(
    process.execPath,
    [
      'bin/framecrumb.mjs',
      'examples/compare/after.png',
      '--before',
      'examples/compare/before.png',
      '--title',
      title,
      '--locale',
      locale,
      '--report',
      site(base + '.html'),
      '--report',
      site(base + '.png'),
      '--force',
    ],
    { cwd: root, windowsHide: true, timeout: 90000 },
  )
  const doc = await readFile(site(base + '.html'), 'utf8')
  assert.doesNotMatch(doc, /<script\b|<link\b|src="https?:/i)
  assert.ok(doc.includes('<h1>' + title + '</h1>'))
  assert.equal((await readFile(site(base + '.png'))).readUInt32BE(0), 0x89504e47)
}

await buildReviewLesson(site('pull-request'))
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
  await save(/^Download example Clickable guide /, 'postcard.html')
  const sheet = await save(/^Download example Step sheet /, 'steps.png')
  assert.equal(sheet.readUInt32BE(0), 0x89504e47)
  const gif = await save(/^Download example Animated GIF /, 'postcard.gif')
  assert.equal(gif.subarray(0, 3).toString(), 'GIF')
  const zip = unzipSync(await save(/^Download example Markdown /, 'postcard.zip'))
  assert.ok(zip['README.md'] && zip['images/step-04.png'])
  assert.equal(Object.keys(zip).length, 5)
  await lookup(page, '中文').click()
  await save(/^下载示例文件 交互指南 /, 'postcard.zh.html')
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
  for (const lesson of ['index.html', 'zh.html']) {
    await page.goto(url(site('learn/' + lesson)))
    const result = page.frameLocator('iframe')
    const headings = []
    for (let i = 0; i < 5; i++) {
      const step = result.locator('section:visible')
      headings.push(await step.locator('h2').innerText())
      if (i < 4) await step.locator('.pin').click()
    }
    assert.equal(new Set(headings).size, 5)
    await page.locator('[data-panel=before]').click()
    assert.ok(await page.locator('video').isVisible())
    await page.locator('[data-panel=after]').click()
    assert.equal(await result.locator('section:visible h2').innerText(), headings.at(-1))
  }
  await buildBugReports(page, release('Framecrumb.html'), site('bug-report'))
  await buildFlashLesson(page, release('Framecrumb.html'), site('find-flash'))
  await buildWordLesson(page, release('Framecrumb.html'), site('word'))
  await buildZoomLesson(page, release('Framecrumb.html'), site('zoom'))
  await buildVideoLesson(page, site('playwright-video'))
  await buildTraceLesson(page, site('playwright'), release('Framecrumb.html'))
  await buildMotionLesson(page, site('readme-svg'))
  for (const [lang, lesson] of [
    ['en', 'index.html'],
    ['zh', 'zh.html'],
  ]) {
    await page.goto(url(site('playwright/' + lesson)))
    const movie = page.locator('#movie')
    await movie.evaluate((img) => img.decode())
    assert.match(await movie.getAttribute('src'), /\.gif$/)
    await page.locator('#motion').click()
    await movie.evaluate((img) => img.decode())
    assert.match(await movie.getAttribute('src'), /\.png$/)
    assert.equal(await page.locator('.capture-test a[download]').count(), 2)
    const snapshot = page.locator('.capture-link img')
    await snapshot.scrollIntoViewIfNeeded()
    await snapshot.evaluate((img) => img.decode())
    assert.equal(await snapshot.evaluate((img) => img.naturalWidth), 1080)
    await page.locator('a.cta').click()
    await page.locator('.step-row').last().waitFor()
    assert.equal(await page.locator('.step-row').count(), 4)
    assert.equal(await page.locator('.hotspot.static').count(), 1)
    assert.equal(await page.locator('html').getAttribute('lang'), lang === 'en' ? 'en' : 'zh-CN')
  }
  assert.deepEqual(unexpected, [])
  const noScript = await browser.newContext({ offline: true, javaScriptEnabled: false })
  noScript.on('request', (req) => {
    if (/^https?:/i.test(req.url())) unexpected.push(req.url().slice(0, 140))
  })
  const review = await noScript.newPage()
  for (const suffix of ['', '.zh']) {
    await review.goto(url(site('playwright/' + (suffix ? 'zh.html' : 'index.html'))))
    assert.equal(await review.locator('#movie').evaluate((img) => img.naturalWidth), 800)
    assert.equal(await review.locator('ol li').count(), 4)
    assert.equal(await review.locator('noscript a').getAttribute('href'), 'demo' + suffix + '.gif')
    await review.goto(url(site('bug-report/' + (suffix ? 'zh.html' : 'index.html'))))
    await review.locator('.print img').waitFor()
    assert.equal(await review.locator('.print img').evaluate((img) => img.naturalWidth), 1664)
    assert.match(await review.locator('details pre').textContent(), /00:01\.250/)
    await review.locator('summary').click()
    assert.ok(await review.locator('details pre').isVisible())
    await review.locator('a[href^="../find-flash/"]').click()
    assert.ok(review.url().endsWith('/find-flash/' + (suffix ? 'zh.html' : 'index.html')))
    const stills = review.locator('.answer img')
    assert.equal(await stills.count(), 2)
    assert.deepEqual(
      await stills.evaluateAll(async (images) =>
        Promise.all(
          images.map(async (image) => {
            await image.decode()
            return image.naturalWidth
          }),
        ),
      ),
      [1664, 1664],
    )
    assert.equal(await review.locator('video').evaluate((video) => video.videoWidth), 1024)
    assert.match(await review.locator('.cta').getAttribute('href'), /demo=flash$/)
    const paste = review.locator('#paste img')
    assert.equal(await paste.getAttribute('src'), 'paste' + suffix + '.gif')
    await review.locator('#paste summary').click()
    await paste.scrollIntoViewIfNeeded()
    assert.deepEqual(
      await paste.evaluate(async (image) => {
        await image.decode()
        return [image.naturalWidth, image.naturalHeight]
      }),
      [960, 784],
    )
    await review.goto(url(site('word/' + (suffix ? 'zh.html' : 'index.html'))))
    assert.equal(await review.locator('script').count(), 0)
    assert.equal(
      await review.locator('.actions a[download]').getAttribute('href'),
      'checklist' + suffix + '.docx',
    )
    assert.match(await review.locator('.cta').getAttribute('href'), /demo=outline$/)
    const choices = review.getByRole('radio')
    assert.equal(await choices.count(), 4)
    for (let n = 1; n <= 4; n++) {
      if (n > 1) await choices.nth(n - 2).press('ArrowRight')
      assert.ok(await choices.nth(n - 1).isChecked())
      const preview = review.locator('article:visible img')
      assert.equal(await preview.count(), 1)
      assert.equal(await preview.getAttribute('src'), 'step-0' + n + '.png')
      assert.equal(await preview.evaluate((img) => img.naturalWidth), 800)
    }
    await review.goto(url(site('zoom/' + (suffix ? 'zh.html' : 'index.html'))))
    assert.equal(await review.locator('script').count(), 0)
    assert.equal(await review.locator('details.player').count(), 2)
    for (const name of ['status', 'checklist']) {
      const player = review
        .locator('.player')
        .filter({ has: review.locator('img[src="' + name + suffix + '.gif"]') })
      const still = player.locator('.still')
      const movie = player.locator('.movie')
      assert.ok(await still.isVisible())
      assert.ok(await movie.isHidden())
      await player.locator('summary').press('Enter')
      await movie.scrollIntoViewIfNeeded()
      assert.ok(await movie.isVisible())
      assert.ok(await still.isHidden())
      assert.equal(
        await movie.evaluate(async (img) => {
          await img.decode()
          return img.naturalWidth
        }),
        800,
      )
      await player.locator('summary').press('Space')
      assert.ok(await still.isVisible())
      assert.ok(await movie.isHidden())
    }
    await review.goto(url(site('pull-request/' + (suffix ? 'zh.html' : 'index.html'))))
    assert.equal(await review.locator('a[href="at-720px.html"]').count(), 1)
    const sample = review.locator('.actual-report')
    assert.equal(await sample.getByRole('radio').count(), 2)
    assert.equal(await sample.locator('.region').count(), 2)
    const before = await sample.locator('img').first().boundingBox()
    await sample.getByRole('radio').last().check()
    const close = await sample.locator('img').first().boundingBox()
    assert.ok(close.width > before.width * 2)
    await review.locator('.quiet').click()
    assert.ok(review.url().endsWith('/examples/review' + suffix + '.html'))
    assert.equal(await review.locator('article img').count(), 2)
    assert.ok(
      await review
        .locator('article img')
        .evaluateAll((images) => images.every((image) => image.naturalWidth && image.naturalHeight)),
    )
    const boxes = review.locator('.region')
    assert.equal(await boxes.count(), 2)
    assert.ok(await boxes.first().isVisible())
    const full = await boxes.last().boundingBox()
    await review.getByRole('radio').last().check()
    assert.ok((await boxes.last().boundingBox()).width > full.width * 2)
    await review.locator('input[type=checkbox]').uncheck()
    assert.ok(await boxes.first().isHidden())
  }
  assert.deepEqual(unexpected, [])
} finally {
  await browser.close()
}

// Do not deploy stale development files or anything placed alongside a build.
async function verify(folder, allowlist, directories = []) {
  const names = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink(), 'Unexpected symbolic link ' + entry.name)
    assert.equal(
      entry.isDirectory(),
      directories.includes(entry.name),
      'Unexpected directory or file ' + entry.name,
    )
    names.push(entry.name)
  }
  assert.deepEqual(
    names.sort(),
    [...allowlist, ...directories].sort(),
    'Unexpected files in ' + folder + '. Start from a clean build folder.',
  )
}
await verify(site('examples'), [
  'first-guide.html',
  'first-guide.zh.html',
  'postcard.html',
  'postcard.zh.html',
  'postcard.gif',
  'review.html',
  'review.zh.html',
  'review.png',
  'review.zh.png',
  'steps.png',
  'postcard.zip',
])
await verify(site('learn'), [
  'index.html',
  'zh.html',
  'guide.html',
  'guide.zh.html',
  'sample.webm',
  'sample.vtt',
  'sample.zh.vtt',
  'steps.json',
])
await verify(site('bug-report'), [
  'index.html',
  'zh.html',
  'frames.png',
  'frames.zh.png',
  'reset.webm',
  'report.zip',
  'report.zh.zip',
])
await verify(site('find-flash'), [
  'index.html',
  'zh.html',
  'inbox.webm',
  'poster.png',
  'badge.png',
  'badge.zh.png',
  'status.png',
  'status.zh.png',
  'paste.gif',
  'paste.zh.gif',
])
await verify(site('word'), [
  'index.html',
  'zh.html',
  'checklist.docx',
  'checklist.zh.docx',
  'step-01.png',
  'step-02.png',
  'step-03.png',
  'step-04.png',
])
await verify(site('zoom'), [
  'index.html',
  'zh.html',
  'status.png',
  'status.zh.png',
  'status.gif',
  'status.zh.gif',
  'checklist.png',
  'checklist.zh.png',
  'checklist.gif',
  'checklist.zh.gif',
])
await verify(site('playwright-video'), [
  'index.html',
  'zh.html',
  'early.webm',
  'ready.webm',
  'early-68.png',
  'early-69.png',
  'early-75.png',
  'ready-104.png',
  'ready-105.png',
  'ready-111.png',
  'frames.png',
  'frames.zh.png',
])
await verify(site('pull-request'), ['index.html', 'zh.html', 'before.png', 'after.png', 'at-720px.html'])
assert.equal(
  createHash('sha256')
    .update(await readFile(site('pull-request/at-720px.html')))
    .digest('hex'),
  '322c0fe6a8504728445ba339acc098bee20d6cb02094f04c6c8c9368dd7d87f7',
  'The published copy must match the HTML retrieved from PR #1.',
)
await verify(site('readme-svg'), [
  'index.html',
  'zh.html',
  'results.json',
  'results.zh.json',
  'demo.svg',
  'demo.zh.svg',
  'demo.gif',
  'demo.zh.gif',
  'limit-1mb.gif',
  'limit-1mb.zh.gif',
  'cuts.svg',
  'cuts.zh.svg',
  'cuts.gif',
  'cuts.zh.gif',
])
await verify(site('playwright'), [
  'index.html',
  'zh.html',
  'checklist.zip',
  'steps.json',
  'steps.zh.json',
  'guide.html',
  'guide.zh.html',
  'demo.gif',
  'demo.zh.gif',
  'poster.png',
  'poster.zh.png',
  'compact.gif',
  'compact.zh.gif',
  'export.crumb',
  'export.zh.crumb',
  'export.gif',
  'export.zh.gif',
  'export.html',
  'export.zh.html',
  'export.png',
  'export.zh.png',
])
const base = 'https://mokeleke.github.io/framecrumb/'
const pages = [
  '',
  'learn/',
  'learn/zh.html',
  'bug-report/',
  'bug-report/zh.html',
  'find-flash/',
  'find-flash/zh.html',
  'playwright/',
  'playwright/zh.html',
  'playwright-video/',
  'playwright-video/zh.html',
  'pull-request/',
  'pull-request/zh.html',
  'readme-svg/',
  'readme-svg/zh.html',
  'word/',
  'word/zh.html',
  'zoom/',
  'zoom/zh.html',
]
for (const path of pages) {
  const doc = await readFile(site(path.endsWith('.html') ? path : path + 'index.html'), 'utf8')
  assert.ok(
    doc.includes('<link rel="canonical" href="' + base + path + '">'),
    'Check canonical link for ' + path,
  )
}
await writeFile(
  site('sitemap.xml'),
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map((path) => '  <url><loc>' + base + path + '</loc></url>'),
    '</urlset>',
    '',
  ].join('\n'),
)
await verify(
  site(''),
  ['index.html', 'social.png', 'sitemap.xml'],
  [
    'bug-report',
    'examples',
    'find-flash',
    'learn',
    'playwright',
    'playwright-video',
    'pull-request',
    'readme-svg',
    'word',
    'zoom',
  ],
)
await verify(release(''), ['Framecrumb.html', 'framecrumb-cli.tgz', 'SHA256SUMS'])
assert.deepEqual(await readFile(site('index.html')), await readFile(release('Framecrumb.html')))
console.log(
  'Verified the editor tours, recording and trace lessons, script-free comparisons and zoom examples, interactive guides, Word, GIF, SVG, PNG and Markdown offline.',
)
console.log(sum.trim())
