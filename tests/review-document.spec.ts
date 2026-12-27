import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { reviewDocument } from '../src/review/document'
import type { ReviewItem, ReviewReport, ReviewShot } from '../src/review/types'
import { REPOSITORY } from '../src/types'

test.use({ javaScriptEnabled: false, offline: true, trace: 'off' })

const base: ReviewReport = {
  title: 'Launch checklist',
  locale: 'en',
  credit: true,
  beforeCount: 3,
  afterCount: 3,
  unchangedCount: 1,
  documentChanged: false,
  items: [],
}

async function open(page: Page, info: TestInfo, report: ReviewReport, name = 'review') {
  const html = reviewDocument(report)
  const file = info.outputPath(name + '.html')
  await writeFile(file, html)
  await page.goto(pathToFileURL(file).href)
  await expect(page.locator('html')).toHaveAttribute('lang', report.locale === 'zh' ? 'zh-CN' : 'en')
  return html
}

// Use real browser screenshots with a visible edit at the same coordinates
// as the supplied change box. The document receives flattened pixels only.
async function shot(
  page: Page,
  index: number,
  updated = false,
  width = 640,
  height = 400,
): Promise<ReviewShot> {
  await page.setViewportSize({ width, height })
  await page.setContent(`<style>body{background:#faf8f2}button{position:absolute;left:25%;top:50%;
    width:30%;height:10%;color:white;border:none;background:${updated ? '#347255' : '#325796'}}</style>
    <h1>Checklist</h1><button>${updated ? 'Saved' : 'Save'}</button>`)
  const src = 'data:image/png;base64,' + (await page.screenshot()).toString('base64')
  return { index, src, width, height }
}

function pair(before: ReviewShot, after: ReviewShot): ReviewItem {
  return {
    title: 'Save the task',
    before,
    after,
    reasons: ['visual', 'instructions'],
    masked: false,
    regions: [{ x: 0.25, y: 0.5, w: 0.3, h: 0.1 }],
  }
}

test('offline report jumps and toggles overlays without scripts, with honest one-sided changes', async ({
  page,
}, info) => {
  const before = await shot(page, 1)
  const after = await shot(page, 1, true)
  const item = pair(before, after)
  const requests: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith('file:')) requests.push(request.url())
  })
  await page.setViewportSize({ width: 1340, height: 840 })
  const html = await open(page, info, {
    ...base,
    items: [
      item,
      {
        title: 'Add an avatar',
        after: { ...after, index: 2 },
        reasons: ['added'],
        regions: [],
        masked: false,
      },
      {
        title: 'Check the old box',
        before: { ...before, index: 2 },
        reasons: ['removed'],
        regions: [],
        masked: true,
      },
    ],
  })
  expect(html).not.toMatch(/<script|javascript:|@import|@font-face|<iframe|<object|<link\b/i)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Launch checklist')
  await expect(page.locator('dd')).toHaveText(['1', '1', '1', '1'])
  await expect(page.locator('article img')).toHaveCount(4)
  await expect(page.locator('article.added figcaption b')).toHaveText('After')
  await expect(page.locator('article.removed figcaption b')).toHaveText('Before')
  await expect(page.getByText('Check redactions')).toBeVisible()
  await expect(page.getByRole('link', { name: /Framecrumb/ })).toHaveAttribute('href', REPOSITORY)
  const first = page.getByRole('article', { name: 'Save the task' })
  await expect(first).toContainText('Instructions changed')
  const left = await first.locator('img').first().boundingBox()
  const right = await first.locator('img').last().boundingBox()
  expect(left!.x + left!.width).toBeLessThan(right!.x)
  const region = first.locator('.region')
  const box = await region.boundingBox()
  expect(Math.abs((box!.x - right!.x) / right!.width - 0.25)).toBeLessThan(0.002)
  expect(Math.abs((box!.y - right!.y) / right!.height - 0.5)).toBeLessThan(0.002)
  const link = page.getByRole('link', { name: /Step 1 · Save the task/ })
  for (const badge of await page.locator('nav a').all()) {
    const visible = await badge.innerText()
    expect((await badge.getAttribute('aria-label'))?.startsWith(visible + ' · ')).toBe(true)
  }
  await link.press('Enter')
  await expect(first).toBeFocused()
  await page.keyboard.press('Tab')
  const toggle = page.getByRole('checkbox', { name: 'Highlight changes' })
  await expect(toggle).toBeFocused()
  await toggle.press('Space')
  await expect(region).toBeHidden()
  await toggle.press('Space')
  await expect(region).toBeVisible()
  await page.getByRole('link', { name: /Back to overview/ }).press('Enter')
  await expect(page.locator('#overview')).toBeFocused()
  expect(requests).toEqual([])
})

test('the no-script close-up uses the same pixels on both sides and prints the whole view', async ({
  page,
}, info) => {
  const before = await shot(page, 1)
  const after = await shot(page, 1, true)
  const split = {
    ...pair({ ...before, index: 2 }, { ...after, index: 2 }),
    title: 'Changes at opposite corners',
    regions: [
      { x: 0.01, y: 0.01, w: 0.06, h: 0.06 },
      { x: 0.9, y: 0.9, w: 0.09, h: 0.08 },
    ],
  }
  await page.setViewportSize({ width: 720, height: 840 })
  const html = await open(page, info, { ...base, items: [pair(before, after), split] })
  expect(html).not.toMatch(/<script\b/i)
  expect(html.match(/data:image\/png;base64,/g)).toHaveLength(4)
  const articles = page.getByRole('article')
  const article = articles.first(),
    other = articles.last()
  const full = article.getByRole('radio', { name: 'Full view' })
  const focus = article.getByRole('radio', { name: /Zoom to changes/ })
  const frame = async () =>
    article.locator('.screen').evaluateAll((nodes) =>
      nodes.map((node) => {
        const bounds = node.getBoundingClientRect()
        const image = node.querySelector('img')!.getBoundingClientRect()
        return [
          image.width / bounds.width,
          (bounds.x - image.x) / image.width,
          (bounds.y - image.y) / image.height,
        ]
      }),
    )
  await expect(full).toBeChecked()
  const box = article.locator('.region')
  const small = await box.boundingBox()
  await full.press('ArrowRight')
  await expect(focus).toBeChecked()
  const zoom = await frame()
  expect(zoom[0][0]).toBeGreaterThan(2)
  expect(zoom[0][1]).toBeGreaterThan(0)
  expect(zoom[0][2]).toBeGreaterThan(0)
  for (let i = 0; i < 3; i++) expect(zoom[1][i]).toBeCloseTo(zoom[0][i], 3)
  expect((await box.boundingBox())!.width).toBeGreaterThan(2 * small!.width)
  await article.getByRole('checkbox').uncheck()
  await expect(box).toBeHidden()
  await expect(focus).toBeChecked()
  expect(await frame()).toEqual(zoom)
  await expect(other.getByRole('radio', { name: 'Full view' })).toBeChecked()
  await other.getByRole('radio', { name: /Detail 2/ }).check()
  const last = other.locator('.region').last()
  // The controls on a second card can be visible while its images are still below the fold.
  await other.locator('.after .screen').scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  const viewport = await other.locator('.after .screen').boundingBox()
  const detail = await last.boundingBox()
  expect(detail!.y).toBeGreaterThanOrEqual(viewport!.y)
  expect(detail!.y + detail!.height).toBeLessThanOrEqual(viewport!.y + viewport!.height + 1)
  expect(detail!.x).toBeGreaterThanOrEqual(viewport!.x)
  expect(detail!.x + detail!.width).toBeLessThanOrEqual(viewport!.x + viewport!.width + 1)
  await expect(focus).toBeChecked()
  await page.setViewportSize({ width: 320, height: 650 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  for (const [scale] of await frame()) expect(scale).toBeCloseTo(zoom[0][0], 2)
  await page.emulateMedia({ media: 'print' })
  await expect(article.getByRole('radiogroup')).toBeHidden()
  for (const [scale] of await frame()) expect(scale).toBeCloseTo(1, 2)
  await page.emulateMedia({ media: 'screen' })
  await expect(focus).toBeChecked()
  await focus.press('ArrowLeft')
  await expect(full).toBeChecked()
  for (const [scale] of await frame()) expect(scale).toBeCloseTo(1, 2)
})

test('a busy comparison starts clear, preserving every outline and its zoom controls', async ({
  page,
}, info) => {
  const item = pair(await shot(page, 1), await shot(page, 1, true))
  const regions = Array.from({ length: 9 }, (_, i) => ({
    x: (i % 3) * 0.3,
    y: Math.floor(i / 3) * 0.3,
    w: 0.16,
    h: 0.08,
  }))
  await open(page, info, {
    ...base,
    items: [
      { ...item, regions },
      { ...item, regions: regions.slice(1) },
    ],
  })
  const busy = page.locator('article').first()
  const toggle = busy.getByRole('checkbox', { name: 'Highlight changes' })
  await expect(toggle).not.toBeChecked()
  await expect(busy.locator('.region:visible')).toHaveCount(0)
  await expect(page.locator('article').last().locator('.region:visible')).toHaveCount(8)
  await toggle.check()
  await expect(busy.locator('.region:visible')).toHaveCount(9)
  const detail = busy.getByRole('radio', { name: /Detail 1/ })
  await detail.check()
  await toggle.uncheck()
  await expect(detail).toBeChecked()
  await expect(busy.locator('.region:visible')).toHaveCount(0)
})

test('Chinese narrow reports keep full portraits, long labels, byte differences and print layout', async ({
  page,
  browserName,
}, info) => {
  const before = await shot(page, 2, false, 300, 940)
  const after = await shot(page, 2, true)
  const next = { ...after, index: 3 }
  const long = '发布清单' + 'LongTitle'.repeat(16)
  await page.setViewportSize({ width: 320, height: 568 })
  const html = await open(page, info, {
    ...base,
    locale: 'zh',
    credit: false,
    title: long,
    documentChanged: true,
    items: [
      { ...pair(before, after), title: long, reasons: ['size', 'annotations'], regions: [], masked: true },
      { ...pair(next, next), title: '核对字节差异', reasons: ['bytes'], regions: [] },
    ],
  })
  expect(html).not.toMatch(/Framecrumb|github\.com/i)
  await expect(page.getByText('文件字节不同，未检测到明显的画面变化。')).toBeVisible()
  await expect(page.getByText('文档有变化')).toBeVisible()
  await expect(page.getByText('原图尺寸有变化')).toBeVisible()
  await expect(page.getByText('预览图 300 × 940')).toBeVisible()
  await expect(page.getByText('标记或遮挡有变化')).toBeVisible()
  await expect(page.getByText('复核遮挡')).toBeVisible()
  await expect(page.locator('input')).toHaveCount(0)
  const images = page.locator('img')
  const layout = await images.evaluateAll((nodes) =>
    nodes.map((node) => {
      const image = node as HTMLImageElement
      const { x, y, width, height } = image.getBoundingClientRect()
      return { x, y, width, height, aspect: image.naturalWidth / image.naturalHeight }
    }),
  )
  expect(layout).toHaveLength(4)
  for (const image of layout) {
    expect(image.x).toBeGreaterThanOrEqual(0)
    expect(image.x + image.width).toBeLessThanOrEqual(320)
    expect(image.width / image.height).toBeCloseTo(image.aspect, 2)
  }
  expect(layout[1].y).toBeGreaterThan(layout[0].y + layout[0].height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('nav')).toBeHidden()
  await expect(images.last()).toBeVisible()
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ path: info.outputPath('review.pdf'), format: 'A4' })
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
  }
})

test('document-only edits and unchanged runs have distinct summaries and no phantom steps', async ({
  page,
}, info) => {
  const report = { ...base, unchangedCount: 3 }
  await open(page, info, report)
  await expect(page.getByRole('heading', { name: 'No changes detected' })).toBeVisible()
  await open(page, info, { ...report, documentChanged: true }, 'doc')
  await expect(page.getByRole('heading', { name: 'Only the document changed' })).toBeVisible()
  await expect(page.locator('nav,article,img,input')).toHaveCount(0)
  await expect(page.locator('main')).toContainText('Markdown')
})

test('text stays inert, only PNG and WebP pixels are accepted, and long jump lists remain native', async ({
  page,
}, info) => {
  const shot1 = await shot(page, 1)
  const webp = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 400
    canvas.getContext('2d')!.fillRect(0, 0, 640, 400)
    return canvas.toDataURL('image/webp')
  })
  const title = `<script>bad()</script></title><img src=x onerror="bad()"> & ' `
  const source = pair(shot1, { ...shot1, src: webp })
  const report: ReviewReport = {
    ...base,
    title,
    credit: false,
    beforeCount: 9,
    afterCount: 9,
    unchangedCount: 0,
    items: Array.from({ length: 9 }, (_, i) => ({
      ...source,
      title: title + (i + 1),
      before: { ...shot1, index: i + 1 },
      after: { ...shot1, index: i + 1, src: webp },
    })),
  }
  const html = await open(page, info, report)
  expect(html).not.toMatch(/<script|<img src=x|onerror="bad/i)
  await expect(page.locator('h1')).toHaveText(title.trim())
  await expect(page.locator('img')).toHaveCount(18)
  expect(
    await page
      .locator('img')
      .last()
      .evaluate((el) => (el as HTMLImageElement).naturalWidth),
  ).toBe(640)
  await page.locator('summary').press('Enter')
  await page.locator('nav a').last().press('Enter')
  await expect(page.locator('article').last()).toBeFocused()
  const render = (shot: ReviewShot) => reviewDocument({ ...base, items: [pair(shot1, shot)] })
  for (const src of [
    'https://example.invalid/thumb.png',
    'javascript:alert(1)',
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/png;base64,PHN2Zy8+',
    shot1.src.replace('png', 'jpeg'),
    shot1.src.replace('png', 'webp'),
    shot1.src + '" onerror="bad()',
  ])
    expect(() => render({ ...shot1, src })).toThrow()
  expect(() => render({ ...shot1, width: 2 })).toThrow()
  expect(() => render({ ...shot1, index: Number.NaN })).toThrow()
})
