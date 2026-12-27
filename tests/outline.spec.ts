import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const app = pathToFileURL(resolve('dist/index.html')).href
const screenshots = [1, 2, 3, 4].map((n) => `examples/playwright/README.assets/step-0${n}.png`)

for (const locale of ['en', 'zh'] as const) {
  test(`paste a list onto local screenshots, review skipped steps and undo as one edit in ${locale}`, async ({
    page,
    context,
  }) => {
    const zh = locale === 'zh'
    const t = (en: string, cn: string) => (zh ? cn : en)
    if (zh) await page.setViewportSize({ width: 360, height: 700 })
    await context.setOffline(true)
    const requests: string[] = []
    page.on('request', (req) => {
      if (/^https?:/.test(req.url())) requests.push(req.url())
    })
    // Typing and pasting in the field are enough. No clipboard read permission is needed.
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await page.goto(app + '?lang=' + locale)
    await page.locator('input[type=file]').first().setInputFiles(screenshots)
    const step = page.locator('.step-pick'),
      note = page.locator('.step-note')
    await expect(step).toHaveCount(4)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const open = button(t('Paste a list', '粘贴清单'))
    const list = page.getByRole('textbox', { name: t('One instruction per line', '每行一条操作说明') })
    const modal = page.locator('.outline-dialog')
    const rows = modal.locator('.outline-steps input')
    const apply = modal.locator('.primary')
    const first = t('Check the header.', '核对标题。')
    const last = t('Leave the tab open.', '保持标签页打开。')
    await step.nth(1).click()
    await note.fill('Keep me')
    await open.focus()
    await page.keyboard.press('Enter')
    await expect(list).toBeFocused()
    await expect(rows.nth(1)).not.toBeChecked()
    await expect(apply).toBeDisabled()
    await list.fill('x'.repeat(2001))
    await expect(modal.getByRole('status')).toContainText('2000')
    await expect(apply).toBeDisabled()
    await list.fill(`1. ${first}\n2. New\n3. Updated\n4. ${last}`)
    await expect(apply).toBeDisabled()
    await button(t('Select all steps', '选择全部步骤')).click()
    await expect(modal.locator('.outline-old')).toContainText('Keep me')
    await expect(apply).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(open).toBeFocused()
    await expect(note).toHaveValue('Keep me')
    await open.click()
    await expect(list).toHaveValue('')
    await list.fill(`- [x] ${first}\n\n2、${last}`)
    await rows.nth(2).uncheck()
    const strip = modal.locator('.outline-clean input')
    await strip.uncheck()
    await expect(modal.locator('.outline-new').first()).toHaveText('- [x] ' + first)
    await strip.check()
    await expect(modal.locator('.outline-new')).toHaveText([first, last])
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await apply.click()
    await expect(note).toHaveValue('Keep me')
    const verify = async (values: string[]) => {
      for (const [i, value] of values.entries()) {
        await step.nth(i).click()
        await expect(note).toHaveValue(value)
      }
    }
    const result = [first, 'Keep me', '', last]
    await verify(result)
    await button(t('Undo', '撤销')).click()
    await verify(['', 'Keep me', '', ''])
    await button(t('Redo', '重做')).click()
    await verify(result)
    if (!zh) {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.sidebar-footer .save-copy').last().click(),
      ])
      const path = await download.path()
      const project = JSON.parse(await readFile(path, 'utf8'))
      expect(project.frames.map((f: { note: string }) => f.note)).toEqual(result)
      await page.goto(app + '?lang=en&reload=1')
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: 'instructions.crumb',
          mimeType: 'application/json',
          buffer: await readFile(path),
        })
      await verify(result)
    }
    expect(requests).toEqual([])
  })
}

test('the sample maps the bundled checklist to the offline trace and can be undone', async ({
  page,
  context,
}) => {
  await context.setOffline(true)
  const network: string[] = []
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.hero')) document.documentElement.dataset.mountedHome = 'yes'
    }).observe(document, { childList: true, subtree: true })
  })
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) network.push(req.url())
  })
  for (const locale of ['en', 'zh']) {
    const zh = locale === 'zh'
    const sample = await readFile(zh ? 'examples/outline/tasks.zh.md' : 'examples/outline/tasks.md', 'utf8')
    const lines = sample
      .trim()
      .split(/\r?\n/)
      .map((s) => s.replace(/^(?:\d+、|- \[ \] )/, ''))
    await page.goto(app + '?demo=outline&lang=' + locale)
    const modal = page.locator('.outline-dialog')
    const field = modal.locator('textarea')
    // Some software renderers take several seconds on the first canvas readback.
    await expect(field).toBeVisible({ timeout: 24_000 })
    await expect(page.locator('html')).not.toHaveAttribute('data-mounted-home', 'yes')
    await expect(field).toHaveValue(sample.trim().replace(/\r\n/g, '\n'))
    await expect(modal.locator('.outline-new')).toHaveText(lines)
    await modal.locator('.primary').click()
    await expect(page.locator('.step-note')).toHaveValue(lines[0])
    await page.getByRole('button', { name: zh ? '撤销' : 'Undo', exact: true }).click()
    await expect(page.locator('.step-note')).toHaveValue('')
    await page.locator('.outline-trigger').click()
    await expect(field).toHaveValue('')
    await page.keyboard.press('Escape')
  }
  expect(network).toEqual([])
})

test('cancel a sample direct link during the first archive read and use the home page', async ({
  page,
  context,
}) => {
  await context.setOffline(true)
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () {
      Blob.prototype.arrayBuffer = read
      await new Promise<void>((done) => window.addEventListener('resume-read', () => done(), { once: true }))
      return read.call(this)
    }
  })
  await page.goto(app + '?demo=outline&lang=en')
  const progress = page.locator('.progress-dialog')
  await expect(progress).toBeVisible()
  await expect(page.locator('.hero')).toHaveCount(0)
  await progress.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('resume-read')))
  await expect(progress).toHaveCount(0)
  await expect(page.locator('.hero')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)
  await page.locator('input[type=file]').first().setInputFiles(screenshots.slice(0, 1))
  await expect(page.locator('.step-pick')).toHaveCount(1)
  await expect(page.locator('.outline-dialog')).toHaveCount(0)
})
