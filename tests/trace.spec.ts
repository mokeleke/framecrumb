import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { strToU8, unzipSync, zipSync } from 'fflate'
import type { TraceOptions } from '../src/trace/index'

test.use({ trace: 'off' }) // The fixtures below record their own test traces.

let script: string
test.beforeAll(async () => {
  const result = await build({
    entryPoints: ['src/trace/index.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'TraceImporter',
    platform: 'browser',
    target: 'es2022',
  })
  script = result.outputFiles[0].text
})

async function load(page: Page, data: Uint8Array, options: Omit<TraceOptions, 'signal'> = {}) {
  await page.setContent('<input type="file">')
  await page.addScriptTag({ content: script })
  await page
    .locator('input')
    .setInputFiles({ name: 'trace.zip', mimeType: 'application/zip', buffer: Buffer.from(data) })
  return page.evaluate(async (options) => {
    const api = (window as unknown as { TraceImporter: typeof import('../src/trace/index') }).TraceImporter
    const file = document.querySelector('input')!.files![0]
    const frames = await api.importTrace(file, options)
    return Promise.all(
      frames.map(async (frame) => {
        const img = new Image()
        img.src = frame.src
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        const pixel = (x: number, y: number) =>
          Array.from(
            ctx.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data,
          ).slice(0, 3)
        return {
          ...frame,
          decoded: [canvas.width, canvas.height],
          background: pixel(0.9, 0.9),
          target: frame.hint && pixel(frame.hint.x, frame.hint.y),
        }
      }),
    )
  }, options)
}

test('imports real Playwright traces locally, pins the pre-click button and keeps the resulting page', async ({
  browser,
  page,
}, info) => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1200 } })
  const path = info.outputPath('fixture.zip')
  const secret = 'FAKE-TRACE-PRIVATE-XYZ'
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
    // All requests are fulfilled in memory. Nothing reaches the network.
    await context.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'X-Private': secret },
        body:
          '<style>button{position:absolute;left:860px;top:430px;width:200px;height:100px;background:#ffcc00;border:none}</style>' +
          '<label>Private<input type="password"></label><button aria-label="' +
          secret +
          '" onclick="this.remove();document.body.style.background=\'#17a365\'"></button>',
      }),
    )
    const site = await context.newPage()
    await site.goto('https://guide.invalid/?token=' + secret)
    await site.waitForTimeout(300) // let the initial navigation frame clear the recorder throttle
    await site.evaluate(async () => {
      document.body.style.background = '#1244a8'
      // A cold WebKit instance can take longer than a fixed timer to paint.
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    })
    await site.waitForTimeout(350)
    await site.getByLabel('Private', { exact: true }).fill(secret)
    await site.waitForTimeout(250)
    await site.getByRole('button', { name: secret }).click()
    await site.waitForTimeout(300)
    await context.tracing.stop({ path })
  } finally {
    await context.close()
  }
  const zip = await readFile(path)
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  const frames = await load(page, zip)
  expect(requests).toEqual([])
  expect(JSON.stringify(frames)).not.toContain(secret)
  expect(JSON.stringify(frames)).not.toContain('guide.invalid')
  expect(frames.some((frame) => frame.caption === 'Fill in the field')).toBe(true)
  const click = frames.find((frame) => frame.caption === 'Click the button')
  expect(click?.hint?.x).toBeCloseTo(0.5, 3)
  expect(click?.hint?.y).toBeCloseTo(0.4, 3)
  expect(click?.target?.[0]).toBeGreaterThan(240)
  expect(click?.target?.[1]).toBeGreaterThan(180)
  expect(click?.target?.[2]).toBeLessThan(25)
  expect(click?.background[2]).toBeGreaterThan(145)
  expect(frames.at(-1)?.caption).toBe('Review the result')
  expect(frames.at(-1)?.background[1]).toBeGreaterThan(145)
  expect(frames.at(-1)?.hint).toBeUndefined()
  for (const [index, frame] of frames.entries()) {
    expect(frame.src).toMatch(/^data:image\/(png|jpeg);base64,/)
    expect(frame.decoded).toEqual([frame.width, frame.height])
    expect(frame.time).toBeGreaterThanOrEqual(frames[index - 1]?.time ?? 0)
    expect(frame.time).toBeLessThan(60)
  }
  // Emulate the test runner's multi-file ZIP and the old "sha1" storage style.
  const entries = unzipSync(zip)
  const events = new TextDecoder()
    .decode(entries['trace.trace'])
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const files: Record<string, Uint8Array> = { 'test.trace': strToU8('test runner data') }
  for (const event of events) {
    if (event.type !== 'screencast-frame') continue
    const key = event.file ?? 'resources/' + event.sha1
    event.sha1 = key.split('/').pop()
    files['resources/' + event.sha1] = entries[key]
    delete event.file
  }
  files['0-trace.trace'] = strToU8(events.map((row) => JSON.stringify(row)).join('\n'))
  const localized = await load(page, zipSync(files), { locale: 'zh' })
  expect(localized.some((frame) => frame.caption === '点击按钮')).toBe(true)
  expect(localized.at(-1)?.caption).toBe('查看结果')
})

test('matches actions to the correct tab in a real two-page recording', async ({ browser, page }, info) => {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } })
  const path = info.outputPath('two-tabs.zip')
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
    const a = await context.newPage()
    await a.setContent(
      '<body style="background:#164bb2"><button style="position:absolute;left:100px;top:200px;width:200px;height:60px">A</button>',
    )
    await a.waitForTimeout(300)
    const b = await context.newPage()
    await b.setContent(
      '<body style="background:#b32018"><button style="position:absolute;left:500px;top:200px;width:200px;height:60px">B</button>',
    )
    await b.waitForTimeout(300)
    await a.getByRole('button').click()
    await b.getByRole('button').click()
    await context.tracing.stop({ path })
  } finally {
    await context.close()
  }
  const actions = (await load(page, await readFile(path))).filter((frame) => frame.hint)
  expect(actions).toHaveLength(2)
  expect(actions[0].hint?.x).toBeCloseTo(0.25, 2)
  expect(actions[0].background[2]).toBeGreaterThan(155)
  expect(actions[1].hint?.x).toBeCloseTo(0.75, 2)
  expect(actions[1].background[0]).toBeGreaterThan(155)
})

test('strips attached image metadata and rejects disguised active content and huge image headers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 160, height: 100 })
  await page.setContent('<body style="background:green">')
  const png = await page.screenshot()
  const payload = (image: Uint8Array) =>
    zipSync({
      'trace.trace': strToU8(
        JSON.stringify({ type: 'screencast-frame', file: 'screencast/event.png', pageId: 'p', timestamp: 1 }),
      ),
      'screencast/event.png': image,
    })
  const [frame] = await load(page, payload(Buffer.concat([png, Buffer.from('FAKE-PRIVATE-TRAILER')])))
  expect(Buffer.from(frame.src.split(',')[1], 'base64').includes('FAKE-PRIVATE-TRAILER')).toBe(false)
  await expect(load(page, payload(strToU8('<svg onload="window.bad=1"></svg>')))).rejects.toThrow(
    /screenshot could not be decoded/,
  )
  const huge = Buffer.from(png)
  huge.writeUInt32BE(99999, 16)
  await expect(load(page, payload(huge))).rejects.toThrow(/safe import limits/)
})

test('an early white navigation paint cannot create an extra step between two identical runs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 240 })
  const blank = await page.screenshot()
  await page.setContent('<body style="background:#2459a4"><button>Continue</button>')
  const button = await page.screenshot()
  const screen = (file: string, timestamp: number) => ({
    type: 'screencast-frame',
    file: 'screencast/' + file + '.png',
    pageId: 'A',
    width: 400,
    height: 240,
    timestamp,
  })
  const navigate = [
    { type: 'before', callId: 'nav', method: 'goto', pageId: 'A', startTime: 1 },
    { type: 'after', callId: 'nav', endTime: 20 },
  ]
  const click = [
    { type: 'before', callId: 'x', method: 'click', pageId: 'A', startTime: 50 },
    screen('button', 61),
    { type: 'input', callId: 'x', point: { x: 44, y: 21 }, timestamp: 70 },
    { type: 'after', callId: 'x', endTime: 84 },
  ]
  const encode = (events: object[]) =>
    zipSync({
      'trace.trace': strToU8(events.map((event) => JSON.stringify(event)).join('\n')),
      'screencast/blank.png': blank,
      'screencast/button.png': button,
    })
  const clean = await load(page, encode([...navigate, ...click]))
  const withBlank = await load(page, encode([...navigate, screen('blank', 27), ...click]))
  expect(clean).toHaveLength(1)
  expect(withBlank.map((f) => [f.src, f.caption, f.hint])).toEqual(
    clean.map((f) => [f.src, f.caption, f.hint]),
  )
  const onlyPage = await load(page, encode([...navigate, screen('blank', 27)]))
  expect(onlyPage).toHaveLength(1)
  const afterClick = await load(page, encode([...navigate, ...click, screen('blank', 97)]))
  expect(afterClick.at(-1)?.caption).toBe('Review the result')
  expect(afterClick.at(-1)?.background).toEqual([255, 255, 255])
})

test('opening a sparse trace in the editor warns that the final result is missing', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 300 })
  await page.setContent('<body style="background:#216a51"><button>Finish</button>')
  const media = await page.screenshot()
  const fields = [
    {
      type: 'screencast-frame',
      file: 'screencast/still.png',
      timestamp: 10,
      pageId: 'A',
      width: 480,
      height: 300,
    },
    { type: 'before', pageId: 'A', startTime: 50, callId: 'x', method: 'click' },
    { type: 'input', callId: 'x', point: { x: 25, y: 16 }, timestamp: 62 },
    { type: 'after', callId: 'x', endTime: 70 },
  ]
  const zip = zipSync({
    'trace.trace': strToU8(fields.map((row) => JSON.stringify(row)).join('\n')),
    'screencast/still.png': media,
  })
  await page.setViewportSize({ width: 1100, height: 760 })
  await page.goto('/?lang=en')
  await page
    .getByTestId('files')
    .setInputFiles({ name: 'trace.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
  await expect(page.locator('.toast.warning')).toContainText('No separate result frame')
  await expect(page.locator('.step-row')).toHaveCount(1)
  await expect(page.locator('.hotspot.static')).toBeVisible()
})

test('uses a visible delayed paint instead of marking a white navigation frame', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 240 })
  const blank = await page.screenshot()
  await page.setContent(
    '<body style="background:#2459a4"><button style="position:absolute;left:180px;top:110px;width:40px;height:20px;background:yellow;border:0"></button>',
  )
  const button = await page.screenshot()
  await page.setContent('<body style="background:#238545">')
  const result = await page.screenshot()
  const shot = (name: string, timestamp: number) => ({
    type: 'screencast-frame',
    file: 'screencast/' + name + '.png',
    timestamp,
    pageId: 'A',
    width: 400,
    height: 240,
  })
  const events = [
    shot('blank', 10),
    { type: 'before', method: 'click', callId: 'x', startTime: 110 },
    { type: 'input', callId: 'x', point: { x: 200, y: 120 }, timestamp: 120 },
    shot('button', 136),
    { type: 'after', callId: 'x', endTime: 142 },
    shot('done', 180),
  ]
  const frames = await load(
    page,
    zipSync({
      'trace.trace': strToU8(events.map((event) => JSON.stringify(event)).join('\n')),
      'screencast/blank.png': blank,
      'screencast/button.png': button,
      'screencast/done.png': result,
    }),
  )
  expect(frames[0].target).toEqual([255, 255, 0])
  expect(frames[1].caption).toBe('Review the result')
})
