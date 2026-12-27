import assert from 'node:assert/strict'
import { mkdir, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { compact } from '../../scripts/compact-video.mjs'

const dir = new URL('.local/', import.meta.url)
await mkdir(dir, { recursive: true })
const path = fileURLToPath(new URL('raw.webm', dir))
const output = fileURLToPath(new URL('inbox.webm', dir))
const viewport = { width: 1024, height: 640 }
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport, offline: true })
  await page.goto(new URL('index.html', import.meta.url).href)
  await page.evaluate(async () => {
    await document.fonts.ready
    if (!document.fonts.check('16px Inter')) throw Error('Missing local font.')
  })
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeEnabled()
  await expect(page.locator('#badge')).toBeHidden()
  await expect(page.locator('#post')).toBeHidden()
  const seen = await page.evaluateHandle(() => {
    const seen = []
    const sample = () => {
      const badge = document.querySelector('#badge')
      const status = document.querySelector('#status')
      const state = !badge.hidden ? 'New' : status.offsetWidth ? status.textContent : 'Draft'
      if (seen.at(-1) !== state) seen.push(state)
      requestAnimationFrame(sample)
    }
    sample()
    return seen
  })
  await page.screencast.start({ path, size: viewport, fps: 30, quality: 95 })
  await page.waitForTimeout(1200)
  await send.click()
  await page.waitForTimeout(3260)
  await page.screencast.stop()
  assert.deepEqual(await seen.jsonValue(), ['Draft', 'New', 'Sent', 'Failed', 'Sent'])
  await expect(page.locator('#post')).toBeVisible()
  await expect(page.locator('#badge')).toBeHidden()
} finally {
  await browser.close()
}
await compact(path, output, 180)
console.log(output, (await stat(output)).size, 'bytes')
