import { writeFile } from 'node:fs/promises'
import { test, expect, type TestInfo } from '@playwright/test'
import { build } from 'esbuild'
import type { ReviewReport, ReviewShot } from '../src/review/types'

type Label = { text: string; x: number; y: number; end: number }
declare global {
  interface Window {
    sheetTools: typeof import('../src/review/sheet') &
      typeof import('../src/example') &
      Pick<typeof import('../src/review/compare'), 'compareGuides'>
    renderReview: (
      report: Partial<ReviewReport>,
      samples?: [number, number][],
    ) => Promise<{
      data: string
      width: number
      height: number
      labels: Label[]
      colors: number[][]
    }>
    shot: (index: number, w?: number, h?: number, fill?: string) => ReviewShot
  }
}

let bundle: string
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents:
        "export * from './src/review/sheet'; export * from './src/example'; export { compareGuides } from './src/review/compare'",
      resolveDir: process.cwd(),
    },
    format: 'iife',
    globalName: 'sheetTools',
    bundle: true,
    write: false,
  })
  bundle = result.outputFiles[0].text
})
test.beforeEach(async ({ page, context }) => {
  await context.setOffline(true)
  await page.addScriptTag({ content: bundle })
  await page.evaluate(() => {
    window.shot = (index, width = 640, height = 360, fill = '#245076') => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#171a21' // Already redacted in the report.
      ctx.fillRect(width * 0.4, height * 0.4, width * 0.2, height * 0.2)
      return { width, height, src: canvas.toDataURL(), index }
    }
    window.renderReview = async (options, samples = []) => {
      const labels: Label[] = []
      const proto = CanvasRenderingContext2D.prototype
      const draw = proto.fillText
      proto.fillText = function (text, x, y, ...args) {
        labels.push({ text, x, y, end: x + this.measureText(text).width })
        draw.call(this, text, x, y, ...args)
      }
      let blob
      try {
        blob = await window.sheetTools.reviewSheet({
          title: 'Release checklist',
          locale: 'en',
          credit: false,
          beforeCount: 1,
          afterCount: 1,
          documentChanged: false,
          unchangedCount: 0,
          items: [],
          ...options,
        })
      } finally {
        proto.fillText = draw
      }
      const image = await createImageBitmap(blob)
      const { width, height } = image
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(image, 0, 0)
      image.close()
      const colors = samples.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data))
      const reader = new FileReader()
      const data = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
      })
      return { width, height, labels, data, colors }
    }
  })
})

async function save(info: TestInfo, name: string, data: string) {
  expect(data.startsWith('data:image/png;base64,')).toBeTruthy()
  await writeFile(info.outputPath(name + '.png'), Buffer.from(data.split(',')[1], 'base64'))
}

test('shows visual changes first with real example frames, then compact text and file changes', async ({
  page,
}, info) => {
  const report = await page.evaluate(async () => {
    const { steps } = window.sheetTools.exampleGuide('en')
    const title = 'Design a travel postcard'
    const comparison = await window.sheetTools.compareGuides(
      { title, steps: steps.slice(0, 3) },
      {
        title,
        steps: [
          { ...steps[0], title: 'Choose the twilight palette', note: 'Select the middle swatch.' },
          { ...steps[1], src: steps[2].src, title: 'Turn on the postmark', note: 'Check the top corner.' },
          { ...steps[2], src: steps[3].src, title: 'Hide the lettering' },
        ],
      },
      { locale: 'en', credit: true },
    )
    const frame = { ...comparison.items[2].after!, index: 4 }
    comparison.beforeCount = comparison.afterCount = 4
    comparison.items.push({
      title: 'Export the postcard',
      before: frame,
      after: frame,
      reasons: ['bytes'],
      regions: [],
      masked: false,
    })
    return window.renderReview(comparison)
  })
  await save(info, 'postcard', report.data)
  const labels = report.labels.map((l) => l.text)
  expect(labels).toContain('Framecrumb')
  expect(labels.indexOf('Turn on the postmark')).toBeLessThan(labels.indexOf('Choose the twilight palette'))
  expect(labels.filter((l) => l === 'After')).toHaveLength(2)
  expect(labels.filter((l) => l === 'Before')).toHaveLength(2)
  expect(labels).toContain('File bytes differ')
})

test('fits portrait and landscape without cropping and outlines only the new image', async ({
  page,
}, info) => {
  const report = await page.evaluate(async () => {
    const before = window.shot(2)
    const after = window.shot(3, 300, 600, '#126753')
    // The left 16:9 shot is centred vertically. The right phone image is
    // 390x780 with its own origin at (990, 288), independent of the column.
    return window.renderReview(
      {
        title: '核对发布清单',
        locale: 'zh',
        beforeCount: 2,
        afterCount: 3,
        unchangedCount: 1,
        items: [
          {
            title: '查看未完成任务',
            before,
            after,
            reasons: ['visual', 'size', 'annotations'],
            masked: true,
            regions: [
              { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
              { x: 0.87, y: 0, w: 0.13, h: 0.1 },
            ],
          },
        ],
      },
      [
        [46, 470],
        [783, 884],
        [991, 289],
        [1378, 1066],
        [414, 678],
        [1185, 678],
        [1185, 477],
        [1185, 484],
        [1350, 282],
        [416, 566],
        [900, 477],
        [412, 320],
      ],
    )
  })
  await save(info, 'mixed-zh', report.data)
  const before = [36, 80, 118, 255],
    after = [18, 103, 83, 255],
    masked = [23, 26, 33, 255],
    frame = [237, 72, 41, 255],
    gutter = [238, 236, 231, 255]
  expect(report.colors).toEqual([
    before,
    before,
    after,
    after,
    masked,
    masked,
    frame,
    after,
    frame,
    before,
    gutter,
    gutter,
  ])
  const text = report.labels.map((l) => l.text).join(' ')
  expect(text).toContain('02 → 03')
  expect(text).toContain('复核遮挡')
  expect(text).not.toContain('Framecrumb')
})

test('one-sided steps keep their column and long titles stay clear of every reason', async ({
  page,
}, info) => {
  const report = await page.evaluate(() => {
    const title = '选择团队、地区和项目 👩🏽‍💻 '.repeat(700)
    const shot = { index: 2, width: 1400, height: 828, src: window.sheetTools.exampleImage(2) }
    const first = { ...shot, index: 1 }
    const last = { ...shot, index: 3 }
    return window.renderReview({
      title,
      locale: 'zh',
      beforeCount: 3,
      afterCount: 3,
      documentChanged: true,
      items: [
        { title, before: shot, reasons: ['removed'], masked: false, regions: [] },
        { title: '插入一张带邮戳的明信片', after: shot, reasons: ['added'], masked: false, regions: [] },
        {
          title,
          before: first,
          after: first,
          reasons: ['instructions', 'bytes'],
          masked: false,
          regions: [],
        },
        { title, before: last, after: last, reasons: ['bytes'], masked: false, regions: [] },
      ],
    })
  })
  await save(info, 'one-sided-zh', report.data)
  const labels = report.labels
  expect(labels.filter((l) => l.text.endsWith('…'))).toHaveLength(4)
  expect(labels.find((l) => l.text === '此步骤已删除')!.x).toBeGreaterThan(800)
  expect(labels.find((l) => l.text === '旧版无此步骤')!.x).toBeLessThan(800)
  for (const l of labels) {
    expect(l.end).toBeLessThanOrEqual(report.width - 40)
    for (const other of labels.filter((o) => o.y === l.y && o.x > l.x)) expect(l.end).toBeLessThan(other.x)
  }
})

test('distinguishes an unchanged report from a document-only change', async ({ page }, info) => {
  const clean = await page.evaluate(() => window.renderReview({ unchangedCount: 1 }))
  const text = await page.evaluate(() =>
    window.renderReview({
      locale: 'zh',
      title: '发布前检查',
      documentChanged: true,
      unchangedCount: 1,
    }),
  )
  await save(info, 'unchanged', clean.data)
  await save(info, 'document-zh', text.data)
  expect(clean.labels.map((l) => l.text)).toContain('No changes found')
  expect(text.labels.map((l) => l.text)).toContain('文档有变更')
  expect(text.labels.map((l) => l.text).join(' ')).not.toContain('未发现变更')
  expect(text.height).toBeLessThan(400)
})

test('bounds the full sheet without decoding omitted rows', async ({ page }, info) => {
  const result = await page.evaluate(async () => {
    const shot = window.shot(1, 320, 640)
    const items = Array.from({ length: 48 }, (_, i) => {
      const valid = i >= 41 && i < 45
      const before = { ...shot, index: i + 1, src: valid ? shot.src : 'invalid' }
      return {
        title: 'Review item ' + (i + 1),
        before,
        after: before,
        masked: false,
        regions: [],
        reasons: i >= 41 ? ['visual' as const] : ['instructions' as const],
      }
    })
    return window.renderReview({ items, beforeCount: 48, afterCount: 48 })
  })
  expect(result.width * result.height).toBeLessThanOrEqual(7_360_000)
  const labels = result.labels.map((l) => l.text)
  expect(labels.filter((l) => l.startsWith('Review item'))).toEqual([
    'Review item 42',
    'Review item 43',
    'Review item 44',
    'Review item 45',
  ])
  expect(labels.at(-1)).toContain('44 omitted')
  await save(info, 'capped', result.data)
})

test('rejects cancellation, nonlocal images and incorrect raster dimensions', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  const result = await page.evaluate(async () => {
    const before = window.shot(1)
    const render = (after: ReviewShot, signal?: AbortSignal) =>
      window.sheetTools.reviewSheet(
        {
          title: 'Private',
          locale: 'en',
          credit: false,
          beforeCount: 1,
          afterCount: 1,
          documentChanged: false,
          unchangedCount: 0,
          items: [{ before, after, reasons: ['visual'], title: 'Inspect', regions: [], masked: false }],
        },
        signal,
      )
    const aborted = new AbortController()
    aborted.abort()
    return Promise.all([
      render(before, aborted.signal).then(
        () => '',
        (error) => error.name,
      ),
      render({ ...before, src: 'https://example.invalid/secret.png' }).then(
        () => false,
        () => true,
      ),
      render({ ...before, width: 10000 }).then(
        () => false,
        () => true,
      ),
      render({
        ...before,
        src: 'data:image/png;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      }).then(
        () => false,
        () => true,
      ),
    ])
  })
  expect(result).toEqual(['AbortError', true, true, true])
  expect(requests).toEqual([])
})
