import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createGuide } from 'framecrumb/playwright'

// The same test checks the downloaded file and makes the illustrated guide.
// Capture before the click so the instructions show the control to press.
export async function checkExport(page, app, locale = 'en') {
  const t = (en, zh) => (locale === 'zh' ? zh : en)
  const button = (en, zh) => page.getByRole('button', { name: t(en, zh), exact: true })
  const tour = createGuide(page, { title: t('Make a GIF under 1 MB', '导出不超过 1 MB 的 GIF') })
  await page.goto(app + '?lang=' + locale + '&demo=trace')
  await page.locator('.step-row').nth(3).waitFor()
  await page.evaluate(() => document.fonts.ready)
  const dismiss = button('Dismiss', '知道了')
  if (await dismiss.isVisible()) await dismiss.click()
  await page
    .getByRole('group', { name: t('Step image', '步骤截图') })
    .locator('img')
    .evaluate((img) => img.decode())
  const open = button('Export', '导出')
  await tour.capture(t('Open the export menu', '打开导出菜单'), { target: open.locator('svg') })
  await open.click()

  const gif = page.locator('.export-option.gif')
  await gif.waitFor()
  await tour.capture(t('Choose Animated GIF', '选择 GIF 动图'), { target: gif.locator('.file-icon') })
  await gif.click()
  const zoom = page.getByRole('checkbox', { name: t('Zoom in on hotspots', '放大点击位置') })
  await zoom.waitFor()
  await tour.capture(t('Zoom in on each click', '放大每一处点击位置'), { target: zoom })
  await zoom.check()

  const limit = page.getByRole('combobox', { name: t('File limit', '体积上限') })
  await tour.capture(t('Set the file limit to 1 MB', '将体积上限设为 1 MB'), { target: limit })
  await limit.selectOption('1000000')
  const preview = button('Preview GIF', '预览 GIF')
  await tour.capture(t('Preview the smaller file', '预览压缩后的动图'), { target: preview })
  await preview.click()

  // Pause at a known frame so repeated runs capture the same point in the loop.
  await button('Show first frame', '查看首帧').click({ timeout: 45000 })
  await page.locator('.gif-preview img[src^="data:image/png"]').evaluate((img) => img.decode())
  const save = button('Download GIF', '下载 GIF')
  await tour.capture(t('Save the GIF beside your README', '把动图和 README 放在一起'), {
    target: save.locator('svg'),
  })
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()])
  const file = await readFile(await download.path())
  assert.equal(file.toString('ascii', 0, 3), 'GIF')
  assert.ok(file.length <= 1_000_000)
  assert.equal(file.at(-1), 0x3b)
  return { tour, file }
}
