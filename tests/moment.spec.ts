import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'

test.use({ trace: 'off' })
const app = pathToFileURL(resolve('dist/index.html')).href
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pngReader = createRequire(import.meta.url)('pngjs').PNG.sync as {
  read(bytes: Buffer): { width: number; height: number; data: Buffer }
}
// Decode the downloaded file independently of the preview and its browser canvas.
function checkSwitchPNG(file: Buffer) {
  const { width, height, data } = pngReader.read(file)
  expect(width).toBe(1664)
  expect(height).toBeGreaterThan(650)
  const counts = [40, 576, 1112].map((left) => {
    let green = 0
    for (let y = height - 220; y < height - 75; y++) {
      for (let x = left + 15; x < left + 497; x++) {
        const i = (y * width + x) * 4
        if (data[i + 1] - data[i] > 55 && data[i + 1] - data[i + 2] > 16) green++
      }
    }
    return green
  })
  expect(
    counts.map((n) => n > 300),
    `Downloaded PNG · green pixels: ${counts.join(', ')}`,
  ).toEqual([false, true, false])
  return createHash('sha256').update(data).digest('hex')
}

function checkMaskedPNG(file: Buffer) {
  const { width, height, data } = pngReader.read(file)
  expect(width).toBe(1664)
  expect(height).toBeGreaterThan(650)
  for (const x of [296, 832, 1368]) {
    const from = (321 * width + x) * 4
    expect(Array.from(data.subarray(from, from + 4))).toEqual([23, 26, 33, 255])
  }
  // The entire sheet is drawn on opaque paper, including the three close-ups.
  expect(data.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true)
  return createHash('sha256').update(data).digest('hex')
}

async function pixels(page: Page) {
  const preview = page.locator('.report-paper img')
  await expect(preview).toBeVisible({ timeout: 26000 })
  return preview.evaluate(async (node) => {
    const img = node as HTMLImageElement
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    // WebKit can return a transparent canvas for a displayed PNG just after decode().
    // The report always has opaque paper. Wait only for the first paint, never for a
    // particular switch state. The downloaded file is checked with a separate decoder.
    for (let attempt = 0; ; attempt++) {
      context.drawImage(img, 0, 0)
      if (context.getImageData(0, 0, 1, 1).data[3] !== 0) break
      if (attempt === 12) throw new Error('The report preview did not paint its opaque background.')
      await new Promise(requestAnimationFrame)
    }
    const panels = [40, 576, 1112].map((left) => {
      // Inspect actual pixels in the enlarged switch, independent of headings.
      const data = context.getImageData(left + 15, canvas.height - 220, 482, 145).data
      let green = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 1] - data[i] > 55 && data[i + 1] - data[i + 2] > 16) green++
      }
      return { green, center: Array.from(context.getImageData(left + 256, 321, 1, 1).data) }
    })
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', rgba))
    const digest = Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('')
    const result = { width: canvas.width, height: canvas.height, panels, digest }
    canvas.width = 1
    return result
  })
}

for (const locale of ['en', 'zh'] as const) {
  test(
    'a short switch reset becomes an offline issue image and a matching Markdown file in ' + locale,
    async ({ page, context }) => {
      const zh = locale === 'zh'
      const t = (en: string, cn: string) => (zh ? cn : en)
      if (zh) await page.setViewportSize({ width: 375, height: 800 })
      await context.setOffline(true)
      const calls: string[] = []
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) calls.push(r.url())
      })
      // Keep the operating-system clipboard out of automated checks.
      await page.addInitScript(() =>
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            write: async (items: ClipboardItem[]) => {
              document.body.dataset.types = JSON.stringify(items.map((item) => item.types))
              const blob = await items[0].getType('image/png')
              const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))
              document.body.dataset.png = Array.from(bytes, (byte) =>
                byte.toString(16).padStart(2, '0'),
              ).join('')
            },
            writeText: async (text: string) => {
              document.body.dataset.copied = text
            },
          },
        }),
      )
      await page.goto(app + '?lang=' + locale + '&demo=moment')
      await expect(page.locator('.moment-modal[open]')).toBeVisible()
      expect(
        await page
          .locator('.demo-screen .hotspot')
          .evaluate((node) => getComputedStyle(node, '::after').animationName),
      ).toBe('none')
      await button(page, t('Find changes', '提取变化画面')).click({ timeout: 26000 })
      const output = await pixels(page)
      const [original] = await Promise.all([page.waitForEvent('download'), button(page, 'PNG').click()])
      expect(output.digest).toBe(checkSwitchPNG(await readFile(await original.path())))
      expect(output.width).toEqual(1664)
      expect(output.height).toBeGreaterThan(650)
      const frames = page.locator('.report-select button')
      const labels = await frames.allTextContents()
      expect(
        output.panels.map((panel) => panel.green > 300),
        JSON.stringify({ labels, output }),
      ).toEqual([false, true, false])
      await expect(frames).toHaveCount(3)
      await expect(frames.nth(1)).toContainText('00:01.250')
      await page.locator('.report-paper button').click()
      await expect(page.locator('.strip-zoom')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('.strip-zoom')).toHaveCount(0)
      await expect(page.locator('.report-modal')).toBeVisible()
      await page
        .getByRole('textbox', { name: t('Observed', '实际结果'), exact: true })
        .fill('Flashes <img src=x> @example')
      // The preview is rebuilt on both clicks. It must not move the buttons
      // away from the pointer or resize them as check marks change.
      const geometry = () =>
        frames.nth(1).evaluate((el) => {
          const box = el.getBoundingClientRect()
          const panel = el.closest('.report-visual')!.getBoundingClientRect()
          return [box.x - panel.x, box.y - panel.y, box.width, box.height].map(Math.round)
        })
      const initial = await geometry()
      await page.locator('.report-under input').uncheck()
      expect(await geometry()).toEqual(initial)
      await frames.nth(1).click()
      await expect(frames.nth(1)).toHaveAttribute('aria-pressed', 'false')
      expect(await geometry()).toEqual(initial)
      await button(page, t('Copy text', '复制文字')).click()
      const short = await page.locator('body').getAttribute('data-copied')
      expect(short).not.toMatch(/Framecrumb|00:01\.250|<img|@example|frames\.png/)
      expect(short).toContain('Flashes &lt;img src=x&gt; &#64;example')
      expect(await geometry()).toEqual(initial)
      await frames.nth(1).click()
      await expect(frames.nth(1)).toHaveAttribute('aria-pressed', 'true')
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        button(page, t('Save ZIP', '保存 ZIP')).click(),
      ])
      const zip = unzipSync(await readFile(await download.path()))
      expect(Object.keys(zip).sort()).toEqual(['frames.png', 'report.md'])
      checkSwitchPNG(Buffer.from(zip['frames.png']))
      const body = new TextDecoder().decode(zip['report.md'])
      expect(body).toContain('](frames.png)')
      expect(body).toContain('00:01.250')
      expect(body).not.toMatch(/reset\.webm|blob:|data:image|Framecrumb|<img|@example/)
      const [png] = await Promise.all([page.waitForEvent('download'), button(page, 'PNG').click()])
      expect((await readFile(await png.path())).equals(zip['frames.png'])).toBeTruthy()
      await button(page, t('Edit & redact', '编辑和遮挡')).click()
      await page.getByLabel(t('Step image', '步骤截图'), { exact: true }).focus()
      await page.keyboard.press('r')
      await page.keyboard.press('Enter')
      await button(page, t('Export', '导出')).click()
      await page.locator('.report-trigger').click()
      await expect(page.getByRole('textbox', { name: t('Observed', '实际结果'), exact: true })).toHaveValue(
        'Flashes <img src=x> @example',
      )
      await expect(page.locator('.report-under input')).not.toBeChecked()
      const [maskedDownload] = await Promise.all([page.waitForEvent('download'), button(page, 'PNG').click()])
      const saved = await readFile(await maskedDownload.path())
      const maskedDigest = checkMaskedPNG(saved)
      const copiedImage = page.locator('.report-copy')
      const root = page.locator('body')
      await expect(root).not.toHaveAttribute('data-png', /.+/)
      await button(page, t('Copy image', '复制图片')).focus()
      await page.keyboard.press('Enter')
      await expect(copiedImage).toBeFocused()
      await expect(copiedImage).toHaveText(t('Copied', '已复制'))
      await expect(root).toHaveAttribute('data-types', '[["image/png"]]')
      await expect(root).toHaveAttribute('data-png', createHash('sha256').update(saved).digest('hex'))
      await expect(root).toHaveAttribute('data-copied', short!)
      const masked = await pixels(page)
      expect(masked.digest).toBe(maskedDigest)
      for (const frame of masked.panels) expect(frame.center).toEqual([23, 26, 33, 255])
      const [maskedZip] = await Promise.all([
        page.waitForEvent('download'),
        button(page, t('Save ZIP', '保存 ZIP')).click(),
      ])
      expect(saved.equals(unzipSync(await readFile(await maskedZip.path()))['frames.png'])).toBe(true)
      expect(calls).toEqual([])
    },
  )
}

test('changing a recording clears unrelated example text and handles clipboard denial and a quiet interval', async ({
  page,
  context,
}) => {
  await context.setOffline(true)
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.goto(app + '?lang=en')
  await button(page, 'Video to bug report').click()
  const input = page.locator('.moment-modal input[type=file]')
  await input.setInputFiles({ name: 'empty.webm', buffer: Buffer.alloc(0), mimeType: 'video/webm' })
  await expect(page.locator('.moment-error')).toBeVisible()
  await expect(button(page, 'Find changes')).toBeDisabled()
  await input.setInputFiles({
    name: 'confidential-user-name.webm',
    mimeType: 'video/webm',
    buffer: await readFile('examples/moment/reset.webm'),
  })
  await expect(button(page, 'Find changes')).toBeEnabled({ timeout: 25000 })
  await page.locator('.moment-controls select').selectOption('0.5')
  await page.locator('.moment-body video').evaluate((el) => {
    ;(el as HTMLVideoElement).currentTime = 0
  })
  await expect(page.locator('.moment-nudge span')).toHaveText('00:00.000')
  await button(page, 'Forward 40 milliseconds').click()
  await expect(page.locator('.moment-nudge span')).toHaveText('00:00.040')
  await button(page, 'Find changes').click()
  await expect(page.locator('.report-notice')).toContainText('No distinct change', { timeout: 25000 })
  for (const label of ['Title', 'Steps to reproduce', 'Observed', 'Expected']) {
    await expect(page.getByLabel(label, { exact: true })).toHaveValue('')
  }
  await page.getByLabel('Observed', { exact: true }).fill('A short reset')
  await button(page, 'Copy image').click()
  await expect(page.locator('.report-image-error')).toHaveText(/couldn’t copy/i)
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download PNG').click()])
  const fallback = await readFile(await download.path())
  const [regular] = await Promise.all([page.waitForEvent('download'), button(page, 'PNG').click()])
  expect(fallback.equals(await readFile(await regular.path()))).toBe(true)
  await button(page, 'Copy text').click()
  await expect(page.locator('.report-image-error')).toHaveCount(0)
  await expect(page.locator('.report-fields [role=alert]')).toBeVisible()
  const text = await page.getByLabel('Report Markdown').inputValue()
  expect(text).toContain('A short reset')
  expect(text).not.toMatch(/Weekly digest|confidential|reset\.webm/)
  await button(page, 'Adjust time').click()
  await expect(page.locator('.moment-nudge span')).toHaveText('00:00.040')
  await expect(button(page, 'Find changes')).toBeEnabled({ timeout: 25000 })
  await button(page, 'Find changes').click()
  await expect(page.getByRole('textbox', { name: 'Observed', exact: true })).toHaveValue('A short reset', {
    timeout: 25000,
  })
  const choices = page.locator('.report-select button[aria-pressed=true]')
  while (await choices.count()) await choices.first().click()
  await expect(button(page, 'PNG')).toBeDisabled()
  await expect(button(page, 'Copy image')).toBeDisabled()
  await expect(button(page, 'Save ZIP')).toBeDisabled()
  await expect(page.locator('.report-paper')).toContainText('Select at least')
})
test('a one-frame compositor delay cannot move the start of a short toggle', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Inject a late frame on Chromium’s media clock.')
  await page.context().setOffline(true)
  await page.addInitScript(() => {
    // Exercise the native path even in browsers with a VP9 decoder.
    Object.defineProperty(window, 'VideoDecoder', { value: undefined })
    // Reproduce a completed seek with the *previous* decoded picture still on
    // screen. Hold the real, already-decoded frame for just one extra read.
    const Native = window.VideoFrame
    let previous: VideoFrame | undefined
    let injected = false
    window.VideoFrame = new Proxy(Native, {
      construct(target, args) {
        const input = args[0]
        const frame = Reflect.construct(target, args) as VideoFrame
        if (!(input instanceof HTMLVideoElement) || injected) return frame
        const ms = Math.round(input.currentTime * 1000)
        if (ms === 1130) {
          previous?.close()
          previous = frame.clone()
        }
        if (ms === 1170 && previous) {
          injected = true
          const old = previous
          previous = undefined
          frame.close()
          document.body.dataset.held = String(old.timestamp)
          return old
        }
        return frame
      },
    })
  })
  await page.goto(app + '?lang=zh&demo=moment')
  await page.getByRole('button', { name: '提取变化画面' }).click({ timeout: 26000 })
  const frames = page.locator('.report-select button')
  await expect(frames).toHaveCount(3, { timeout: 26000 })
  await expect(page.locator('body')).toHaveAttribute('data-held', /^\d+$/)
  expect((await pixels(page)).panels.map((panel) => panel.green > 300)).toEqual([false, true, false])
  await expect(frames.nth(0)).toContainText('00:01.130', { timeout: 1000 })
  await expect(frames.nth(1)).toContainText('00:01.250')
  await expect(frames.nth(2)).toContainText('00:01.370')
})
