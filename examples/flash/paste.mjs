import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { PNG } from 'pngjs'
import { createGuide } from 'framecrumb/playwright'

// Start a private X server. Never pass a developer's desktop clipboard into this test.
if (process.platform !== 'linux') throw Error('This example needs Linux and xvfb-run.')
if (process.argv[2] !== '--virtual-display') {
  execFileSync('xvfb-run', ['-a', process.execPath, fileURLToPath(import.meta.url), '--virtual-display'], {
    env: { ...process.env, DISPLAY: '', WAYLAND_DISPLAY: '', GDK_BACKEND: 'x11' },
    stdio: 'inherit',
  })
} else {
  assert.match(process.env.DISPLAY ?? '', /^:\d+$/)
  assert.match(process.env.XAUTHORITY ?? '', /\/xvfb-run\.[^/]+\/Xauthority$/)
  const browser = await chromium.launch({ headless: false, args: ['--ozone-platform=x11'] })
  try {
    for (const locale of ['en', 'zh']) {
      const page = await browser.newPage({
        viewport: { width: 1120, height: 756 },
        locale: locale === 'zh' ? 'zh-CN' : 'en-US',
        reducedMotion: 'reduce',
        offline: true,
      })
      page.setDefaultTimeout(15000)
      await checkPaste(page, locale)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

async function checkPaste(page, locale) {
  const t = (en, zh) => (locale === 'en' ? en : zh)
  const button = (en, zh) => page.getByRole('button', { name: t(en, zh), exact: true })
  const tour = createGuide(page, { title: t('Copy a fleeting bug into a report', '把闪过的问题贴进报告') })
  const requests = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  console.log(locale, 'Opening the chat recording')
  const app = new URL('../../dist/index.html', import.meta.url)
  await page.goto(app.href + '?lang=' + locale + '&demo=flash')
  const scan = button('Scan for flashes', '自动查找闪烁')
  await expect(scan).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => {
    const video = document.querySelector('.moment-body video')
    return video && video.readyState >= 3 && !video.seeking
  })
  await scan.focus()
  await tour.capture(t('Scan the 5.7-second recording', '扫描这段 5.7 秒的录屏'), {
    target: scan.locator('svg'),
  })
  await scan.click()
  const matches = page.locator('.flash-matches button')
  await expect(matches).toHaveCount(2, { timeout: 25000 })
  const status = matches.filter({ hasText: '00:03.' })
  await expect(status).toBeFocused()
  // Let Chromium finish fading its transient media controls for the screenshot.
  await page.waitForTimeout(450)
  await tour.capture(t('Choose the change near 3.1 s', '选择 3.1 秒附近的变化'), {
    target: status.locator('.flash-location'),
  })
  await status.click()
  console.log(locale, 'Selected the status change')
  await page.locator('.report-fields input').first().fill(t('Delivery status flickers', '发送状态闪烁'))
  const preview = page.locator('.report-paper button')
  await preview.locator('img').evaluate((img) => img.decode())
  await preview.focus()
  await tour.capture(t('Enlarge the three frames', '放大这三个画面'), { target: preview.locator('svg') })
  await preview.click()
  await page.locator('.strip-zoom img').evaluate((img) => img.decode())
  await tour.capture(t('Sent → Failed → Sent', '已发送 → 失败 → 已发送'), {
    target: page.locator('.strip-zoom .dialog-header button'),
  })
  await page.keyboard.press('Escape')
  console.log(locale, 'Checked the enlarged frames')
  const [download] = await Promise.all([page.waitForEvent('download'), button('PNG', 'PNG').click()])
  const original = PNG.sync.read(await readFile(await download.path()))
  const copy = button('Copy image', '复制图片')
  await tour.capture(t('Copy the checked image', '复制核对过的图片'), { target: copy.locator('svg') })
  await copy.click()
  await expect(page.locator('.report-copy')).toHaveText(t('Copied', '已复制'))
  console.log(locale, 'Copied the image')

  // Replace the page with an offline test fixture. Only inspect the paste event.
  await page.goto(new URL('draft.html?lang=' + locale, import.meta.url).href)
  const field = page.locator('[contenteditable]')
  await field.focus()
  await page.evaluate(() => {
    window.pasteResult = new Promise((resolve) => {
      document.addEventListener(
        'paste',
        (event) => {
          event.preventDefault()
          const data = event.clipboardData
          const file = data.files[0]
          const info = {
            count: data.files.length,
            plain: data.getData('text/plain'),
            html: data.getData('text/html'),
            uri: data.getData('text/uri-list'),
            type: file?.type,
          }
          if (!file) return resolve({ info })
          const reader = new FileReader()
          reader.onload = () => {
            const image = document.createElement('img')
            image.src = reader.result
            document.querySelector('[contenteditable]').replaceChildren(image)
            resolve({ info, src: reader.result })
          }
          reader.readAsDataURL(file)
        },
        { once: true },
      )
    })
  })
  await page.keyboard.press('Control+v')
  await field.locator('img').waitFor({ timeout: 6000 })
  const { info, src } = await page.evaluate(() => window.pasteResult)
  assert.deepEqual(info, { count: 1, plain: '', html: '', uri: '', type: 'image/png' })
  const actual = PNG.sync.read(Buffer.from(src.split(',')[1], 'base64'))
  assert.equal(actual.width, original.width)
  assert.equal(actual.height, original.height)
  assert.ok(actual.data.equals(original.data), 'Pasted pixels differ from the downloaded image')
  await field.locator('img').evaluate((img) => img.decode())
  await tour.capture(t('Paste into a local draft with Ctrl+V', '按 Ctrl+V 粘贴到本地草稿'))
  assert.deepEqual(requests, [])
  const dir = new URL('.local/', import.meta.url)
  await mkdir(dir, { recursive: true })
  const file = t('paste.crumb', 'paste.zh.crumb')
  await tour.save(fileURLToPath(new URL(file, dir)))
  console.log(file, actual.width, actual.height, 'RGBA pixels match. No text, HTML or URI.')
}
