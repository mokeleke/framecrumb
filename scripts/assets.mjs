/** Capture the real offline application. No mocked intercepts or hand-authored
 * frames. Playback is abbreviated and a pointer marks the interactions. */
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import gifenc from 'gifenc'
import { buildApp } from './build.mjs'

const { GIFEncoder, quantize, applyPalette } = gifenc
const root = fileURLToPath(new URL('../', import.meta.url))
const out = (path) => resolve(root, 'docs/assets/', path)
const scratch = (path) => resolve(root, '.local/asset-frames/', path)
const link = pathToFileURL(resolve(root, 'dist/index.html')).href
const button = (page, name) => page.getByRole('button', { name, exact: true })
const render = async (page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.images].filter((img) => img.hasAttribute('src')).map((img) => img.decode()),
    )
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })

await buildApp()
await mkdir(out(''), { recursive: true })
await mkdir(scratch(''), { recursive: true })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 640 },
    offline: true,
    reducedMotion: 'reduce',
    locale: 'en-US',
  })
  const page = await context.newPage()
  await page.goto(link + '?lang=en')
  await page.getByRole('img', { name: 'Design a travel postcard' }).waitFor()
  await render(page)

  // Use the real homepage components as a 2:1 link preview with larger type.
  await page.addStyleTag({
    content: `
    .home-header,.privacy-line,.drop-area,.samples,footer,.demo-head button {display:none!important}
    .home main{width:89%}
    .hero{height:640px;padding:0;display:grid;grid-template-columns: .93fr 1.22fr;gap:5%}
    .brand {font-size:35px;gap:12px;margin-bottom:43px}
    .brand svg{width:48px;height:48px}
    .pitch h1{font-size:65px;letter-spacing:-.065em;line-height:1.08}
    .pitch h1 .break-small{display:block}
    .intro{font-size:21px;line-height:1.45;max-width:435px;margin:29px 0 0;color:#525559}
    .demo-head>div{font-size:16px}
    .demo-head>div svg{width:20px;height:20px}
    .demo-nav .kicker{font-size:13px}
    .demo-nav h2{font-size:24px}
  `,
  })
  await page.evaluate(() => {
    document.querySelector('.overline').replaceWith(document.querySelector('.brand'))
    document.querySelector('.intro').textContent =
      'From a video, screenshots or a Playwright trace. Runs offline in your browser.'
  })
  await render(page)
  await page.screenshot({ path: out('social.png') })

  await page.setViewportSize({ width: 1160, height: 696 })
  await page.goto(link + '?lang=en&capture=1')
  await page.getByRole('img', { name: 'Design a travel postcard' }).waitFor()
  const gif = GIFEncoder()
  let number = 0
  async function snap(ms, locator, offset) {
    if (locator) {
      const box = await locator.boundingBox()
      const x = box.x + box.width * (offset?.[0] ?? 0.66),
        y = box.y + box.height * (offset?.[1] ?? 0.64)
      await page.mouse.move(x, y)
      await page.evaluate(
        ([x, y]) => {
          const pointer = document.createElement('div')
          pointer.id = 'capture-pointer'
          pointer.innerHTML =
            '<svg viewBox="0 0 48 48" width="48" height="48"><circle cx="18" cy="18" r="15" fill="#ff512b" fill-opacity="0.18" stroke="#f74f2b" stroke-width="1.7"/><path d="M17 16L20 38L25 32L31 42L36 39L30 29L38 28Z" fill="#15181a" stroke="white" stroke-width="1.7" stroke-linejoin="round"/></svg>'
          pointer.style.cssText =
            'pointer-events:none;position:fixed;z-index:9999;left:' + (x - 18) + 'px;top:' + (y - 18) + 'px'
          const modal = [...document.querySelectorAll('dialog[open]')].at(-1)
          ;(modal ?? document.body).appendChild(pointer)
        },
        [x, y],
      )
    }
    await render(page)
    const png = await page.screenshot({
      path: scratch(String(++number).padStart(2, '0') + '.png'),
      animations: 'disabled',
      caret: 'hide',
    })
    const { width, height, data } = PNG.sync.read(png)
    const pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    const palette = quantize(pixels, 256, { format: 'rgb565' })
    const index = applyPalette(pixels, palette)
    gif.writeFrame(index, width, height, { palette, delay: ms, repeat: 0, dispose: 1 })
    await page.evaluate(() => document.getElementById('capture-pointer')?.remove())
  }
  const click = async (name, ms) => {
    const b = button(page, name)
    await snap(ms, b)
    await b.click()
  }
  await click('Try a 10s recording', 1400)
  await page.locator('video').evaluate(async (v) => {
    v.pause()
    await new Promise((done) => {
      v.addEventListener('seeked', done, { once: true })
      v.currentTime = 0.98
    })
  })
  await click('Extract steps', 1450)
  await page.locator('.step-row').nth(4).waitFor()
  await button(page, 'Dismiss').click()
  await snap(1050)
  const board = page.locator('.artboard')
  const pin = async (index, x, y, capture) => {
    if (index > 1)
      await page
        .getByRole('listitem')
        .nth(index - 1)
        .getByRole('button')
        .click()
    await button(page, 'Hotspot').click()
    const box = await board.boundingBox()
    if (capture) await snap(650, board, [x, y])
    await board.click({ position: { x: x * box.width, y: y * box.height } })
    await page.locator('.hotspot.static').waitFor()
  }
  await click('Hotspot', 650)
  // Normalized positions of the four clicks in examples/recording/capture.mjs.
  await pin(1, 0.25, 0.314, true)
  await snap(950)
  await pin(2, 0.116, 0.451, false)
  await pin(3, 0.405, 0.314, false)
  await pin(4, 0.119, 0.314, false)
  await page.getByRole('listitem').first().getByRole('button').click()
  await button(page, 'Redact').click()
  const box = await board.boundingBox()
  const to = (x, y) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 6 })
  await to(0.086, 0.098)
  await page.mouse.down()
  await to(0.26, 0.148)
  await page.mouse.up()
  await click('Mask this area on all steps', 1200)
  await page.keyboard.press('Escape')
  await render(page)
  await page.screenshot({ path: scratch('editor.png') })
  await click('Preview', 850)
  const tour = page.frameLocator('iframe')
  await tour.locator('section:visible .pin').waitFor()
  for (let i = 0; i < 4; i++) {
    const pin = tour.locator('section:visible .pin')
    await snap(1100, pin)
    await pin.click()
  }
  await snap(1300)
  await button(page, 'Back to editor').click()
  await button(page, 'Export').click()
  await snap(1550, button(page, 'Download'))
  gif.finish()
  await writeFile(out('walkthrough.gif'), gif.bytes())
  console.log(
    'Captured ' + number + ' views of Framecrumb · ' + Math.ceil(gif.bytes().length / 1024) + ' KiB',
  )
} finally {
  await browser.close()
}
