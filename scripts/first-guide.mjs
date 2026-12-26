/** Build the introductory tours from the shipped app, including a real sample download. */
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { withRenderer } from '../src/cli/renderer.mjs'

const url = (file) => pathToFileURL(file).href
const viewport = { width: 1080, height: 748 }
const active = (view) => view.locator('main section:visible')

async function ready(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].filter((i) => i.hasAttribute('src')).map((i) => i.decode()))
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
}

async function capture(page, app, locale) {
  const t = (en, zh) => (locale === 'zh' ? zh : en)
  const button = (en, zh) => page.getByRole('button', { name: t(en, zh), exact: true })
  const inputs = []
  const recipe = { title: t('Your first Framecrumb guide', '用 Framecrumb 制作第一份指南'), steps: [] }

  // Keep each dot on the control's icon, toward the edge away from the label.
  async function snap(title, note, target, { area = viewport, point, icon = true } = {}) {
    await ready(page)
    const clip = { x: 0, y: 0, ...area }
    let pin
    if (target) {
      await target.waitFor()
      const bounds = await target.boundingBox()
      const box = icon ? await target.locator('svg').first().boundingBox() : bounds
      const anchor = box.x > bounds.x + bounds.width / 2 ? 0.95 : 0.05
      const x = box.x + box.width * (point?.[0] ?? (icon ? anchor : 0.5))
      const y = box.y + box.height * (point?.[1] ?? 0.5)
      pin = { x: (x - clip.x) / clip.width, y: (y - clip.y) / clip.height }
      assert.ok(pin.x > 0 && pin.x < 1 && pin.y > 0 && pin.y < 1, title)
      await target.hover({ position: { x: x - bounds.x, y: y - bounds.y } })
    }
    const buffer = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' })
    inputs.push({ name: 'step-' + (inputs.length + 1) + '.png', mimeType: 'image/png', buffer })
    recipe.steps.push({ title, note, pin })
    if (pin) await page.mouse.click(clip.x + pin.x * clip.width, clip.y + pin.y * clip.height)
  }

  await page.goto(url(app) + '?lang=' + locale)
  await page.locator('.demo-screen img').waitFor()
  await ready(page)
  const pitch = await page.locator('.pitch').boundingBox()
  await snap(
    t('Try the sample recording', '打开示例录屏'),
    t(
      'Click the numbered dots to follow along. Start with “Try a 10s recording”.',
      '跟着数字标记，把一段录屏做成可点击的指南。先点「试用 10 秒录屏」。',
    ),
    button('Try a 10s recording', '试用 10 秒录屏'),
    {
      point: [0.4, 0.5],
      area: { width: Math.ceil(pitch.x + pitch.width + 20), height: Math.ceil(pitch.y + pitch.height + 32) },
    },
  )

  await page.locator('.sample-modal video').evaluate(async (video) => {
    video.pause()
    await new Promise((done) => {
      video.addEventListener('seeked', done, { once: true })
      video.currentTime = 0.98
    })
  })
  const modal = await page.locator('.sample-modal').boundingBox()
  await snap(
    t('Extract the steps', '提取操作步骤'),
    t(
      'Leave subtitles checked so each step gets instructions. Click Extract steps.',
      '保持勾选字幕，点击「提取步骤」。字幕会自动填入每一步的操作说明。',
    ),
    button('Extract steps', '提取步骤'),
    {
      area: {
        x: Math.floor(modal.x) - 18,
        y: 0,
        width: Math.ceil(modal.width) + 36,
        height: viewport.height,
      },
    },
  )

  await page.locator('.step-row').nth(4).waitFor()
  assert.equal(await page.locator('.step-row').count(), 5)
  assert.match(await page.locator('.step-note').inputValue(), /Open/)
  await button('Dismiss', '知道了').click()
  const hotspot = button('Hotspot', '点击点')
  await snap(
    t('Choose Hotspot', '选择「点击点」工具'),
    t(
      'Five screens appear on the left. With the first one selected, click Hotspot above the image.',
      '左侧会列出五个画面。保持选中第一步，点击画面上方的「点击点」。',
    ),
    hotspot,
  )

  // Positions inside the built-in checklist recording, independent of the editor layout.
  const board = page.locator('.artboard')
  const points = [
    [0.25, 0.314],
    [0.116, 0.451],
    [0.405, 0.314],
    [0.119, 0.314],
  ]
  const tools = await page.locator('.tool-strip').boundingBox()
  const stage = await page.locator('.stage').boundingBox()
  const area = {
    x: tools.x,
    y: tools.y,
    width: tools.width,
    height: Math.ceil(stage.y + stage.height - tools.y),
  }
  await snap(
    t('Place the first hotspot', '标出第一个点击位置'),
    t(
      'Click the Open tab in the screenshot. Readers will click that spot to advance to step 2.',
      '在截图中点击 Open 标签。读者点这个位置，就能进入第二步。',
    ),
    board,
    { icon: false, point: points[0], area },
  )
  await board.locator('.hotspot').waitFor()
  await snap(
    t('Hide the project name', '遮住项目名'),
    t(
      'Choose Redact, then drag a rectangle over the project name above “Launch checklist”.',
      '选择「遮挡」，再拖出一个矩形，盖住 Launch checklist 上方的项目名。',
    ),
    button('Redact', '遮挡'),
    { area },
  )
  const box = await board.boundingBox()
  await page.mouse.move(box.x + 0.114 * box.width, box.y + 0.096 * box.height)
  await page.mouse.down()
  await page.mouse.move(box.x + 0.258 * box.width, box.y + 0.15 * box.height, { steps: 6 })
  await page.mouse.up()
  const repeat = button('Mask this area on all steps', '对所有步骤遮挡此处')
  await repeat.waitFor()
  await snap(
    t('Apply the mask to every step', '把遮挡应用到每一步'),
    t(
      'The name stays in one place. Select “Mask this area on all steps” to cover it on all five screens.',
      '这段录屏里的项目名位置固定。点击「对所有步骤遮挡此处」，一次盖住五张截图里的项目名。',
    ),
    repeat,
    { area },
  )
  await button('Dismiss', '知道了').click()
  assert.equal(await page.locator('.thumbnail span span').count(), 5)
  const select = (n) =>
    page
      .getByRole('listitem')
      .nth(n - 1)
      .getByRole('button')
      .click()
  for (let i = 1; i < points.length; i++) {
    await select(i + 1)
    await hotspot.click()
    const b = await board.boundingBox()
    await board.click({ position: { x: b.width * points[i][0], y: b.height * points[i][1] } })
    await board.locator('.hotspot').waitFor()
  }
  await select(1)
  await snap(
    t('Preview the guide', '预览指南'),
    t(
      'Add hotspots to steps 2–4 in the same way. Leave the last screen as the result, then click Preview.',
      '用同样的方法给第 2 至 4 步添加点击点。最后一步只展示结果。点「预览」试一遍。',
    ),
    button('Preview', '预览'),
  )
  const preview = page.frameLocator('.preview-modal iframe')
  const first = active(preview).locator('.pin')
  await first.waitFor()
  await snap(
    t('Test the hotspot', '试用第一个点击点'),
    t(
      'Click the dot beside Open. The next screen should show just the three unfinished tasks.',
      '点击 Open 旁边的标记。下一屏应该只显示三项未完成的任务。',
    ),
    first,
    { icon: false, point: [0.4, 0.5] },
  )
  await preview.locator('section:nth-of-type(2):visible').waitFor()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    snap(
      t('Download the HTML', '下载 HTML'),
      t(
        'Check the mask on the new screen. Click Download HTML to save a single file that works offline.',
        '确认切换后项目名仍被遮住。点击「下载 HTML」，把指南保存为一个可离线打开的文件。',
      ),
      button('Download HTML', '下载 HTML'),
    ),
  ])
  assert.match(file.suggestedFilename(), /\.html$/)
  const result = await readFile(await file.path(), 'utf8')
  await page.goto('about:blank')
  await page.setContent(result)
  await ready(page)
  // Check pixels in the actual download, independently of the editor's selection overlays.
  const covered = await page.locator('main section img').evaluateAll((images) =>
    images.map((image) => {
      const canvas = document.createElement('canvas')
      const w = (canvas.width = image.naturalWidth)
      const h = (canvas.height = image.naturalHeight)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(w * 0.12, h * 0.107, w * 0.127, h * 0.034)
      return data.every((value, i) => (i % 4 === 3 ? value === 255 : value < 70))
    }),
  )
  assert.deepEqual(covered, Array(5).fill(true), 'Review the project name mask on every exported screen.')
  for (let i = 1; i <= 4; i++) {
    const pin = active(page).locator('.pin')
    assert.equal(await pin.textContent(), String(i))
    await pin.click()
  }
  await snap(
    t('Review the saved guide', '检查下载的指南'),
    t(
      'Open the file in a browser. Follow all four hotspots and check each mask before sharing the HTML.',
      '用浏览器打开下载的文件。依次点过四个标记，逐一核对每张图的遮挡，再把 HTML 分享给同事。',
    ),
  )
  return { inputs, recipe }
}

export async function buildFirstGuide({ app, outDir }) {
  const browser = await chromium.launch()
  try {
    for (const locale of ['en', 'zh']) {
      const context = await browser.newContext({
        locale: locale === 'zh' ? 'zh-CN' : 'en-US',
        viewport,
        offline: true,
        reducedMotion: 'reduce',
        acceptDownloads: true,
      })
      const errors = []
      context.on('request', (r) => {
        if (/^https?:/i.test(r.url())) errors.push(r.url())
      })
      const page = await context.newPage()
      page.on('pageerror', (error) => errors.push(error.message))
      const { inputs, recipe } = await capture(page, app, locale)
      const output = join(outDir, locale === 'zh' ? 'first-guide.zh.html' : 'first-guide.html')
      const settings = { locale, maxSteps: inputs.length, credit: true, hideTimes: true }
      await withRenderer(inputs, 'images', settings, recipe, async (_, render) => {
        await writeFile(output, await render('html'))
      })
      await page.goto(url(output))
      await ready(page)
      assert.equal(await page.locator('main section').count(), recipe.steps.length)
      for (const step of recipe.steps) {
        const view = active(page)
        assert.equal(await view.locator('h2').innerText(), step.title)
        if (step.pin) await view.locator('.pin').click()
      }
      await active(page).locator('.next').click()
      assert.equal(await active(page).locator('h2').innerText(), recipe.steps[0].title)
      assert.deepEqual(errors, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
}
