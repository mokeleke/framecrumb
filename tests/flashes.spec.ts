import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

test.use({ trace: 'off' })

const app = pathToFileURL(resolve('dist/index.html')).href
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const png = createRequire(import.meta.url)('pngjs').PNG.sync as {
  read(bytes: Buffer): { width: number; height: number; data: Buffer }
}

// Check the exported colors in the detail row. A timestamp alone cannot
// prove that the reader actually painted the right picture after seeking.
function marks(bytes: Buffer, type: 'badge' | 'status' | 'switch') {
  const { width, height, data } = png.read(bytes)
  expect(width).toBe(1664)
  if (type === 'status') {
    // In the full frames, both outside panels must contain the green
    // Sent status. A stale opening draft is also missing the red Failed
    // label, so checking the middle frame alone can miss a bad first seek.
    const sent = [40, 576, 1112].map((left) => {
      let green = 0
      for (let y = 355; y < 391; ++y) {
        for (let x = left + 174; x < left + 225; ++x) {
          const i = (y * width + x) * 4
          if (data[i + 1] - data[i] > 30 && data[i] < 165 && data[i + 2] < 176) green++
        }
      }
      return green > 10
    })
    expect(sent).toEqual([true, false, true])
  }
  expect(height).toBeGreaterThan(650)
  return [52, 588, 1124].map((left) => {
    let count = 0
    for (let y = height - 214; y < height - 76; y++) {
      for (let x = left + 12; x < left + 475; x++) {
        const offset = (y * width + x) * 4
        const r = data[offset],
          g = data[offset + 1],
          b = data[offset + 2]
        if (
          type === 'badge'
            ? r > 180 && g > 125 && g - b > 50
            : type === 'status'
              ? r - g > 55 && g < 110 && b < 140
              : g - r > 55 && g - b > 18
        )
          count++
      }
    }
    return count > 80
  })
}
async function save(page: Page) {
  await expect(page.locator('.report-paper img')).toBeVisible({ timeout: 20000 })
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'PNG').click()])
  return readFile(await download.path())
}

test('choose either chat flash offline with the keyboard and keep the notes separate', async ({
  page,
  context,
}) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 360, height: 780 })
  await context.setOffline(true)
  const network: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) network.push(r.url())
  })
  await page.goto(app + '?lang=en&demo=flash')
  const scan = button(page, 'Scan for flashes')
  await scan.click()
  const choices = page.locator('.flash-matches button')
  await expect(choices).toHaveCount(2, { timeout: 25000 })
  await expect(choices.first()).toBeFocused()
  await expect(choices.first()).toContainText('00:03.')
  await expect(choices.last()).toContainText('00:01.')
  const fit = await page.locator('.moment-modal').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
  expect(fit).toBeTruthy()
  await page.keyboard.press('Enter')
  await expect(page.locator('.report-notice')).toContainText('Possible flash at 00:03.')
  const title = page.locator('.report-fields input').first()
  const observed = page.getByRole('textbox', { name: 'Observed', exact: true })
  await title.fill('Delivery state')
  await observed.fill('Failed appears briefly')
  expect(marks(await save(page), 'status')).toEqual([false, true, false])
  await button(page, 'Adjust time').click()
  await expect(choices.first()).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(choices.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(title).toHaveValue('')
  await expect(observed).toHaveValue('')
  expect(marks(await save(page), 'badge')).toEqual([false, true, false])
  await button(page, 'Adjust time').click()
  await expect(choices.last()).toBeFocused()
  await choices.first().click()
  await expect(title).toHaveValue('Delivery state')
  await expect(observed).toHaveValue('Failed appears briefly')
  await button(page, 'Adjust time').click()
  await page.locator('.moment-source input').setInputFiles('examples/moment/reset.webm')
  await expect(choices).toHaveCount(0)
  await scan.click()
  await expect(observed).toHaveValue('')
  await expect(title).toHaveValue('')
  expect(marks(await save(page), 'switch')).toEqual([false, true, false])
  expect(network).toEqual([])
})

test('a cancelled native scan can restart and an ordinary tutorial suggests manual selection', async ({
  page,
  context,
}) => {
  test.setTimeout(90000)
  await context.setOffline(true)
  await page.addInitScript(() => Object.defineProperty(window, 'VideoDecoder', { value: undefined }))
  await page.goto(app + '?lang=zh&demo=moment')
  const scan = button(page, '自动查找闪烁')
  await page.locator('.moment-source input').setInputFiles('examples/recording/sample.webm')
  await scan.click()
  await button(page, '取消').click()
  await expect(scan).toBeEnabled()
  await expect(page.locator('.progress-dialog, .report-modal, .moment-error')).toHaveCount(0)
  await scan.click()
  await expect(page.locator('.moment-scan')).toContainText('未找到明显的闪烁', { timeout: 45000 })
  await expect(page.locator('.moment-scan')).toBeFocused()
  await expect(button(page, '提取变化画面')).toBeEnabled()
  await button(page, '使用示例').click()
  await scan.click()
  await expect(page.locator('.report-notice')).toContainText('示例预填', { timeout: 16000 })
  expect(marks(await save(page), 'switch')).toEqual([false, true, false])
})

test('if the browser accepts the codec but decoding fails, retry the same footage natively', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Exercise Chromium’s optional WebCodecs path.')
  await context.setOffline(true)
  await page.addInitScript(() => {
    VideoDecoder.prototype.decode = () => {
      document.body.dataset.unavailable = '1'
      throw new DOMException('Cannot decode this clip', 'NotSupportedError')
    }
  })
  await page.goto(app + '?lang=en&demo=moment')
  await button(page, 'Scan for flashes').click()
  expect(marks(await save(page), 'switch')).toEqual([false, true, false])
  await expect(page.locator('body')).toHaveAttribute('data-unavailable', '1')
})
