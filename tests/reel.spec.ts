import { expect, test } from '@playwright/test'
import { build } from 'esbuild'
import { gifLayout, sheetLayout, type ReelFrame } from '../src/reel/layout.ts'

declare global {
  interface Window {
    reel: typeof import('../src/reel/index.ts')
    reelFrame: (i: number, width?: number, height?: number) => ReelFrame
  }
}

// Exercise the public browser API in isolation. Everything the tests render
// comes from synthetic pixels, never a user's recording.
let bundle: string
test.beforeAll(async () => {
  const buildResult = await build({
    entryPoints: ['src/reel/index.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'reel',
  })
  bundle = buildResult.outputFiles[0].text
})
test.beforeEach(async ({ page }) => {
  await page.route('http://localhost/reel-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  await page.goto('http://localhost/reel-test')
  await page.addScriptTag({ content: bundle })
  await page.evaluate(() => {
    window.reelFrame = (i, width = 640, height = 360) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = i < 2 ? '#139d62' : '#36185c'
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = i === 0 ? '#ed551c' : '#2089cc'
      ctx.fillRect(width / 8, height / 8, width / 4, height / 4)
      ctx.fillStyle = 'black' // Already flattened by the caller.
      ctx.fillRect(width * 0.4, height * 0.4, width * 0.2, height * 0.2)
      return {
        width,
        height,
        src: canvas.toDataURL(),
        time: i * 1.25,
        title: i + ' • Choose a file',
        note: '请核对日期和收件人。Check the date and recipient.',
      }
    }
  })
})

test('Chromium decodes every looping GIF frame, including sparse and dense changes', async ({ page }) => {
  const layout = gifLayout([{ width: 640, height: 360, note: 'Note' } as ReelFrame], 640)
  const result = await page.evaluate(
    async (top) => {
      const frames = [window.reelFrame(0), window.reelFrame(1), window.reelFrame(2)]
      const progress: number[] = []
      const blob = await window.reel.makeGif(frames, {
        title: 'Import a file',
        locale: 'en',
        credit: false,
        delayMs: 740,
        width: 640,
        onProgress: (n) => progress.push(n),
      })
      const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type })
      await decoder.tracks.ready
      const track = decoder.tracks.selectedTrack!
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const sample = (x: number, y: number) => [...ctx.getImageData(x, top + y, 1, 1).data]
      const values = []
      for (let i = 0; i < track.frameCount; i++) {
        const { image } = await decoder.decode({ frameIndex: i })
        canvas.width = image.displayWidth
        canvas.height = image.displayHeight
        ctx.drawImage(image, 0, 0)
        values.push({
          duration: image.duration,
          bg: sample(580, 180),
          patch: sample(150, 90),
          mask: sample(320, 180),
        })
        image.close()
      }
      const loops = track.repetitionCount === Infinity
      decoder.close()
      return {
        type: blob.type,
        size: blob.size,
        progress,
        values,
        loops,
        width: canvas.width,
        height: canvas.height,
      }
    },
    Math.round(layout.screen.y * layout.scale),
  )
  expect(result.type).toBe('image/gif')
  expect(result.size).toBeLessThan(150_000)
  expect(result.progress).toEqual([0, 0.25, 0.5, 0.75, 1])
  expect(result.loops).toBe(true)
  expect(result.width).toBe(640)
  expect(result.height).toBe(layout.height)
  expect(result.values).toHaveLength(3)
  for (const [i, frame] of result.values.entries()) {
    expect(frame.duration).toBe(740_000)
    expect(frame.mask).toEqual([0, 0, 0, 255])
    expect(frame.bg).toEqual(i < 2 ? [19, 157, 98, 255] : [54, 24, 92, 255])
    expect(frame.patch).toEqual(i === 0 ? [237, 85, 28, 255] : [32, 137, 204, 255])
  }
})

test('a white panel stays white when it replaces a tinted panel in a GIF', async ({ page }) => {
  const panels = await page.evaluate(async () => {
    const frames = [0, 1].map((step) => {
      const canvas = document.createElement('canvas')
      canvas.width = 960
      canvas.height = 540
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, 960, 540)
      // White and this pale green occupy the same RGB565 bin. Some of
      // the white pixels survive as transparent deltas on the next slide.
      if (!step) {
        ctx.fillStyle = '#f8fcf8'
        ctx.fillRect(0, 0, 480, 540)
      }
      return { ...window.reelFrame(step, 960, 540), note: '', src: canvas.toDataURL() }
    })
    const gif = await window.reel.makeGif(frames, {
      title: 'Status',
      locale: 'en',
      credit: false,
      width: 960,
    })
    const decoder = new ImageDecoder({ type: gif.type, data: await gif.arrayBuffer() })
    const ctx = document.createElement('canvas').getContext('2d')!
    const result = []
    for (let i = 0; i < 2; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      ctx.drawImage(image, 360, 200, 240, 1, 0, 0, 240, 1)
      result.push([0, 239].map((x) => [...ctx.getImageData(x, 0, 1, 1).data]))
      image.close()
    }
    decoder.close()
    return result
  })
  const white = [255, 255, 255, 255]
  expect(panels[0][0]).not.toEqual(white)
  expect(panels[0][1]).toEqual(white)
  expect(panels[1]).toEqual([white, white])
})

test('PNG decodes with readable mixed-aspect frames in source order and no missing masks', async ({
  page,
}) => {
  const sizes = [
    [640, 360],
    [240, 500],
    [360, 360],
    [810, 425],
  ]
  const inputs = sizes.map(
    ([width, height], i) => ({ width, height, note: i === 0 ? 'long' : 'short' }) as ReelFrame,
  )
  const layout = sheetLayout(inputs, 1820, (text) => (text === 'long' ? 2 : 1))
  const result = await page.evaluate(
    async ({ sizes, layout }) => {
      const frames = sizes.map(([width, height], i) => window.reelFrame(i, width, height))
      frames.forEach((frame, i) => {
        frame.note = i === 0 ? '👨‍👩‍👧‍👦'.repeat(500) : 'Done'
      })
      frames[1].title = '添加日程'.repeat(2000)
      const blob = await window.reel.makeSheet(frames, {
        title: '安排例会',
        credit: true,
        locale: 'zh',
        width: 1820,
      })
      const bitmap = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bitmap, 0, 0)
      bitmap.close()
      const values = layout.cells.map(({ x, y, w, h }) => {
        const sample = (fraction: number) => [
          ...ctx.getImageData((x + w * fraction) * layout.scale, (y + h * 0.5) * layout.scale, 1, 1).data,
        ]
        return { center: sample(0.5), edge: sample(0.75) }
      })
      return { type: blob.type, values, w: canvas.width, h: canvas.height }
    },
    { sizes, layout },
  )
  expect(result.type).toBe('image/png')
  expect([result.w, result.h]).toEqual([layout.width, layout.height])
  result.values.forEach(({ center, edge }, i) => {
    expect(center).toEqual([0, 0, 0, 255])
    expect(edge).toEqual(i < 2 ? [19, 157, 98, 255] : [54, 24, 92, 255])
  })
})

test('the credit toggle removes the mark and wordmark from both file formats', async ({ page }) => {
  const counts = await page.evaluate(async () => {
    const step = window.reelFrame(0)
    const results = []
    for (const create of [window.reel.makeGif, window.reel.makeSheet]) {
      for (const credit of [false, true]) {
        const blob = await create([step], { title: 'Test', credit, locale: 'en', width: 860 })
        const bitmap = await createImageBitmap(blob)
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(bitmap, 0, 0)
        bitmap.close()
        const rgba = ctx.getImageData(665, 0, 195, 50).data
        let accent = 0
        for (let i = 0; i < rgba.length; i += 4) {
          if (rgba[i] > 200 && rgba[i + 1] < 125 && rgba[i + 2] < 100) accent++
        }
        results.push(accent)
      }
    }
    return results
  })
  expect(counts[0]).toBe(0)
  expect(counts[1]).toBeGreaterThan(20)
  expect(counts[2]).toBe(0)
  expect(counts[3]).toBeGreaterThan(20)
})

test('both exporters cancel cleanly and reject corrupt or remote inputs without a request', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (req) => requests.push(req.url()))
  const result = await page.evaluate(async () => {
    const step = window.reelFrame(0)
    const options = { title: 'Test', locale: 'en' as const, credit: false }
    const errors: string[] = []
    for (const create of [window.reel.makeGif, window.reel.makeSheet]) {
      const controller = new AbortController()
      const abort = {
        ...options,
        signal: controller.signal,
        onProgress: (n: number) => {
          if (n > 0) controller.abort()
        },
      }
      await create([step, step], abort).catch((error) => errors.push(error.name))
      await create([step], abort).catch((error) => errors.push(error.name))
      await create([{ ...step, src: 'data:image/png;base64,YQ==' }], options).catch((error) =>
        errors.push(error.name),
      )
      await create([{ ...step, src: 'https://example.invalid/test.png' }], options).catch((error) =>
        errors.push(error.name),
      )
    }
    return errors
  })
  const errors = ['AbortError', 'AbortError', 'Error', 'TypeError']
  expect(result).toEqual([...errors, ...errors])
  expect(requests).toEqual([])
})

test('48 steps fit, finish, and leave caller-owned object URLs usable', async ({ page }) => {
  const sizes = await page.evaluate(async () => {
    const step = window.reelFrame(0, 320, 180)
    const source = await (await fetch(step.src)).blob()
    const src = URL.createObjectURL(source)
    try {
      const frames = Array.from({ length: 48 }, (_, i) => ({
        ...step,
        src,
        time: i,
        title: 'Step ' + (i + 1),
      }))
      const opt = { title: 'Stress test', locale: 'en' as const, credit: false }
      const sheet = await window.reel.makeSheet(frames, opt)
      const png = await createImageBitmap(sheet)
      const pixels = png.width * png.height
      png.close()
      const gif = await window.reel.makeGif(frames, opt)
      const decoder = new ImageDecoder({ data: await gif.arrayBuffer(), type: gif.type })
      await decoder.tracks.ready
      const count = decoder.tracks.selectedTrack!.frameCount
      const last = await decoder.decode({ frameIndex: 47 })
      last.image.close()
      decoder.close()
      return { pixels, count, bytes: gif.size, retained: (await fetch(src)).ok }
    } finally {
      URL.revokeObjectURL(src)
    }
  })
  expect(sizes.pixels).toBeLessThanOrEqual(14_000_000)
  expect(sizes.count).toBe(48)
  expect(sizes.bytes).toBeLessThan(900_000)
  expect(sizes.retained).toBe(true)
})
