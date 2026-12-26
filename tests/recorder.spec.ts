import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

/** Replace only the browser's picker in the test context. MediaRecorder,
 * encoding, track lifecycle, user interface and decoding are real. */
async function fixture(page: Page) {
  await page.addInitScript(() => {
    const state = { ended: false, audio: true, count: 0 }
    Object.assign(window, { captureFixture: state })
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: async (options: DisplayMediaStreamOptions) => {
        state.count++
        state.ended = false
        state.audio = Boolean(options.audio)
        const c = document.createElement('canvas')
        c.width = 540
        c.height = 320
        const ctx = c.getContext('2d')!
        let tick = 0
        const draw = () => {
          const n = Math.min(2, Math.floor(tick++ / 14))
          ctx.fillStyle = ['#205298', '#377a49', '#9c4523'][n]
          ctx.fillRect(0, 0, c.width, c.height)
          ctx.fillStyle = 'white'
          ctx.font = 'bold 36px sans-serif'
          ctx.fillText('Screen ' + (n + 1), 60, 150)
        }
        draw()
        const stream = c.captureStream(12)
        const track = stream.getVideoTracks()[0]
        const clock = setInterval(() => {
          if (track.readyState === 'ended') {
            clearInterval(clock)
            state.ended = true
          } else draw()
        }, 80)
        return stream
      },
    })
  })
  await page.goto('/?lang=en')
}
const status = async (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { captureFixture: { ended: boolean; audio: boolean; count: number } })
        .captureFixture,
  )
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('capture uses no audio, releases tracks on discard and offers the original after extraction', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium canvas capture fixture.')
  await fixture(page)
  await button(page, 'Record screen').click()
  await expect(page.getByRole('region', { name: 'Recording' })).toBeVisible()
  await expect(page.locator('.home')).toHaveAttribute('inert', '')
  expect(await status(page)).toMatchObject({ audio: false, count: 1 })
  await button(page, 'Discard').click()
  await expect.poll(async () => (await status(page)).ended).toBe(true)
  await expect(button(page, 'Choose files')).toBeEnabled()
  await button(page, 'Record screen').click()
  await expect(page.locator('.record-status code')).toHaveText('00:03')
  await button(page, 'Stop & extract').click()
  await expect(button(page, 'Choose frame')).toBeVisible()
  await expect.poll(async () => (await status(page)).ended).toBe(true)
  expect(await page.locator('.step-row').count()).toBeGreaterThanOrEqual(2)
  await button(page, 'Choose frame').click()
  await expect(page.getByText('Original recording · Unmasked')).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Save original').click()])
  expect(download.suggestedFilename()).toMatch(/^recording\.(webm|mp4)$/)
  const video = await readFile(await download.path())
  expect(video.length).toBeGreaterThan(2000)
  await button(page, 'Close').click()
  await expect(button(page, 'Preview')).toBeEnabled()
})

test('declining the browser picker keeps file import available', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium mediaDevices interface.')
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      throw new DOMException('Refused', 'NotAllowedError')
    }
  })
  await page.goto('/?lang=zh')
  await button(page, '录制屏幕').click()
  await expect(page.getByRole('alert')).toContainText('没有开始录屏')
  await expect(button(page, '选择文件')).toBeEnabled()
  await button(page, '编辑示例').click()
  await expect(page.locator('.step-row')).toHaveCount(4)
})
