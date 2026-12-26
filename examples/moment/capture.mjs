import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { compact } from '../../scripts/compact-video.mjs'

const dir = new URL('.local/', import.meta.url)
await mkdir(dir, { recursive: true })
const browser = await chromium.launch()
const delays = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [180]
try {
  for (const ms of delays) {
    assert.ok(Number.isInteger(ms) && ms >= 40 && ms <= 3000)
    const viewport = { width: 736, height: 414 }
    const page = await browser.newPage({ viewport, offline: true })
    const url = new URL('index.html', import.meta.url)
    url.searchParams.set('delay', String(ms))
    await page.goto(url.href)
    const toggle = page.getByRole('switch', { name: 'Weekly digest' })
    await expect(toggle).not.toBeChecked()
    await page.evaluate(async () => {
      await document.fonts.ready
      if (!document.fonts.check('16px Inter')) throw Error('Could not load the local font.')
    })
    const box = await toggle.locator('i').boundingBox()
    assert.ok(box)
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.move(x, y)
    await page.screenshot({ path: fileURLToPath(new URL('off.png', dir)) })
    const path = fileURLToPath(new URL('capture-' + ms + '.webm', dir))
    await page.screencast.start({ path, size: viewport, fps: 30, quality: 94 })
    await page.waitForTimeout(1100)
    await page.mouse.click(x, y)
    const on = await toggle.getAttribute('aria-checked')
    await expect(toggle).not.toBeChecked({ timeout: 5000 })
    await page.waitForTimeout(1150)
    await page.screencast.stop()
    await page.close()
    const target = fileURLToPath(new URL('reset-' + ms + '.webm', dir))
    await compact(path, target)
    console.log(JSON.stringify({ ms, on, point: [x, y], path: target }))
  }
} finally {
  await browser.close()
}
