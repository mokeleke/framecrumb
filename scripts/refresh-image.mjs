/** Capture the real comparison and the resulting editor instructions.
 * Run after npm run build. Only the local checklist fixture is restyled. */
import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'

const root = fileURLToPath(new URL('../', import.meta.url))
const local = (name) => resolve(root, '.local/refresh-image', name)
const example = (name) => resolve(root, 'examples/playwright', name)
const app = pathToFileURL(resolve(root, 'dist/index.html')).href + '?lang=en'
const target = resolve(root, 'docs/assets/refresh.png')
const fixture = JSON.parse(await readFile(example('steps.json'), 'utf8'))
const fontPath = '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'
const font = 'data:font/woff2;base64,' + (await readFile(example(fontPath))).toString('base64')
const html = (await readFile(example('index.html'), 'utf8')).replace(fontPath, font)
const press = (page, name) => page.getByRole('button', { name, exact: true }).click()

async function settle(page) {
  await page.mouse.move(1, 1)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].filter((el) => el.hasAttribute('src')).map((el) => el.decode()))
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
}

// Capture the same actions in two versions of the checklist. In the new
// version a quick-add button and a due date appear without moving the tasks.
async function checklist(context, updated) {
  const page = await context.newPage()
  const viewport = { width: 680, height: 430 }
  await page.setViewportSize(viewport)
  await page.setContent(html)
  await page.addStyleTag({
    content: `
    main {margin:10px; padding:20px 28px 14px; height:410px; border-radius:14px}
    .project {font-size:14px} h1 {font-size:30px}
    nav {margin:18px 0 12px; gap:4px}
    [role=tab] {font-size:16px; padding-inline:13px 16px}
    [role=tab] svg {margin-right:15px}
    [role=tab] span {font-size:14px}
    ul {min-height:223px} li {height:56px; font-size:17px; gap:14px; padding:0 6px 0 18px}
    small {font-size:14px; font-weight:600; padding:5px 10px}
    #add {margin-left:auto; background:#127459; color:white; border-radius:9px; font-weight:600;
      font-size:16px; padding:0 16px; height:40px; display:flex; align-items:center; gap:8px}
    #add b {font-size:23px; line-height:1; font-weight:400}
    .due {background:#fff0d5; color:#9a500c; display:flex; align-items:center; gap:6px}
    .due::before {content:''; border-radius:50%; width:7px; height:7px; background:#d37816}
    .due + small {margin-left:0}
  `,
  })
  if (updated)
    await page.evaluate(() => {
      const add = document.createElement('button')
      add.id = 'add'
      add.innerHTML = '<b>+</b> Add task'
      document.querySelector('nav').append(add)
      add.onclick = () => {
        const name = prompt('New task')?.trim()
        if (name) {
          tasks.push({ name, group: 'Docs', done: false })
          show(0)
        }
      }
      const date = () => {
        const row = document.querySelector('[aria-label="Record the walkthrough"]')?.parentElement
        if (!row || row.querySelector('.due')) return
        const label = document.createElement('small')
        label.textContent = 'Due today'
        label.className = 'due'
        row.lastElementChild.before(label)
      }
      new MutationObserver(date).observe(document.querySelector('ul'), { childList: true })
      date()
    })
  const frames = []
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const task = page.getByRole('checkbox', { name: 'Record the walkthrough' })
  async function capture(anchor, offsetX) {
    await settle(page)
    const box = await anchor.boundingBox()
    const path = local((updated ? 'new-' : 'old-') + (frames.length + 1) + '.png')
    await page.screenshot({ path, animations: 'disabled' })
    frames.push({
      path,
      x: (box.x + offsetX) / viewport.width,
      y: (box.y + box.height / 2) / viewport.height,
    })
  }
  await capture(tab('Open'), 22)
  await tab('Open').click()
  await expect(page.getByRole('checkbox')).toHaveCount(3)
  await capture(task, -15)
  await task.click()
  await expect(page.getByRole('checkbox')).toHaveCount(2)
  await capture(tab('Done'), 22)
  await tab('Done').click()
  await expect(task).toBeChecked()
  await capture(task, -15)
  await page.close()
  return frames
}

async function save(page, file) {
  const pending = page.waitForEvent('download')
  await press(page, 'Save project')
  await (await pending).saveAs(local(file))
  return JSON.parse(await readFile(local(file), 'utf8'))
}

async function capture(context, old, updated) {
  const page = await context.newPage()
  await page.goto(app)
  await page.getByTestId('files').setInputFiles(old.map((f) => f.path))
  await expect(page.locator('.step-row')).toHaveCount(4)
  await page.getByLabel('Guide title', { exact: true }).fill(fixture.title)
  for (const [i, frame] of old.entries()) {
    await page.getByRole('listitem').nth(i).getByRole('button').click()
    await page.getByLabel('Step title', { exact: true }).fill(fixture.steps[i].title)
    await page.getByLabel('Instructions', { exact: true }).fill(fixture.steps[i].note)
    await press(page, 'Hotspot')
    const image = page.getByRole('group', { name: 'Step image' }).locator('img')
    const bounds = await image.boundingBox()
    await page.mouse.click(bounds.x + frame.x * bounds.width, bounds.y + frame.y * bounds.height)
  }
  const before = await save(page, 'original.crumb')
  assert.ok(before.frames.every((f) => f.pin))
  await page.goto(app + '&reopen=1')
  await page.getByTestId('files').setInputFiles(local('original.crumb'))
  await press(page, 'Refresh screenshots')
  await page.getByLabel('New recording or screenshots').setInputFiles(updated.map((f) => f.path))
  await press(page, 'Compare step 2')
  await expect(page.getByLabel('Replacement screen')).toHaveValue('1')
  await page.getByRole('checkbox', { name: 'Highlight changes' }).check()
  const overlay = page.getByRole('img', { name: 'Visible changes on the new screen' })
  await expect(overlay).toBeVisible()
  await expect(page.locator('.comparison-pin')).toHaveCount(2)
  await expect(overlay.locator('g > g')).toHaveCount(2)
  await settle(page)
  const replacement = await page.locator('.comparison-frame img').nth(1).getAttribute('src')
  assert.ok(replacement)
  await page.getByRole('dialog').screenshot({ path: local('dialog.png') })
  const start = await page.locator('.compare-title').boundingBox()
  const end = await page.locator('.compare-action').boundingBox()
  const review = await page.screenshot({
    path: local('review.png'),
    clip: {
      x: start.x - 4,
      y: start.y - 3,
      width: start.width + 8,
      height: end.y + end.height - start.y + 6,
    },
  })
  await press(page, 'Use this screen')
  await press(page, 'Apply changes (1)')
  await page.getByRole('listitem').nth(1).getByRole('button').click()
  const image = page.getByRole('group', { name: 'Step image' }).locator('img')
  await expect(image).toHaveAttribute('src', replacement)
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(before.frames[1].note)
  await settle(page)
  const instructions = await page.locator('.caption').screenshot({ path: local('instructions.png') })
  const after = await save(page, 'updated.crumb')
  const copy = (guide) => guide.frames.map(({ title, note, pin }) => ({ title, note, pin }))
  assert.deepEqual(copy(after), copy(before))
  assert.notEqual(after.frames[1].src, before.frames[1].src)
  await page.close()
  return { review, instructions }
}

// The captions outside the screenshots distinguish the two points in time.
async function compose(browser, { review, instructions }) {
  // Read PNG widths from their IHDR chunks. Place each crop at its native
  // pixel dimensions so tiny labels and change outlines stay crisp.
  const width = Math.max(review.readUInt32BE(16), instructions.readUInt32BE(16)) + 140
  const page = await browser.newPage({
    viewport: { width, height: 1800 },
    deviceScaleFactor: 1,
    offline: true,
  })
  const src = (bytes) => 'data:image/png;base64,' + bytes.toString('base64')
  await page.setContent(`<!doctype html><style>
    @font-face{font-family:Inter;font-weight:100 900;src:url("${font}") format("woff2")}
    *{box-sizing:border-box}
    body{margin:0;background:#f5f5f2;font-family:Inter,sans-serif;color:#1b1d20}
    main{padding:36px 42px 42px}
    section{border:1px solid #dbddd7;border-radius:27px;background:#fff;overflow:hidden;
      box-shadow:0 3px 6px #181c2210;padding:27px 27px 24px}
    h2{font-size:30px;letter-spacing:-.035em;font-weight:670;margin:0 0 21px;display:flex;align-items:center;gap:16px}
    h2 span{display:grid;place-items:center;width:39px;height:39px;border-radius:12px;
      background:#fee8e1;color:#bc381f}
    svg{width:27px;height:27px;stroke:currentColor;fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-width:2.2}
    img{display:block;margin:0 auto;height:auto}
    section+section{margin-top:24px;padding-bottom:0}
    section+section h2{margin-bottom:18px}
    section+section h2 span{background:#e1f4e8;color:#166243}
  </style><main>
    <section>
      <h2><span><svg viewBox="0 0 24 24"><path d="M3 7H21L16 2M21 17H3L8 22"/></svg></span>Compare the two versions</h2>
      <img src="${src(review)}">
    </section>
    <section>
      <h2><span><svg viewBox="0 0 24 24"><path d="M4 12L10 18 20 6"/></svg></span>Keep the instructions and hotspot</h2>
      <img src="${src(instructions)}">
    </section>
  </main>`)
  await settle(page)
  const bytes = await page.locator('main').screenshot({ path: target })
  console.log('Wrote docs/assets/refresh.png · ' + (bytes.length / 1024).toFixed(1) + ' KiB')
}

await mkdir(local(''), { recursive: true })
await mkdir(resolve(root, 'docs/assets'), { recursive: true })
const browser = await chromium.launch({
  args: ['--disable-lcd-text', '--font-render-hinting=none', '--force-color-profile=srgb'],
})
try {
  const context = await browser.newContext({
    offline: true,
    locale: 'en-US',
    reducedMotion: 'reduce',
    viewport: { width: 1400, height: 932 },
    deviceScaleFactor: 1.5,
  })
  const old = await checklist(context, false)
  const updated = await checklist(context, true)
  if (process.argv.includes('--pair')) {
    const out = resolve(root, 'examples/compare')
    await mkdir(out, { recursive: true })
    await copyFile(old[1].path, resolve(out, 'before.png'))
    await copyFile(updated[1].path, resolve(out, 'after.png'))
    console.log('Saved the two versions of step 2 in examples/compare.')
  } else {
    await compose(browser, await capture(context, old, updated))
  }
} finally {
  await browser.close()
}
