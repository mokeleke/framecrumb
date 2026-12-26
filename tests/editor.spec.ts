import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'

const app = pathToFileURL(resolve('dist/index.html')).href + '?lang=en'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function openExample(page: Page, url = '/?lang=en') {
  await page.goto(url)
  await expect(page.getByRole('img', { name: 'Design a travel postcard' })).toBeVisible()
  await button(page, 'Edit example').click()
  await expect(page.getByRole('textbox', { name: 'Guide title' })).toHaveValue('Design a travel postcard')
}

async function draw(page: Page, tool: string, x1: number, y1: number, x2: number, y2: number) {
  await button(page, tool).click()
  const r = await page.getByRole('group', { name: 'Step image' }).boundingBox()
  if (!r) throw new Error('Step image missing')
  await page.mouse.move(r.x + x1 * r.width, r.y + y1 * r.height)
  await page.mouse.down()
  await page.mouse.move(r.x + x2 * r.width, r.y + y2 * r.height, { steps: 7 })
  await page.mouse.up()
}

async function download(page: Page, name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
  const path = await file.path()
  return { bytes: await readFile(path), name: file.suggestedFilename(), path }
}

async function colorAt(page: Page, src: string, x: number, y: number) {
  return page.evaluate(
    async ({ src, x, y }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [...ctx.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data].slice(0, 3)
    },
    { src, x, y },
  )
}

for (const protocol of ['http', 'file']) {
  test(`${protocol} editor preview opens, advances and renders a standalone download without a network connection`, async ({
    page,
    context,
  }, info) => {
    const errors: string[] = []
    const requests: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text().slice(0, 300))
    })
    await openExample(page, protocol === 'file' ? app : '/?lang=en')
    page.on('request', (request) => {
      if (request.url().startsWith('http')) requests.push(request.url())
    })
    await context.setOffline(true)
    await button(page, 'Preview').click()
    const preview = page.frameLocator('iframe')
    await expect(preview.getByRole('heading', { name: 'Choose the twilight palette' })).toBeVisible()
    await preview.getByRole('button', { name: 'Full size' }).click()
    const large = preview.getByRole('dialog', { name: 'Screenshot' })
    await expect(large.locator('img')).toBeVisible()
    await large.getByRole('button', { name: /Close/ }).click()
    await expect(large).toBeHidden()
    await preview.locator('section:visible .pin').click()
    await expect(preview.getByRole('heading', { name: 'Turn on the postmark' })).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      button(page, 'Download HTML').click(),
    ])
    await download.saveAs(info.outputPath('downloaded.html'))
    expect(await readFile(info.outputPath('downloaded.html'), 'utf8')).not.toContain(
      'framecrumb:close-preview',
    )
    const tab = await context.newPage()
    tab.on('request', (req) => {
      if (req.url().startsWith('http')) requests.push(req.url())
    })
    await tab.goto(pathToFileURL(info.outputPath('downloaded.html')).href)
    await expect(tab.getByRole('heading', { name: 'Choose the twilight palette' })).toBeVisible()
    await tab.setViewportSize({ width: 390, height: 844 })
    const target = tab.locator('section:visible .pin')
    const label = target.locator('b')
    await expect(label).toHaveText('1')
    const icon = (await label.boundingBox())!
    const hit = (await target.boundingBox())!
    expect(icon.width).toBeGreaterThanOrEqual(17)
    expect(
      Math.hypot(
        hit.x + hit.width / 2 - icon.x - icon.width / 2,
        hit.y + hit.height / 2 - icon.y - icon.height / 2,
      ),
    ).toBeGreaterThan(icon.width / 2)
    await label.click()
    await expect(tab.getByRole('heading', { name: 'Turn on the postmark' })).toBeVisible()
    await tab.setViewportSize({ width: 1280, height: 820 })
    await tab.keyboard.press('End')
    await expect(tab.getByRole('heading', { name: 'Export your postcard' })).toBeVisible()
    await expect(tab).toHaveURL(/#step-4$/)
    await tab.reload()
    await expect(tab.getByRole('heading', { name: 'Export your postcard' })).toBeVisible()
    await expect(tab.locator('#bar button:not([tabindex="-1"])')).toHaveCount(0)
    await tab.locator('section:visible .next').click()
    await button(tab, 'All steps').click()
    await tab.locator('#list').getByText('3. Hide the lettering', { exact: true }).click()
    await expect(tab.getByRole('heading', { name: 'Hide the lettering' })).toBeVisible()
    await tab.emulateMedia({ media: 'print' })
    const printImages = tab.locator('main section figure img')
    await expect(printImages).toHaveCount(4)
    const widths = await printImages.evaluateAll((images) =>
      images.map((img) => img.getBoundingClientRect().width),
    )
    expect(Math.min(...widths)).toBeGreaterThan(200)
    if (context.browser()?.browserType().name() === 'chromium' && protocol === 'file') {
      const pdf = await tab.pdf({ format: 'A4', printBackground: true })
      expect((pdf.toString('latin1').match(/\/Subtype\s*\/Image\b/g) ?? []).length).toBeGreaterThanOrEqual(4)
    }
    expect(requests).toEqual([])
    expect(errors).toEqual([])
  })
}

test('draw, batch-redact, undo, redo and reopen without recovering a covered pixel', async ({ page }) => {
  await openExample(page)
  const original = await page.getByRole('group', { name: 'Step image' }).locator('img').getAttribute('src')
  await draw(page, 'Redact', 0.14, 0.25, 0.38, 0.48)
  await button(page, 'Mask this area on all steps').click()
  await expect(page.locator('.thumbnail>span>span')).toHaveCount(4)
  await button(page, 'Undo').click()
  await expect(page.locator('.thumbnail>span>span')).toHaveCount(1)
  await button(page, 'Redo').click()
  await expect(page.locator('.thumbnail>span>span')).toHaveCount(4)
  await draw(page, 'Box', 0.55, 0.55, 0.7, 0.75)
  await draw(page, 'Arrow', 0.24, 0.79, 0.5, 0.58)
  const project = await download(page, 'Save project')
  expect(project.name).toBe('design-a-travel-postcard.crumb')
  const text = project.bytes.toString('utf8')
  expect(text.includes(original!)).toBe(false)
  const data = JSON.parse(text)
  expect(data.frames[0].marks.map((m: { kind: string }) => m.kind)).toEqual(['box', 'arrow'])
  for (const frame of data.frames) {
    expect((await colorAt(page, frame.src, 0.25, 0.32))[0]).toBeLessThan(32)
  }
  await button(page, 'Framecrumb · Back to start').click()
  await page
    .getByTestId('files')
    .setInputFiles({ buffer: project.bytes, name: project.name, mimeType: 'application/json' })
  await expect(page.locator('.step-row')).toHaveCount(4)
  await expect(page.locator('.thumbnail>span>span')).toHaveCount(0)
  await button(page, 'Export').click()
  await page.getByRole('button', { name: /Markdown bundle/ }).click()
  await page.getByRole('checkbox', { name: /credit/ }).uncheck()
  const { bytes } = await download(page, 'Download')
  const zip = unzipSync(bytes)
  expect(Object.keys(zip)).toHaveLength(5)
  expect(Buffer.from(zip['README.md']).toString('utf8')).not.toContain('Framecrumb')
  const src = 'data:image/png;base64,' + Buffer.from(zip['images/step-01.png']).toString('base64')
  expect((await colorAt(page, src, 0.25, 0.32))[0]).toBeLessThan(32)
})

test('text changes, reordering, deletion and insertion are undoable and user content stays text', async ({
  page,
}) => {
  await openExample(page)
  const html = '</h2><img src=x onerror="window.bad=true"><h2>'
  await page.getByRole('textbox', { name: 'Step title' }).fill(html)
  await button(page, 'Move later').click()
  await expect(page.locator('[aria-current=step] .step-meta>span')).toHaveText(html)
  await button(page, 'Duplicate step').click()
  await expect(page.locator('.step-row')).toHaveCount(5)
  await button(page, 'Delete step').click()
  await expect(page.locator('.step-row')).toHaveCount(4)
  await button(page, 'Undo').click()
  await expect(page.locator('.step-row')).toHaveCount(5)
  await button(page, 'Preview').click()
  const frame = page.frameLocator('iframe')
  await frame.locator('section:visible .next').click()
  await expect(frame.getByRole('heading', { name: html, exact: true })).toBeVisible()
  await expect(frame.locator('img[src=x]')).toHaveCount(0)
  await button(page, 'Back to editor').click()
  await button(page, 'New guide').click()
  await button(page, 'Keep editing').click()
  await expect(page.locator('.step-row')).toHaveCount(5)
})

test('opening an invalid project is non-destructive, and remote images are never requested', async ({
  page,
}) => {
  await openExample(page)
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith('http')) calls.push(r.url())
  })
  const data = {
    format: 'framecrumb',
    version: 1,
    title: 'Bad',
    frames: [{ title: '', note: '', time: 0, src: 'https://example.invalid/secret.png', marks: [] }],
  }
  await page.getByTestId('files').setInputFiles({
    buffer: Buffer.from(JSON.stringify(data)),
    name: 'test.crumb',
    mimeType: 'application/json',
  })
  await expect(page.getByRole('alert')).toContainText('valid Framecrumb project')
  await expect(page.locator('.step-row')).toHaveCount(4)
  expect(calls).toEqual([])
})

test('refresh keeps text, redacts replacement pixels after reopen and undoes in one action', async ({
  page,
}) => {
  await openExample(page)
  const input = page.getByRole('textbox', { name: 'Instructions' })
  await input.fill('The same workflow with a new interface.')
  await draw(page, 'Redact', 0.17, 0.19, 0.43, 0.41)
  const file = await download(page, 'Save project')
  const saved = JSON.parse(file.bytes.toString())
  expect(saved.frames[0].burned).toHaveLength(1)
  await button(page, 'Framecrumb · Back to start').click()
  await page
    .getByTestId('files')
    .setInputFiles({ buffer: file.bytes, name: file.name, mimeType: 'application/json' })
  await expect(input).toHaveValue('The same workflow with a new interface.')
  const artwork = page.locator('.artboard img')
  const previous = await artwork.getAttribute('src')
  const replacement = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 800
    c.height = 500
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffd42b'
    ctx.fillRect(0, 0, 800, 500)
    ctx.fillStyle = '#ff1904'
    ctx.fillRect(171, 120, 132, 60)
    return c.toDataURL().split(',')[1]
  })
  const screenshot = { buffer: Buffer.from(replacement, 'base64'), name: 'new.png', mimeType: 'image/png' }
  await button(page, 'Refresh screenshots').click()
  await page.getByLabel('New recording or screenshots').setInputFiles([screenshot, screenshot])
  await expect(button(page, 'Apply changes (0)')).toBeDisabled()
  await page.getByLabel('Replacement screen').selectOption('0')
  await expect(page.locator('.comparison-frame .cover')).toHaveCount(2)
  await page.getByRole('checkbox', { name: 'Highlight changes' }).check()
  await expect(page.locator('.changes-status')).toContainText('aspect ratios differ')
  await button(page, 'Use this screen').click()
  await page.locator('summary').click()
  await page.locator('.more-screens input').check()
  await button(page, 'Apply changes (2)').click()
  await expect(artwork).not.toHaveAttribute('src', previous!)
  await expect(input).toHaveValue('The same workflow with a new interface.')
  await expect(page.locator('.thumbnail>span>span')).toHaveCount(1)
  await expect(page.locator('.step-row')).toHaveCount(5)
  const revised = JSON.parse((await download(page, 'Save project')).bytes.toString())
  expect(revised.frames[0].pin).toEqual(saved.frames[0].pin)
  expect(revised.frames[0].burned).toEqual(saved.frames[0].burned)
  expect((await colorAt(page, revised.frames[0].src, 0.3, 0.29))[0]).toBeLessThan(33)
  expect((await colorAt(page, revised.frames[0].src, 0.55, 0.61))[0]).toBeGreaterThan(230)
  await button(page, 'Undo').click()
  await expect(artwork).toHaveAttribute('src', previous!)
  await expect(page.locator('.step-row')).toHaveCount(4)
})

test('subtitle preview respects reordered video steps, existing notes and separate recordings', async ({
  page,
}) => {
  await openExample(page)
  const saved = JSON.parse((await download(page, 'Save project')).bytes.toString())
  // Source groups survive a project round trip without storing the source videos.
  saved.frames.forEach((f: { clip: number; time: number; note: string }, i: number) => {
    f.clip = i === 2 ? 1 : 0
    f.time = [6, 0, 3, 3][i]
    f.note = i === 1 ? 'Already written.' : ''
  })
  await button(page, 'Framecrumb · Back to start').click()
  await page.getByTestId('files').setInputFiles({
    name: 'guide.crumb',
    buffer: Buffer.from(JSON.stringify(saved)),
    mimeType: 'application/json',
  })
  await button(page, 'Import subtitles').click()
  const picker = page.getByLabel('Subtitle file')
  await picker.setInputFiles({ name: 'broken.srt', buffer: Buffer.from([255, 255]), mimeType: 'text/plain' })
  await expect(page.getByRole('alert')).toContainText('UTF-8')
  await picker.setInputFiles({
    name: 'words.vtt',
    mimeType: 'text/vtt',
    buffer: Buffer.from(
      'WEBVTT\n\n00:00.000 --> 00:01.000\nStart\n\n00:02.200 --> 00:03.100\nContinue\n\n00:05.730 --> 00:06.300\nFinish\n',
    ),
  })
  await expect(page.locator('.subtitle-list input')).toHaveCount(3)
  await expect(page.locator('.subtitle-list input:checked')).toHaveCount(2)
  await button(page, 'Apply instructions (2)').click()
  const note = page.getByRole('textbox', { name: 'Instructions' })
  await expect(note).toHaveValue('Finish')
  for (const [i, value] of ['Finish', 'Already written.', '', 'Continue'].entries()) {
    await page.getByRole('listitem').nth(i).getByRole('button').click()
    await expect(note).toHaveValue(value)
  }
  await button(page, 'Undo').click()
  await expect(note).toHaveValue('')
})

test('compact editor fits small screens and can cancel a replacement', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await openExample(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Guide editor' })).toHaveCount(1)
  await expect(button(page, 'Select step 02 Turn on the postmark')).toBeVisible()
  const before = await page.locator('.artboard img').getAttribute('src')
  const files = (
    await page
      .locator('.thumbnail img')
      .evaluateAll((nodes) => nodes.map((el) => (el as HTMLImageElement).src))
  ).map((url, i) => ({
    buffer: Buffer.from(url.split(',')[1], 'base64'),
    name: i + '.webp',
    mimeType: url.split(';')[0].slice(5),
  }))
  await button(page, 'Refresh screenshots').click()
  await page.getByLabel('New recording or screenshots').setInputFiles(files)
  await expect(page.locator('.comparison-frame img')).toHaveCount(2)
  await expect(button(page, 'Apply changes (0)')).toBeDisabled()
  await expect(button(page, 'Select close matches')).toBeVisible()
  await button(page, 'Select close matches').click()
  // The last three screens differ only in a switch and lettering. Only the first
  // screen is unambiguous enough to batch-select.
  await expect(page.locator('.compare-steps .applied')).toHaveCount(1)
  await expect(button(page, 'Compare step 1')).toHaveClass(/applied/)
  await button(page, 'Compare step 2').click()
  await expect(page.getByLabel('Replacement screen')).toHaveValue('1')
  await expect(button(page, 'Apply changes (1)')).toBeEnabled()
  await page.getByRole('checkbox', { name: 'Highlight changes' }).check()
  await expect(page.locator('.changes-status')).toContainText('No clear changes')
  await page.getByLabel('Replacement screen').selectOption('0')
  await expect(page.getByRole('img', { name: 'Visible changes on the new screen' })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Highlight changes' }).uncheck()
  await expect(page.getByRole('img', { name: 'Visible changes on the new screen' })).toHaveCount(0)
  for (const width of [320, 360, 390, 768, 1024, 1270]) {
    await page.setViewportSize({ width, height: 800 })
    const size = await page
      .locator('.compare-modal')
      .evaluate((el) => [el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth])
    expect(size, 'viewport ' + width).toEqual([0, 0])
    if (width === 390 || width === 1270)
      await page.screenshot({ path: info.outputPath('compare-' + width + '.png') })
  }
  await button(page, 'Cancel').click()
  await expect(page.locator('.artboard img')).toHaveAttribute('src', before!)
  await expect(button(page, 'Undo')).toBeDisabled()
})
