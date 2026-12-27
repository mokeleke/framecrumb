import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Frame } from '../src/types'

declare global {
  interface Window {
    testMedia: typeof import('../src/media/index')
  }
}

// Bundle the real detector into an otherwise empty page. No app fixtures or network required.
const bundle = buildSync({
  entryPoints: ['src/media/index.ts'],
  format: 'iife',
  globalName: 'testMedia',
  target: 'es2022',
  bundle: true,
  write: false,
}).outputFiles[0].text

const cases = [
  { codec: 'video/webm;codecs=vp8', width: 960, height: 540 },
  { codec: 'video/mp4;codecs=avc1.42E01E', width: 540, height: 960 },
]

test('offline VP9 sampling and manual seeks paint the selected tabs without a preview player', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Windows WebKit lacks a VP9 decoder.')
  await page.setContent('<input type="file">')
  await page.setInputFiles('input', 'examples/recording/sample.webm')
  await page.addScriptTag({ content: bundle })
  const result = await page.evaluate(async () => {
    const file = document.querySelector('input')!.files![0]
    const { detectVideo, frameAt } = window.testMedia
    let started = 0
    let completed = 0
    let earlyReads = 0
    const stale: number[][] = []
    document.addEventListener('seeking', () => ++started, true)
    document.addEventListener('seeked', () => ++completed, true)
    const { frames, sampled } = await detectVideo(file, {
      onProgress() {
        // The detector reports progress as it reads each thumbnail or JPEG.
        if (started !== completed) ++earlyReads
        const video = document.querySelector('video')
        if (!video || video.readyState < 2 || typeof VideoFrame !== 'function') return
        const frame = new VideoFrame(video)
        const { timestamp, duration } = frame
        frame.close()
        if (duration === null) return
        // The checked-in sample is 15 fps. A previous seek's picture can lag
        // the clock by 200+ ms even though readyState and seeked look correct.
        const offset = video.currentTime - timestamp / 1e6
        if (offset < -0.01 || offset > 0.08) stale.push([video.currentTime, timestamp / 1e6])
      },
    })
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    async function selected(frame: Frame) {
      const image = new Image()
      image.src = frame.src
      await image.decode()
      // Only the selected tab has a dark green background. Black frames would
      // mark all three tabs, even when the browser reports successful seeks.
      return [115, 220, 350].filter((x) => {
        context.drawImage(image, x, 145, 1, 1, 0, 0, 1, 1)
        return context.getImageData(0, 0, 1, 1).data[0] < 100
      })
    }
    const found = []
    for (const frame of frames) found.push(await selected(frame))
    found.push(await selected(await frameAt(file, 7)), await selected(await frameAt(file, 3)))
    return { found, sampled, started, completed, earlyReads, stale }
  })
  expect(result.found).toEqual([[115], [220], [220], [350], [115], [350], [220]])
  expect(result.stale).toEqual([])
  expect(result.earlyReads).toBe(0)
  expect(result.completed).toBe(result.started)
  expect(result.completed).toBeGreaterThanOrEqual(result.sampled + result.found.length)
  await expect(page.locator('video')).toHaveCount(0)
})

test('the first seek in a newly opened clip shows the requested status, even after reopening', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Windows WebKit lacks a VP9 decoder.')
  await page.setContent('<input type="file">')
  await page.setInputFiles('input', 'examples/flash/inbox.webm')
  await page.addScriptTag({ content: bundle })
  const states = await page.evaluate(async () => {
    const file = document.querySelector('input')!.files![0]
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const result: string[] = []
    // Each frameAt opens its own native player. The original draft at
    // 0 seconds has no status under the last chat message.
    for (const time of [0, 2.989, 3.109, 3.268, 3.109, 2.989, 3.268]) {
      const frame = await window.testMedia.frameAt(file, time)
      const image = new Image()
      image.src = frame.src
      await image.decode()
      ctx.drawImage(image, 350, 360, 120, 96, 0, 0, 120, 96)
      const pixels = ctx.getImageData(0, 0, 120, 96).data
      let red = 0,
        green = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] - pixels[i + 1] > 55 && pixels[i + 1] < 110) red++
        if (pixels[i + 1] - pixels[i] > 40 && pixels[i] < 140) green++
      }
      result.push(red > 65 ? 'failed' : green > 20 ? 'sent' : 'draft')
    }
    return result
  })
  expect(states).toEqual(['draft', 'sent', 'failed', 'sent', 'failed', 'sent', 'sent'])
  await expect(page.locator('video')).toHaveCount(0)
})

test('a short VP9 window decodes in sequence and falls back to the same native pictures on failure', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Test an available VP9 decoder and its failure in one browser.')
  // WebCodecs needs a trustworthy origin. Use the local test server.
  await page.goto('/health')
  await page.setContent('<input type="file">')
  await page.setInputFiles('input', 'examples/moment/reset.webm')
  await page.addScriptTag({ content: bundle })
  const readings = await page.evaluate(async () => {
    const file = document.querySelector('input')!.files![0]
    const { inspectMoment } = window.testMedia
    let decoded = 0,
      seeks = 0
    document.addEventListener('seeking', () => ++seeks, true)
    const decode = VideoDecoder.prototype.decode
    async function inspect(fail: boolean) {
      decoded = 0
      seeks = 0
      VideoDecoder.prototype.decode = function (chunk) {
        if (++decoded === 8 && fail) throw new DOMException('Decoder stalled', 'NotSupportedError')
        return decode.call(this, chunk)
      }
      const progress: number[] = []
      const { frames, changed, sampled } = await inspectMoment(file, {
        time: 1.25,
        onProgress(value) {
          progress.push(value)
        },
      })
      return { frames, changed, sampled, seeks, decoded, progress }
    }
    try {
      const fast = await inspect(false)
      const native = await inspect(true)
      return {
        same:
          fast.frames.length === native.frames.length &&
          fast.frames.every((f, i) => f.time === native.frames[i].time && f.src === native.frames[i].src),
        measurements: [fast, native].map(({ frames, ...item }) => ({ ...item, count: frames.length })),
      }
    } finally {
      VideoDecoder.prototype.decode = decode
    }
  })
  expect(readings.same).toBe(true)
  const [fast, native] = readings.measurements
  expect(fast.decoded).toBeGreaterThan(8)
  expect(native.decoded).toBe(8)
  expect(fast.seeks).toBeLessThanOrEqual(fast.count)
  expect(native.seeks).toBeGreaterThanOrEqual(native.sampled)
  for (const run of readings.measurements) {
    expect(run.count).toBe(3)
    expect(run.changed).toBe(true)
    expect(run.progress[0]).toBe(0)
    expect(run.progress.at(-1)).toBe(1)
    expect(run.progress).toEqual([...new Set(run.progress)].sort((a, b) => a - b))
  }
  await expect(page.locator('video')).toHaveCount(0)
})

for (const setup of cases) {
  test('real capture, seek, hints and cancellation for ' + setup.codec, async ({ page, context }) => {
    const requests: string[] = []
    page.on('request', (req) => {
      if (/^https?:/.test(req.url())) requests.push(req.url())
    })
    const browser = context.browser()?.browserType().name()
    const { recorder, stream, available } = await page.evaluate((codec) => {
      const recorder = typeof MediaRecorder !== 'undefined'
      return {
        recorder,
        stream: typeof HTMLCanvasElement.prototype.captureStream === 'function',
        available: recorder && MediaRecorder.isTypeSupported(codec),
      }
    }, setup.codec)
    test.skip(browser === 'webkit' && !recorder, 'This WebKit build does not provide MediaRecorder.')
    test.skip(browser === 'webkit' && !stream, 'This WebKit build does not provide canvas.captureStream().')
    test.skip(
      !available && setup.codec.startsWith('video/mp4'),
      'H.264 encoder unavailable in this browser build.',
    )
    expect(stream && available).toBe(true)
    await page.addScriptTag({ content: bundle })
    const result = await page.evaluate(async ({ codec, width, height }) => {
      const { detectVideo, frameAt } = window.testMedia
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      function draw(i: number) {
        context.fillStyle = i >= 36 ? '#1874d0' : '#faf8f9'
        context.fillRect(0, 0, width, height)
        if (i >= 12 && i < 24) {
          context.fillStyle = '#d51d39'
          context.fillRect(width * 0.6, height * 0.2, width * 0.2, height * 0.2)
        }
        context.fillStyle = '#171729'
        context.fillRect(width * (0.1 + i / 100), height * 0.7, width * 0.009, height * 0.015)
      }
      draw(0)
      const stream = canvas.captureStream(16)
      const recorder = new MediaRecorder(stream, { mimeType: codec, videoBitsPerSecond: 2_000_000 })
      const chunks: Blob[] = []
      const recording = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (event) => chunks.push(event.data)
        recorder.onerror = () => reject(new Error('Synthetic recording failed.'))
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }))
      })
      try {
        recorder.start(250)
        for (let i = 0; i < 48; ++i) {
          draw(i)
          await new Promise((resolve) => setTimeout(resolve, 75))
        }
        recorder.stop()
      } finally {
        stream.getTracks().forEach((track) => track.stop())
      }
      const file = await recording
      const active = new Set<string>()
      const create = URL.createObjectURL.bind(URL)
      const revoke = URL.revokeObjectURL.bind(URL)
      URL.createObjectURL = (file) => {
        const url = create(file)
        active.add(url)
        return url
      }
      URL.revokeObjectURL = (url) => {
        revoke(url)
        active.delete(url)
      }

      async function color(frame: Frame) {
        const image = new Image()
        image.src = frame.src
        await image.decode()
        context.drawImage(image, 0, 0, width, height)
        const [r, g, b] = context.getImageData(width * 0.7, height * 0.3, 1, 1).data
        if (r > 220 && g > 220 && b > 220) return 'paper'
        if (r > 150 && g < 90 && b < 90) return 'menu'
        if (r < 100 && b > 150) return 'done'
        return 'unknown'
      }

      const progress: number[] = []
      const { frames, duration, sampled } = await detectVideo(file, { onProgress: (p) => progress.push(p) })
      const colors = []
      for (const frame of frames) colors.push(await color(frame))
      const recovered = await frameAt(file, frames[1]?.time ?? 0)
      const start = await frameAt(file, -5)
      const end = await frameAt(file, duration + 10)
      const controller = new AbortController()
      let cancelled: string | undefined
      try {
        await detectVideo(file, {
          signal: controller.signal,
          onProgress(p) {
            if (p > 0.1) controller.abort()
          },
        })
      } catch (error) {
        cancelled = (error as Error).name
      }
      return {
        colors,
        duration,
        sampled,
        progress,
        cancelled,
        active: active.size,
        recording: codec.startsWith('video/webm')
          ? Array.from(new Uint8Array(await file.arrayBuffer()))
          : null,
        recovered: await color(recovered),
        first: await color(start),
        last: await color(end),
        frames: frames.map((frame) => ({
          width: frame.width,
          height: frame.height,
          time: frame.time,
          hint: frame.hint,
          jpeg: frame.src.startsWith('data:image/jpeg;base64,'),
        })),
      }
    }, setup)
    expect(result.colors).toEqual(['paper', 'menu', 'paper', 'done'])
    expect(result.recovered).toBe('menu')
    expect(result.first).toBe('paper')
    expect(result.last).toBe('done')
    expect(result.duration).toBeGreaterThan(2.7)
    expect(result.sampled).toBeGreaterThan(10)
    expect(result.frames.every((f) => f.width === setup.width && f.height === setup.height && f.jpeg)).toBe(
      true,
    )
    expect(result.frames[0].hint).toBeUndefined()
    expect(result.frames[1].hint?.x).toBeCloseTo(0.7, 1)
    expect(result.frames[1].hint?.y).toBeCloseTo(0.3, 1)
    expect(result.frames[3].hint).toBeUndefined()
    expect(result.progress[0]).toBe(0)
    expect(result.progress.at(-1)).toBe(1)
    expect(result.progress.every((p, i, all) => i === 0 || p >= all[i - 1])).toBe(true)
    expect(result.cancelled).toBe('AbortError')
    expect(result.active).toBe(0)
    await expect(page.locator('video')).toHaveCount(0)
    if (result.recording) {
      // Import the same native WebM into the built offline app, with its real CSP.
      await context.setOffline(true)
      await page.goto(pathToFileURL(resolve('dist/index.html')).href + '?lang=en')
      await page.getByTestId('files').setInputFiles({
        name: 'walkthrough.webm',
        mimeType: 'video/webm',
        buffer: Buffer.from(result.recording),
      })
      const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem')
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const color = () =>
        page
          .getByRole('group', { name: 'Step image' })
          .locator('img')
          .evaluate(async (node) => {
            const image = node as HTMLImageElement
            await image.decode()
            const ctx = document.createElement('canvas').getContext('2d')!
            ctx.drawImage(
              image,
              Math.floor(image.naturalWidth * 0.7),
              Math.floor(image.naturalHeight * 0.3),
              1,
              1,
              0,
              0,
              1,
              1,
            )
            const [red, , blue] = ctx.getImageData(0, 0, 1, 1).data
            return red > 150 && blue < 90 ? 'menu' : red < 100 && blue > 150 ? 'done' : 'paper'
          })
      await expect(steps).toHaveCount(4, { timeout: 15_000 })
      await steps.nth(1).getByRole('button').click()
      await expect(button('Try suggested spot')).toBeVisible()
      expect(await color()).toBe('menu')
      await button('Choose frame').click()
      const player = page.getByRole('dialog').locator('video')
      await expect
        .poll(() => player.evaluate((video: HTMLVideoElement) => video.readyState))
        .toBeGreaterThanOrEqual(2)
      await page.getByRole('slider', { name: 'Frame time' }).press('End')
      await expect
        .poll(() => player.evaluate((video: HTMLVideoElement) => !video.seeking && video.currentTime > 2.7))
        .toBe(true)
      if (browser === 'firefox') {
        // A missing WebM index can leave the preview on the first frame even
        // when currentTime has moved. Check the same blue screen we insert.
        const preview = await player.evaluate((video: HTMLVideoElement) => {
          const ctx = document.createElement('canvas').getContext('2d')!
          ctx.drawImage(video, video.videoWidth * 0.7, video.videoHeight * 0.3, 1, 1, 0, 0, 1, 1)
          const [r, , b] = ctx.getImageData(0, 0, 1, 1).data
          return r < 100 && b > 150
        })
        expect(preview).toBe(true)
      }
      await button('Insert after').click()
      await expect(steps).toHaveCount(5)
      await expect(steps.nth(2).getByRole('button')).toHaveAttribute('aria-current', 'step')
      expect(await color()).toBe('done')
      await button('Undo').click()
      await expect(steps).toHaveCount(4)
      await expect(steps.nth(1).getByRole('button')).toHaveAttribute('aria-current', 'step')
      expect(await color()).toBe('menu')
    }
    expect(requests).toEqual([])
  })
}

test('bad media, playlists, pre-cancelled work and invalid timestamps fail cleanly', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) requests.push(req.url())
  })
  await page.addScriptTag({ content: bundle })
  const errors = await page.evaluate(async () => {
    const { detectVideo, frameAt } = window.testMedia
    const bad = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x12])], { type: 'video/webm' })
    const playlist = new Blob(['#EXTM3U\n#EXTINF:3,\nhttps://example.invalid/clip.ts'], { type: 'video/mp4' })
    const controller = new AbortController()
    controller.abort()
    return Promise.all(
      [
        detectVideo(new Blob()),
        detectVideo(bad),
        detectVideo(playlist),
        frameAt(bad, NaN),
        detectVideo(bad, { signal: controller.signal }),
      ].map((promise) =>
        promise.then(
          () => 'unexpected success',
          (e: Error) => e.name,
        ),
      ),
    )
  })
  expect(errors).toEqual(['Error', 'Error', 'Error', 'RangeError', 'AbortError'])
  await expect(page.locator('video')).toHaveCount(0)
  expect(requests).toEqual([])
})
