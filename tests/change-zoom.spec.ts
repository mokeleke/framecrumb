import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'

test.use({ trace: 'off' })
const app = pathToFileURL(resolve('dist/index.html')).href
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

async function download(page: Page, name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
  return readFile(await file.path())
}

async function project(page: Page, variant: boolean) {
  const json = await page.evaluate((variant) => {
    const frames = [0, 1, 2].map((i) => {
      const c = document.createElement('canvas')
      c.width = 960
      c.height = 600
      const ctx = c.getContext('2d')!
      ctx.fillStyle = i === 1 ? (variant ? '#faff00' : '#ff00f1') : 'white'
      ctx.fillRect(0, 0, 960, 600)
      // The first image carries the only redaction. All three contain a secret.
      ctx.fillStyle = variant ? '#ee00e3' : '#13ffff'
      ctx.fillRect(135, 94, 100, 42)
      // A stable blue reference and a small green-to-red change remain visible.
      ctx.fillStyle = '#1845f8'
      ctx.fillRect(563, 333, 21, 25)
      ctx.fillStyle = i === 2 ? '#dc2414' : '#0aca39'
      ctx.fillRect(601, 339, 58, 27)
      return {
        src: c.toDataURL(),
        title: i === 1 ? (variant ? 'EXCLUDED FRAME' : 'PRIVATE') : '',
        time: i * 0.04 + 1.0,
        note: variant ? 'DO NOT INCLUDE' : 'a different private note',
        marks: [],
        burned: i === 0 ? [{ x: 0.08, y: 0.07, w: 0.24, h: 0.25 }] : [],
      }
    })
    return JSON.stringify({ format: 'framecrumb', version: 1, title: 'Delivery status', frames })
  }, variant)
  await page
    .getByTestId('files')
    .setInputFiles({ name: 'local-only.crumb', mimeType: 'application/json', buffer: Buffer.from(json) })
  await expect(page.locator('.step-row')).toHaveCount(3)
  await button(page, 'Export').click()
  await page.locator('.report-trigger').click()
  const frames = page.locator('.report-select button')
  await expect(page.locator('.report-paper img')).toBeVisible()
  await frames.nth(1).click()
  await expect(frames.nth(1)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.report-paper img')).toBeVisible()
  await page
    .locator('.report-modal textarea')
    .first()
    .fill(variant ? 'INTERNAL ONLY' : 'DO NOT SHARE')
  await button(page, 'Preview GIF').click()
  await expect(page.locator('.gif-preview img')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.gif-preview')).toContainText('Zoomed in on one change.')
  const file = await download(page, 'Download GIF')
  await button(page, 'Back to report').click()
  await expect(frames.nth(1)).toHaveAttribute('aria-pressed', 'false')
  const zip = unzipSync(new Uint8Array(await download(page, 'Save ZIP')))
  expect(Object.keys(zip).sort()).toEqual(['frames.png', 'report.md'])
  expect(Buffer.from(zip['report.md']).toString()).toContain(variant ? 'INTERNAL ONLY' : 'DO NOT SHARE')
  return { file, png: Buffer.from(zip['frames.png']) }
}

test('report GIF and PNG ignore private notes, omitted frames and secrets masked on only one step', async ({
  browser,
  browserName,
}) => {
  const context = await browser.newContext({ offline: true, viewport: { width: 900, height: 760 } })
  try {
    const pages = await Promise.all([context.newPage(), context.newPage()])
    const calls: string[] = []
    context.on('request', (r) => {
      if (/^https?:/.test(r.url())) calls.push(r.url())
    })
    for (const page of pages) await page.goto(app + '?lang=en')
    const first = await project(pages[0], false)
    const second = await project(pages[1], true)
    expect(hash(first.file)).toEqual(hash(second.file))
    expect(hash(first.png)).toEqual(hash(second.png))
    expect(calls).toEqual([])
    if (browserName !== 'chromium') return
    const stats = await pages[0].evaluate(async (base64) => {
      const decoder = new ImageDecoder({
        type: 'image/gif',
        data: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
      })
      await decoder.tracks.ready
      const frames = decoder.tracks.selectedTrack!.frameCount
      const c = document.createElement('canvas'),
        ctx = c.getContext('2d', { willReadFrequently: true })!
      let duration = 0,
        leaked = 0
      const holds = []
      for (let i = 0; i < frames; ++i) {
        const { image } = await decoder.decode({ frameIndex: i })
        c.width = image.displayWidth
        c.height = image.displayHeight
        ctx.drawImage(image, 0, 0)
        const delay = (image.duration ?? 0) / 1000
        duration += delay
        image.close()
        const data = ctx.getImageData(0, 50, c.width, 497).data
        let area = 0,
          green = 0,
          red = 0,
          x = 0,
          y = 0
        for (let j = 0; j < data.length; j += 4) {
          const r = data[j],
            g = data[j + 1],
            b = data[j + 2]
          if (
            (r > 185 && b > 180 && g < 80) ||
            (r < 75 && g > 185 && b > 185) ||
            (r > 200 && g > 200 && b < 65)
          )
            leaked++
          if (r < 75 && b > 190 && g < 110) {
            area++
            x += (j / 4) % c.width
            y += Math.floor(j / 4 / c.width)
          }
          if (r < 65 && g > 150 && b < 95) green++
          if (r > 170 && g < 75 && b < 60) red++
        }
        if (delay >= 200) holds.push({ area, x: x / area, y: y / area, green, red })
      }
      decoder.close()
      return { duration, leaked, frames, holds }
    }, first.file.toString('base64'))
    expect(stats.duration).toBe(3200)
    expect(stats.leaked).toBe(0)
    expect(stats.frames).toBeGreaterThan(10)
    expect(stats.holds).toHaveLength(4)
    const [wide, before, after, end] = stats.holds
    expect(before.area).toBeGreaterThan(3 * wide.area)
    expect(before.green).toBeGreaterThan(1000)
    expect(after.red).toBeGreaterThan(1000)
    expect(end.area).toBeCloseTo(wide.area, -1)
    expect(Math.abs(before.x - after.x)).toBeLessThan(1)
    expect(Math.abs(before.y - after.y)).toBeLessThan(1)
  } finally {
    await context.close()
  }
})

test('a recorded flash has a separate downloadable GIF preview and keeps the report on narrow screens', async ({
  page,
}) => {
  await page.context().setOffline(true)
  await page.setViewportSize({ width: 355, height: 755 })
  await page.goto(app + '?lang=zh&demo=moment')
  await button(page, '提取变化画面').click({ timeout: 25000 })
  await button(page, '预览 GIF').click({ timeout: 25000 })
  const dialog = page.locator('.gif-preview')
  await expect(dialog.locator('img')).toBeVisible({ timeout: 20000 })
  await expect(dialog).toContainText('已放大 2 次画面变化')
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  await button(page, '查看首帧').click()
  await expect(dialog.locator('img')).toHaveAttribute('src', /^data:image\/png/)
  const file = await download(page, '下载 GIF')
  expect(file.subarray(0, 3).toString()).toBe('GIF')
  expect(file.length).toBeLessThanOrEqual(5_000_000)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.report-paper img')).toBeVisible()
  const frames = page.locator('.report-select button')
  await frames.nth(2).click()
  await frames.nth(1).click()
  await expect(button(page, '预览 GIF')).toHaveCount(0)
  await expect(page.locator('.report-paper img')).toBeVisible()
})

test('a trace can switch between hotspot and change zoom, preserve the choice and re-enable hotspots', async ({
  page,
}) => {
  await page.context().setOffline(true)
  await page.goto(app + '?lang=en&demo=trace')
  await expect(page.locator('.step-row')).toHaveCount(4)
  await button(page, 'Export').click()
  await page.locator('.export-option.gif').click()
  const mode = page.getByRole('combobox', { name: 'Zoom target' })
  await mode.selectOption('changes')
  await expect(page.getByRole('checkbox', { name: 'Zoom in on changes' })).toBeChecked()
  await button(page, 'Preview GIF').click()
  await expect(page.locator('.gif-preview img')).toBeVisible({ timeout: 25000 })
  await button(page, 'Adjust settings').click()
  await expect(mode).toHaveValue('changes')
  await mode.selectOption('hotspots')
  await expect(page.getByRole('checkbox', { name: 'Zoom in on hotspots' })).toBeChecked()
})

test('one visual comparison can be replayed as a GIF without leaving the report', async ({ page }) => {
  await page.context().setOffline(true)
  await page.setViewportSize({ width: 355, height: 728 })
  await page.goto(app + '?lang=en&demo=compare')
  await button(page, 'Try an example').click()
  await button(page, 'Preview GIF').click({ timeout: 15000 })
  const preview = page.locator('.gif-preview')
  await expect(preview.locator('img')).toBeVisible()
  await expect(preview).toContainText('private details')
  await expect(preview).not.toContainText('ZIP')
  const file = await download(page, 'Download GIF')
  expect(file.subarray(0, 3).toString()).toBe('GIF')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(page.locator('.report-preview iframe')).toBeVisible()
  const report = page.locator('.report-preview')
  expect(await report.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const png = await download(page, 'Save PNG')
  expect(png.readUInt32BE(0)).toBe(0x89504e47)
})

test('change zoom works on the unannotated flash recording, saved times and a clean recheck', async ({}, info) => {
  const run = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      ['bin/framecrumb.mjs', 'examples/flash/inbox.webm', '--zoom-changes', ...args],
      { windowsHide: true },
    )
  const file = info.outputPath('zoom.gif'),
    config = info.outputPath('at.json')
  const args = ['--no-pins', '--max-gif-mb', '1', '-o', file]
  await expect(run(...args, '--zoom')).rejects.toThrow(/either --zoom/)
  await expect(run(...args, '--delay', '500')).rejects.toThrow(/1000 ms/)
  await expect(run('-o', info.outputPath('oops.html'))).rejects.toThrow(/\.gif or \.svg output/)
  const saved = await run(...args, '--find-flash', '--write-config', config)
  expect(saved.stdout).toContain('Zoomed in on 2 changes.')
  const bytes = await readFile(file)
  expect(bytes.length).toBeLessThanOrEqual(1_000_000)
  expect(bytes.subarray(0, 3).toString()).toBe('GIF')
  await run(...args, '--config', config, '--check')
})
