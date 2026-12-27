import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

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

for (const lang of ['en', 'zh'] as const) {
  test(
    'editor copies a motion-aware README snippet and a numbered still from a single offline SVG in ' + lang,
    async ({ page }) => {
      const cn = lang === 'zh'
      const btn = (en: string, zh: string) => page.getByRole('button', { name: cn ? zh : en, exact: true })
      const errors: string[] = []
      await page.context().setOffline(true)
      await page.emulateMedia({ reducedMotion: cn ? 'reduce' : 'no-preference' })
      if (cn) await page.setViewportSize({ width: 375, height: 730 })
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url())
      })
      await page.addInitScript((denied) => {
        const blobs = new Map<string, Blob>()
        const create = URL.createObjectURL.bind(URL),
          revoke = URL.revokeObjectURL.bind(URL)
        URL.createObjectURL = (blob) => {
          const url = create(blob)
          if (blob instanceof Blob && blob.type === 'image/svg+xml') blobs.set(url, blob)
          return url
        }
        URL.revokeObjectURL = (url) => {
          blobs.delete(url)
          revoke(url)
        }
        Object.assign(window, { blobs })
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            async writeText(value: string) {
              if (denied) throw new Error('no clipboard')
              Object.assign(window, { copied: value })
            },
          },
        })
      }, cn)
      const app = pathToFileURL(resolve('dist/index.html')).href
      await page.goto(app + '?lang=' + lang + '&demo=trace')
      await expect(page.locator('.step-row')).toHaveCount(4, { timeout: 20000 })
      if (!cn) await page.locator('.document-title').fill('Use "Open" & <Done> [now]')
      await btn('Export', '导出').click()
      await page.locator('.export-option.gif').click()
      const limit = page.getByRole('combobox', { name: cn ? '体积上限' : 'File limit' })
      await limit.selectOption('1000000')
      const format = page.getByRole('radio', { name: 'SVG' })
      await format.check()
      await expect(limit).toHaveCount(0)
      const zoom = page.getByRole('checkbox', { name: cn ? '放大点击位置' : 'Zoom in on hotspots' })
      await expect(zoom).toBeChecked()
      const options = page.locator('.gif-options select')
      await options.first().selectOption('1600')
      await options.last().selectOption('800')
      await btn('Preview SVG', '预览 SVG').click()
      const img = page.locator('.svg-preview img')
      await expect(img).toBeVisible({ timeout: 20000 })
      const select = page.locator('.svg-frame')
      await expect(select).toHaveValue(cn ? '1' : '0')
      if (cn) await select.selectOption('0')
      await img.evaluate((i: HTMLImageElement) => i.decode())
      const previewUrl = await img.evaluate((i: HTMLImageElement) => i.src.split('#')[0])
      const bytes = await page.evaluate(async () => {
        const { blobs } = window as unknown as { blobs: Map<string, Blob> }
        if (blobs.size !== 1) throw Error('Expected one preview SVG')
        return await [...blobs.values()][0].text()
      })
      expect(bytes).toContain('dur="6400ms"')
      const copied = async (selector: string) => {
        await btn('Copy Markdown', '复制 Markdown').click()
        if (!cn) {
          await expect(page.locator('[role=status]').filter({ hasText: 'Markdown copied' })).toBeVisible()
          return page.evaluate(() => (window as unknown as { copied: string }).copied)
        }
        const box = page.locator('.gif-tip ' + selector)
        await expect(box).toBeVisible()
        await expect(box).toBeFocused()
        expect(
          await box.evaluate(
            (el: HTMLInputElement) => el.selectionEnd! - el.selectionStart! === el.value.length,
          ),
        ).toBe(true)
        return box.inputValue()
      }
      const loop = await copied('textarea')
      expect(loop).toContain('media="(prefers-reduced-motion: reduce)"')
      if (!cn) expect(loop).toContain('alt="Use &quot;Open&quot; &amp; &lt;Done&gt; [now]"')
      await select.selectOption('4')
      await expect(img).toHaveAttribute('src', /#step-4$/)
      await img.evaluate((i: HTMLImageElement) => i.decode())
      const still = await copied('input')
      expect(still).toMatch(/^!\[.+\]\(\.\/.+\.svg#step-4\)$/)
      const save = btn('Download SVG', '下载 SVG')
      await expect(save).toBeInViewport({ ratio: 0.95 })
      const [download] = await Promise.all([page.waitForEvent('download'), save.click()])
      const filename = download.suggestedFilename()
      expect(loop).toContain('srcset="./' + filename + '#still"')
      expect(loop).toContain('src="./' + filename + '"')
      expect(still).toContain('./' + filename + '#step-4')
      expect((await readFile(await download.path(), 'utf8')) === bytes).toBe(true)
      await btn('Adjust settings', '调整设置').click()
      await expect(format).toBeChecked()
      await expect(zoom).toBeChecked()
      await expect(options.first()).toHaveValue('1600')
      await expect(options.last()).toHaveValue('800')
      // The download has a separate URL that lives for another minute.
      await expect
        .poll(() =>
          page.evaluate(
            (url) => (window as unknown as { blobs: Map<string, Blob> }).blobs.has(url),
            previewUrl,
          ),
        )
        .toBe(false)
      expect(errors).toEqual([])
    },
  )
}
