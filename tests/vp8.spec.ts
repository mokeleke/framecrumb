import { expect, test, type Locator, type Page } from '@playwright/test'
import { buildSync } from 'esbuild'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Silent Firefox MediaRecorder output from a 960 × 540 canvas: paper, a red
// rectangle, paper and a blue screen. No desktop, microphone or private UI.
const fixture = 'tests/fixtures/firefox-vp8.webm'
const app = pathToFileURL(resolve('dist/index.html')).href
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test.use({ trace: 'off' })

async function color(image: Locator) {
  return image.evaluate(async (node) => {
    const img = node as HTMLImageElement
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 54
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, 96, 54)
    const [r, g, b] = ctx.getImageData(67, 16, 1, 1).data
    // A generous tolerance for two lossy encodings still catches a matrix
    // mismatch that noticeably changes the red and blue controls.
    const near = (red: number, green: number, blue: number) =>
      Math.max(Math.abs(r - red), Math.abs(g - green), Math.abs(b - blue)) < 10
    return near(250, 248, 249) ? 'paper' : near(213, 29, 57) ? 'red' : near(24, 116, 208) ? 'blue' : 'unknown'
  })
}

async function prepare(page: Page) {
  await page.context().setOffline(true)
  const requests: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  await page.goto(app + '?lang=en')
  const supported = await page.evaluate(
    async () =>
      typeof VideoDecoder === 'function' &&
      !!(await VideoDecoder.isConfigSupported({ codec: 'vp8', codedWidth: 960, codedHeight: 540 })).supported,
  )
  test.skip(!supported, 'This browser has no VP8 VideoDecoder.')
  return requests
}

test('direct VP8 sampling handles exact times and releases the decoder even on cancellation', async ({
  page,
}) => {
  const calls = await prepare(page)
  const script = buildSync({
    entryPoints: ['src/media/index.ts'],
    format: 'iife',
    globalName: 'testMedia',
    target: 'es2022',
    bundle: true,
    write: false,
  }).outputFiles[0].text
  await page.addScriptTag({ content: script })
  await page.evaluate(() => {
    const el = document.createElement('input')
    el.type = 'file'
    el.id = 'fixture'
    document.body.appendChild(el)
  })
  await page.locator('#fixture').setInputFiles(fixture)
  const result = await page.evaluate(async () => {
    const file = document.querySelector<HTMLInputElement>('#fixture')!.files![0]
    const { detectVideo, frameAt, inspectMoment, videoDuration } = (
      window as Window & { testMedia: typeof import('../src/media/index') }
    ).testMedia
    // The direct path must never drop to the DOM player for this real sample.
    const original = URL.createObjectURL
    let players = 0
    URL.createObjectURL = (source) => {
      if (source instanceof Blob && source.type.startsWith('video/')) players++
      return original(source)
    }
    let opens = 0,
      closes = 0
    const Native = VideoDecoder
    window.VideoDecoder = class extends Native {
      constructor(options: VideoDecoderInit) {
        super(options)
        opens++
      }
      close() {
        closes++
        super.close()
      }
    }
    const progress: number[] = []
    const output = await detectVideo(file, { onProgress: (v) => progress.push(v) })
    const at = await frameAt(file, 1.25)
    const windowed = await inspectMoment(file, { time: 1.25, span: 2 })
    const same = windowed.frames.find((f) => f.time === 1.25)?.src === at.src
    const controller = new AbortController()
    let stopped = ''
    try {
      await detectVideo(file, {
        signal: controller.signal,
        onProgress: (value) => {
          if (value > 0) controller.abort()
        },
      })
    } catch (error) {
      stopped = (error as Error).name
    }
    let forwarded = ''
    try {
      await inspectMoment(file, {
        time: 1.25,
        onProgress: () => {
          throw new Error('consumer stopped')
        },
      })
    } catch (error) {
      forwarded = (error as Error).message
    }
    return {
      duration: await videoDuration(file),
      steps: output.frames.length,
      first: progress[0],
      last: progress.at(-1),
      ordered: progress.every((v, i) => !i || v >= progress[i - 1]),
      same,
      stopped,
      forwarded,
      players,
      opens,
      closes,
    }
  })
  expect(result).toMatchObject({
    duration: 3.615,
    steps: 4,
    first: 0,
    last: 1,
    ordered: true,
    same: true,
    stopped: 'AbortError',
    forwarded: 'consumer stopped',
    players: 0,
  })
  expect(result.opens).toBeGreaterThan(1)
  expect(result.opens).toBe(result.closes)
  expect(calls).toEqual([])
})

// Exercise both a silent player stall and an explicit native media error.
// Only the visible playback element is simulated. Decoding and PNGs are real.
async function failPlayer(page: Page, fail: 'stall' | 'error') {
  await page.evaluate((mode) => {
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...src,
      set(this: HTMLMediaElement, url: string) {
        if (this.closest('.frames-modal,.moment-modal')) {
          if (mode === 'error') queueMicrotask(() => this.dispatchEvent(new Event('error')))
          return
        }
        src.set!.call(this, url)
      },
    })
  }, fail)
}

test('a rejected decoder configuration retries the native player with the same source', async ({ page }) => {
  const calls = await prepare(page)
  await page.evaluate(() => {
    const decoder = window.VideoDecoder
    window.VideoDecoder = class extends decoder {
      configure() {
        document.body.dataset.direct = 'rejected'
        throw new DOMException('Test codec unavailable', 'NotSupportedError')
      }
    }
  })
  await page.getByTestId('files').setInputFiles(fixture)
  const rows = page.locator('.step-row')
  await expect(rows).toHaveCount(4, { timeout: 20000 })
  await expect(page.locator('body')).toHaveAttribute('data-direct', 'rejected')
  await rows.last().getByRole('button').click()
  await expect.poll(() => color(page.getByRole('group', { name: 'Step image' }).locator('img'))).toBe('blue')
  await expect(page.locator('video')).toHaveCount(0)
  expect(calls).toEqual([])
})

test('a stalled player offers stills and the last scrubbed picture is the one inserted', async ({ page }) => {
  const calls = await prepare(page)
  await failPlayer(page, 'stall')
  await page.getByTestId('files').setInputFiles(fixture)
  const rows = page.locator('.step-row')
  await expect(rows).toHaveCount(4, { timeout: 15000 })
  const editor = page.getByRole('group', { name: 'Step image' }).locator('img')
  for (const [i, c] of ['paper', 'red', 'paper', 'blue'].entries()) {
    await rows.nth(i).getByRole('button').click()
    await expect.poll(() => color(editor)).toBe(c)
  }
  await rows.nth(1).getByRole('button').click()
  await button(page, 'Choose frame').click()
  const still = page.locator('.still-preview img')
  await expect(still).toBeVisible({ timeout: 7000 })
  expect(await color(still)).toBe('red')
  await expect(button(page, 'Play')).toHaveCount(0)
  const slider = page.getByRole('slider', { name: 'Frame time' })
  for (const key of ['End', 'Home', 'End']) await slider.press(key)
  await expect.poll(() => color(still)).toBe('blue')
  await button(page, 'Insert after').click()
  await expect(rows).toHaveCount(5)
  expect(await color(editor)).toBe('blue')
  await button(page, 'Undo').click()
  await expect(rows).toHaveCount(4)
  expect(await color(editor)).toBe('red')
  expect(calls).toEqual([])
})

test('a native player error keeps the chosen moment available in the report and clears it on a file change', async ({
  page,
}) => {
  const calls = await prepare(page)
  await button(page, 'Video to bug report').click()
  await expect(button(page, 'Find changes')).toBeEnabled()
  await failPlayer(page, 'error')
  const file = page.locator('.moment-modal input[type=file]')
  await file.setInputFiles(fixture)
  const slider = page.getByRole('slider', { name: 'Frame time' })
  await expect(slider).toBeEnabled()
  await slider.press('End')
  await button(page, 'Back 40 milliseconds').click()
  const still = page.locator('.still-preview img')
  await expect.poll(() => color(still)).toBe('blue')
  await button(page, 'Find changes').click()
  await expect(page.locator('.report-paper img')).toBeVisible()
  await expect(page.locator('.report-select')).toContainText('00:03.575')
  await button(page, 'Adjust time').click()
  await expect.poll(() => color(still)).toBe('blue')
  await file.setInputFiles({ name: 'empty.webm', mimeType: 'video/webm', buffer: Buffer.alloc(0) })
  await expect(page.locator('.moment-error')).toBeVisible()
  await expect(still).toHaveCount(0)
  await expect(button(page, 'Find changes')).toBeDisabled()
  expect(calls).toEqual([])
})
