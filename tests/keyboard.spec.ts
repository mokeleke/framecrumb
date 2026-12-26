import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const board = (page: Page) => page.getByRole('group', { name: 'Step image' })

async function openByKeyboard(page: Page) {
  await page.context().setOffline(true)
  await page.goto(pathToFileURL(resolve('dist/index.html')).href + '?lang=en')
  const example = button(page, 'Edit example')
  await expect(example).toBeVisible()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    if (await example.evaluate((el) => el === document.activeElement)) break
  }
  await expect(example).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(board(page)).toBeVisible()
}

test('a keyboard user can create, resize, cycle and save real redactions without a pointer', async ({
  page,
}) => {
  await openByKeyboard(page)
  const press = (key: string) => page.keyboard.press(key)
  await press('r')
  await expect(board(page)).toBeFocused()
  await press('Enter')
  const selection = page.locator('.stage').getByRole('status')
  await expect(selection).toContainText('Redaction')
  await press('Shift+ArrowRight')
  await press('Control+Shift+ArrowRight')
  await press('Control+ArrowDown')
  await expect(selection).toHaveText('Redaction · 570, 373 · 290 × 84')
  await press('a')
  await press('Enter')
  await expect(selection).toContainText('Arrow')
  await press('Control+ArrowRight')
  await expect(selection).toContainText('841, 331')
  await press('Shift+Enter')
  await expect(selection).toContainText('Redaction')
  await press('Enter')
  await expect(selection).toContainText('Arrow')
  await press('Delete')
  await press('Shift+Enter')
  await expect(selection).toContainText('Redaction')
  await press('Tab')
  await expect(button(page, 'Mask this area on all steps')).toBeFocused()
  await press('Enter')
  const [download] = await Promise.all([page.waitForEvent('download'), press('Control+s')])
  const saved = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(saved.frames).toHaveLength(4)
  for (const frame of saved.frames) {
    expect(frame.marks).toEqual([])
    expect(frame.burned).toHaveLength(1)
    const { width, color } = await page.evaluate(async (src: string) => {
      const img = new Image()
      img.src = src
      await img.decode()
      // Sample inside the newly covered strip, beyond the original right edge.
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(img, 855, 410, 1, 1, 0, 0, 1, 1)
      return { width: img.naturalWidth, color: [...ctx.getImageData(0, 0, 1, 1).data] }
    }, frame.src)
    expect(frame.burned[0].x * width).toBeCloseTo(570, 2)
    expect(frame.burned[0].w * width).toBeCloseTo(290, 2)
    expect(Math.max(...color.slice(0, 3))).toBeLessThan(45)
    expect(color[3]).toBe(255)
  }
})

test('the preview gets arrow keys immediately and Escape returns to the original editor control', async ({
  page,
}) => {
  await openByKeyboard(page)
  await page.keyboard.press('h')
  await expect(board(page)).toBeFocused()
  await page.keyboard.press('p')
  const preview = page.frameLocator('iframe')
  await expect(preview.getByRole('heading', { name: 'Choose the twilight palette' })).toBeVisible()
  await expect(page.locator('iframe')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(preview.getByRole('heading', { name: 'Turn on the postmark' })).toBeVisible()
  await preview.getByRole('button', { name: 'All steps' }).press('Enter')
  await expect(preview.locator('#list')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(preview.locator('#list')).toBeHidden()
  await expect(preview.getByRole('button', { name: 'All steps' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(board(page)).toBeFocused()
})
