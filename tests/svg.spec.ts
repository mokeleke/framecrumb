import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

test.use({ trace: 'off' })

const png = createRequire(import.meta.url)('pngjs').PNG.sync as { read(input: Buffer): { data: Buffer } }
function changed(a: Buffer, b: Buffer) {
  expect(a.length).toBe(b.length)
  let count = 0
  // Separate <img> elements can round interpolated channels differently.
  for (let i = 0; i < a.length; i += 4)
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 2)
      count++
  return count
}

test('SVG embeds only repainted pixels, carries masks across changes and supports cancellation', async ({
  page,
}) => {
  const js = buildSync({
    entryPoints: ['src/exports.ts'],
    bundle: true,
    format: 'iife',
    globalName: 'svgTest',
    write: false,
  }).outputFiles[0].text
  const requests: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  await page.context().setOffline(true)
  await page.addScriptTag({ content: js })
  const stats = await page.evaluate(async () => {
    const { generate } = (window as unknown as { svgTest: typeof import('../src/exports.ts') }).svgTest
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 500
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 800, 500)
    ctx.fillStyle = '#ff00cc'
    ctx.fillRect(330, 210, 130, 80)
    const text = 'She said "go" & <script>UNTRUSTED</script>'
    const base = {
      id: 'a',
      width: 800,
      height: 500,
      time: null,
      title: text,
      note: '',
      src: canvas.toDataURL(),
    }
    ctx.fillStyle = 'blue'
    ctx.fillRect(600, 110, 90, 40)
    const guide = {
      title: text,
      steps: [
        { ...base, marks: [{ kind: 'mask' as const, x: 0.4, y: 0.4, w: 0.2, h: 0.2 }] },
        { ...base, id: 'b', marks: [], src: canvas.toDataURL() },
      ],
    }
    const opt = { locale: 'en' as const, credit: false, zoomChanges: true, delayMs: 1600, width: 600 }
    const progress: number[] = []
    const { file, closeups } = await generate(guide, 'svg', { ...opt, onProgress: (n) => progress.push(n) })
    const xml = await file.text()
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
    const layers = [...doc.querySelectorAll('image')]
    const exposed: number[] = [],
      masked: number[] = []
    for (const layer of layers) {
      const image = new Image()
      image.src = layer.getAttribute('href')!
      await image.decode()
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      ctx.drawImage(image, 0, 0)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let pink = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 200 && data[i + 1] < 65 && data[i + 2] > 150) pink++
      exposed.push(pink)
      // This guide has a 960 × 736 viewBox, with the screenshot starting at y=58.
      const center = ctx.getImageData(canvas.width / 2, (canvas.width * 358) / 960, 1, 1).data
      masked.push(Math.max(center[0], center[1], center[2]))
    }
    const controller = new AbortController()
    const cancelled = await generate(guide, 'svg', {
      ...opt,
      signal: controller.signal,
      onProgress: (n) => {
        if (n > 0.4) controller.abort()
      },
    }).then(
      () => false,
      (e) => e.name === 'AbortError',
    )
    return {
      exposed,
      masked,
      closeups,
      cancelled,
      progress,
      type: file.type,
      unsafe: doc.querySelectorAll('script,foreignObject,parsererror').length,
      external: [...doc.querySelectorAll('[href]')].filter(
        (e) => !/^(?:#|data:image\/(?:png|webp);base64,)/.test(e.getAttribute('href')!),
      ).length,
      leaked: xml.includes('UNTRUSTED') || guide.steps.some((s) => xml.includes(s.src)),
    }
  })
  expect(stats.type).toBe('image/svg+xml')
  expect(stats.exposed).toEqual([0, 0])
  expect(Math.max(...stats.masked)).toBeLessThan(60)
  expect(stats.closeups).toBe(1)
  expect(stats.unsafe + stats.external).toBe(0)
  expect(stats.leaked).toBe(false)
  expect(stats.cancelled).toBe(true)
  expect(stats.progress.at(-1)).toBe(1)
  expect(stats.progress.every((v, i, a) => !i || v >= a[i - 1])).toBe(true)
  expect(requests).toEqual([])
})

test('a README can show a loop, two distinct stills and a reduced-motion version from one file', async ({
  page,
}) => {
  const svg = await readFile('examples/motion/steps.svg')
  await page.route('**/steps.svg*', (r) =>
    r.fulfill({
      body: svg,
      contentType: 'image/svg+xml',
      headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
    }),
  )
  await page.route('**/readme', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<style>img{display:block;width:400px;height:317px}</style>
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="./steps.svg#still"><img src="./steps.svg" alt="Loop"></picture>
  <img src="./steps.svg#step-1" alt="Open"><img src="./steps.svg#step-4" alt="Done">`,
    }),
  )
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/readme')
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())))
  const snap = async (label: string) =>
    png.read(await page.getByAltText(label, { exact: true }).screenshot()).data
  const first = await snap('Open'),
    last = await snap('Done')
  expect(changed(first, last)).toBeGreaterThan(1000)
  const start = await snap('Loop')
  await expect.poll(async () => changed(start, await snap('Loop')), { timeout: 10000 }).toBeGreaterThan(1000)
  expect(first.equals(await snap('Open'))).toBe(true)
  expect(last.equals(await snap('Done'))).toBe(true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(async () => changed(first, await snap('Loop')), { timeout: 10000 }).toBe(0)
  const reduced = await snap('Loop')
  expect(changed(first, reduced)).toBe(0)
  // Wait beyond a complete step so that a loop on its first frame cannot pass.
  await page.waitForTimeout(1850)
  expect(reduced.equals(await snap('Loop'))).toBe(true)
  expect(last.equals(await snap('Done'))).toBe(true)
})

test('the CLI renders a repeatable zoom SVG and keeps GIF budgets specific to GIF', async ({
  browserName,
}, info) => {
  test.skip(browserName !== 'chromium', 'The CLI always uses Chromium.')
  const path = info.outputPath('demo.svg')
  const run = (...more: string[]) =>
    promisify(execFile)(
      process.execPath,
      [
        'bin/framecrumb.mjs',
        'examples/playwright/checklist.zip',
        '--config',
        'examples/playwright/steps.json',
        '--width',
        '800',
        '--delay',
        '1600',
        '--zoom',
        '-o',
        path,
        ...more,
      ],
      { windowsHide: true },
    )
  await run()
  const before = await readFile(path, 'utf8')
  expect(before).toContain('dur="6400ms"')
  expect(before.match(/<image /g)).toHaveLength(4)
  expect(before).toContain('id="step-4"')
  expect(before).toContain('<animateTransform')
  await run('--check')
  await expect(run('--max-gif-mb', '1')).rejects.toThrow(/requires a .gif output/)
  await expect(run('--zoom-changes')).rejects.toThrow(/either --zoom/)
  await expect(run('--delay', '900')).rejects.toThrow(/1000 ms/)
  expect(await readFile(path, 'utf8')).toBe(before)
})
