import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test, expect, type Page } from '@playwright/test'

const file = pathToFileURL(resolve('dist/index.html')).href
const shot = (n: number) => resolve('examples/playwright/README.assets/step-0' + n + '.png')
const pair = (name: string) => resolve('examples/compare/' + name + '.png')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function save(page: Page, name: string) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) }
}
async function fits(page: Page) {
  const dialog = page.locator('dialog[open]').last()
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  for (const control of await dialog.locator('.dialog-actions button:visible').all()) {
    const rect = (await control.boundingBox())!
    expect(rect.x).toBeGreaterThanOrEqual(0)
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
}

test('offline editor exports only selected changes, restores selection and never applies a preview', async ({
  page,
  context,
}, info) => {
  const remote: string[] = []
  context.on('request', (r) => {
    if (/^https?:/.test(r.url())) remote.push(r.url())
  })
  await context.setOffline(true)
  await page.goto(file + '?lang=en')
  await page.getByTestId('files').setInputFiles([shot(1), shot(4)])
  await page.getByLabel('Guide title').fill('Launch checklist')
  await page.getByLabel('Step title').fill('Filter tasks')
  await page.getByLabel('Instructions', { exact: true }).fill('PRIVATE-NOTE')
  const before = await page.locator('.thumbnail img').first().getAttribute('src')
  await button(page, 'Refresh screenshots').click()
  await page.getByLabel('New recording or screenshots').setInputFiles([shot(2), shot(3), shot(1)])
  const preview = button(page, 'Preview report')
  await expect(preview).toBeDisabled()
  await page.getByLabel('Replacement screen').selectOption('0')
  await button(page, 'Use this screen').click()
  await expect(preview).toBeEnabled()
  await expect(button(page, 'Apply changes (1)')).toBeEnabled()
  await page.screenshot({ animations: 'disabled', path: info.outputPath('choices.png') })
  await preview.click()
  const iframe = page.frameLocator('iframe[title="Report preview"]')
  await expect(iframe.locator('article')).toHaveCount(1)
  await expect(iframe.locator('article img')).toHaveCount(2)
  await expect(iframe.locator('article h2')).toHaveText('Filter tasks')
  await expect(iframe.locator('h1')).toHaveText('Launch checklist')
  await expect(iframe.locator('.region').first()).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: info.outputPath('preview.png') })
  const html = await save(page, 'Save HTML')
  expect(html.name).toBe('launch-checklist-review.html')
  expect(html.bytes.toString()).not.toMatch(/<script|PRIVATE-NOTE|step-01\.png/)
  const png = await save(page, 'Save PNG')
  expect(png.name).toBe('launch-checklist-review.png')
  expect(png.bytes.subarray(1, 4).toString()).toBe('PNG')
  await iframe.getByLabel('Highlight changes').uncheck()
  await expect(iframe.locator('.region').first()).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(button(page, 'Apply changes (1)')).toBeEnabled()
  await page.locator('details.more-screens summary').click()
  await page.locator('.more-screens input').first().check()
  await preview.click()
  await expect(iframe.locator('article')).toHaveCount(2)
  await expect(iframe.locator('.added')).toHaveCount(2)
  await expect(iframe.locator('article.added img')).toHaveCount(1)
  await page.locator('.report-preview').getByRole('button', { name: 'Close' }).click()
  await button(page, 'Cancel').click()
  await expect(page.locator('.thumbnail img').first()).toHaveAttribute('src', before!)
  await expect(page.locator('.step-row')).toHaveCount(2)
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue('PRIVATE-NOTE')
  expect(remote).toEqual([])
})

test('Chinese report preview fits a narrow phone and supports a subsequent apply and undo', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/?lang=zh')
  await page.getByTestId('files').setInputFiles(shot(1))
  await button(page, '更新截图').click()
  await page.getByLabel('新录屏或截图').setInputFiles(shot(2))
  await page.getByLabel('替换画面').selectOption('0')
  await button(page, '采用新画面').click()
  await fits(page)
  await page.screenshot({ animations: 'disabled', path: info.outputPath('choices-phone.png') })
  await button(page, '预览对照报告').click()
  const iframe = page.frameLocator('iframe[title="报告预览"]')
  await expect(iframe.locator('article')).toHaveCount(1)
  await expect(iframe.getByText('截图有变化')).toBeVisible()
  await fits(page)
  await page.screenshot({ animations: 'disabled', path: info.outputPath('preview-phone.png') })
  const html = await save(page, '保存 HTML')
  expect(html.bytes.toString()).toContain('lang="zh-CN"')
  await page.locator('.report-preview').getByRole('button', { name: '关闭' }).click()
  await button(page, '应用更改（1）').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await button(page, '撤销').click()
  await expect(button(page, '重做')).toBeEnabled()
})

test('compare screens opens from a link, previews a sample and accepts screenshots without a project', async ({
  page,
  context,
}, info) => {
  await context.setOffline(true)
  await page.goto(file + '?lang=en&demo=compare')
  await expect(page.getByRole('dialog', { name: 'Compare screens' })).toBeVisible()
  const open = button(page, 'Preview report')
  await expect(open).toBeDisabled()
  await button(page, 'Try an example').click()
  const preview = page.frameLocator('iframe[title="Report preview"]')
  await expect(preview.getByRole('heading', { name: 'Turn on the postmark' })).toBeVisible()
  await expect(preview.locator('.region').first()).toBeVisible()
  await page.locator('.report-preview').getByRole('button', { name: 'Close' }).click()
  await page.getByLabel('Before files').setInputFiles(pair('before'))
  await expect(page.locator('.quick-side img')).toHaveCount(1)
  await expect(page.locator('.quick-hint')).toContainText('“After”')
  await page.getByLabel('After files').setInputFiles(pair('after'))
  await expect(open).toBeEnabled()
  const images = () =>
    page.locator('.quick-side img').evaluateAll((nodes) => nodes.map((el) => el.getAttribute('src')))
  const sources = await images()
  await button(page, 'Swap before and after').click()
  expect((await images()).reverse()).toEqual(sources)
  await button(page, 'Swap before and after').click()
  await page.getByLabel('Report title (optional)').fill('Launch checklist')
  await page.getByLabel('Include a Framecrumb credit').uncheck()
  await page.screenshot({ path: info.outputPath('quick.png'), animations: 'disabled' })
  await open.click()
  await expect(preview.locator('.region')).toHaveCount(2)
  await expect(preview.locator('h1')).toHaveText('Launch checklist')
  const exportFile = await save(page, 'Save HTML')
  expect(exportFile.bytes.toString()).not.toMatch(/github\.com|before\.png|after\.png/)
  await page.locator('.report-preview').getByRole('button', { name: 'Close' }).click()
  await button(page, 'Clear files').click()
  await expect(page.locator('.quick-side img')).toHaveCount(0)
  await expect(open).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('compare screens keeps pasted and dropped files inside its dialog and ignores pasting in the title', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/?lang=zh&demo=compare')
  await fits(page)
  const send = async (side: number, type: 'paste' | 'drop', name: string) => {
    const content = (await readFile(pair(name))).toString('base64')
    await page
      .locator('.quick-side button')
      .nth(side)
      .evaluate(
        (button, { content, type }) => {
          const data = new DataTransfer()
          const file = new File([Uint8Array.from(atob(content), (c) => c.charCodeAt(0))], 'screenshot.png', {
            type: 'image/png',
          })
          data.items.add(file)
          if (type === 'drop')
            button.dispatchEvent(
              new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
            )
          else {
            // Firefox deliberately strips files from constructed paste events.
            // Supply the test fixture explicitly, without touching the OS clipboard.
            const event = new ClipboardEvent('paste', {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            })
            if (!event.clipboardData?.files.length)
              Object.defineProperty(event, 'clipboardData', { value: data })
            document.activeElement?.dispatchEvent(event)
          }
        },
        { content, type },
      )
  }
  await page.getByLabel('报告标题（选填）').focus()
  await send(0, 'paste', 'before')
  await expect(page.locator('.quick-side img')).toHaveCount(0)
  await page.locator('.quick-side button').first().focus()
  await send(0, 'paste', 'before')
  await expect(page.locator('.quick-side img')).toHaveCount(1)
  await expect(page.locator('.quick-hint')).toContainText('更新后')
  await send(1, 'drop', 'after')
  await expect(button(page, '预览对照报告')).toBeEnabled()
  await fits(page)
  await page.screenshot({ path: info.outputPath('quick-phone.png'), animations: 'disabled' })
  await button(page, '预览对照报告').click()
  await expect(page.frameLocator('iframe').locator('.region')).toHaveCount(2)
  await page.locator('.report-preview').getByRole('button', { name: '关闭' }).click()
  await page.locator('.quick-compare').getByRole('button', { name: '关闭' }).click()
  await expect(page).toHaveURL(/\/\?lang=zh$/)
  await button(page, '对比画面').click()
  await expect(page.locator('.quick-side img')).toHaveCount(0)
})
