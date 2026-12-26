import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, expect } from '@playwright/test'

const here = dirname(fileURLToPath(import.meta.url))
const source = resolve(here, '../playwright')
const app = pathToFileURL(resolve(here, '../../dist/index.html')).href + '?lang=en'
const viewport = { width: 800, height: 500 }
const captions = [
  ['Select Open to see unfinished tasks.', '点击 Open，只看未完成的任务。'],
  ['Check “Record the walkthrough”.', '勾选第一项“Record the walkthrough”。'],
  ['Select Done to review completed tasks.', '点击 Done，查看已完成的任务。'],
  ['Select All to return to the full checklist.', '点击 All，返回全部任务。'],
  ['Confirm that 2 of 4 tasks are complete.', '确认右上角显示 4 项任务中已完成 2 项。'],
]

// Playwright records the page only. Draw a small indicator that follows real
// pointer events, so the next target is visible even in a still frame.
async function checklist(page) {
  const font = '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'
  const bytes = await readFile(resolve(source, font))
  const html = await readFile(join(source, 'index.html'), 'utf8')
  await page.setContent(html.replace(font, 'data:font/woff2;base64,' + bytes.toString('base64')))
  await page.evaluate(async () => {
    await document.fonts.ready
    if (!document.fonts.check('14px Inter')) throw new Error('Could not load the local Inter font.')
    const pointer = document.createElement('div')
    pointer.style.cssText = 'position:fixed;top:-18px;left:-18px;pointer-events:none;z-index:10'
    pointer.innerHTML = `<svg width="44" height="46" viewBox="0 0 44 46">
      <circle cx="18" cy="18" r="15" fill="#f34d2f" fill-opacity=".11" stroke="#f34d2f" stroke-width="1.5"/>
      <path d="M18 18L22 39 26 32 31 41 35 39 30 30 38 30Z" fill="#172022" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
    </svg>`
    document.body.append(pointer)
    document.addEventListener('pointermove', (e) => {
      pointer.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'
    })
    const ring = pointer.querySelector('circle')
    document.addEventListener('pointerdown', () => ring.setAttribute('fill-opacity', '.55'))
    document.addEventListener('pointerup', () => ring.setAttribute('fill-opacity', '.11'))
  })
}

async function record(browser, path) {
  const page = await browser.newPage({ viewport, offline: true, locale: 'en-US', deviceScaleFactor: 1 })
  await checklist(page)
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const item = page.getByRole('checkbox', { name: 'Record the walkthrough' })
  const rows = page.getByRole('checkbox')
  let x = 420,
    y = 118
  await page.mouse.move(x, y)
  await expect(rows).toHaveCount(4)
  await page.screencast.start({ path, size: viewport, fps: 15, quality: 90 })
  const start = performance.now()
  const times = [0]

  async function point(target, left, click = true) {
    const began = performance.now()
    const box = await target.boundingBox()
    assert.ok(box)
    const endX = box.x + left,
      endY = box.y + box.height / 2
    for (let i = 1; i <= 12; ++i) {
      const fraction = (1 - Math.cos((i * Math.PI) / 12)) / 2
      await page.mouse.move(x + (endX - x) * fraction, y + (endY - y) * fraction)
    }
    x = endX
    y = endY
    await page.waitForTimeout(Math.max(0, 1900 - (performance.now() - began)))
    if (!click) return
    await page.mouse.down()
    await page.waitForTimeout(100)
    await page.mouse.up()
    times.push(Math.round(performance.now() - start))
  }
  await point(tab('Open'), 22)
  await expect(rows).toHaveCount(3)
  await expect(item).not.toBeChecked()
  await point(item, 11)
  await expect(rows).toHaveCount(2)
  await expect(item).toHaveCount(0)
  await point(tab('Done'), 22)
  await expect(item).toBeChecked()
  await point(tab('All'), 22)
  await expect(rows).toHaveCount(4)
  await expect(page.locator('#total')).toHaveText('2 of 4')
  await point(page.locator('.ring'), 20, false)
  await page.screencast.stop()
  await page.close()
  return times
}

// Use the same local FFmpeg installation as Playwright's recorder. A second
// VP9 pass makes static parts of the checklist cheaper to store and removes
// the original container's capture date.
async function compact(directory) {
  const metadata = new URL('browsers.json', import.meta.resolve('playwright-core/package.json'))
  const { browsers } = JSON.parse(await readFile(metadata, 'utf8'))
  const { revision } = browsers.find((entry) => entry.name === 'ffmpeg')
  const cache = chromium.executablePath().split(/[\\/]chromium-\d+[\\/]/)[0]
  const binary = { win32: 'ffmpeg-win64.exe', darwin: 'ffmpeg-mac', linux: 'ffmpeg-linux' }[process.platform]
  const ffmpeg = join(cache, 'ffmpeg-' + revision, binary)
  execFileSync(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-i',
      join(directory, 'capture.webm'),
      '-map_metadata',
      '-1',
      '-an',
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '0',
      '-crf',
      '22',
      '-deadline',
      'good',
      '-cpu-used',
      '3',
      '-g',
      '75',
      '-y',
      join(directory, 'sample.webm'),
    ],
    { windowsHide: true },
  )
}

function srt(times, language) {
  const format = (ms) => new Date(ms).toISOString().slice(11, 23).replace('.', ',')
  return captions
    .map((pair, i) => `${i + 1}\n${format(times[i])} --> ${format(times[i + 1])}\n${pair[language]}\n`)
    .join('\n')
}

async function verify(browser, directory, boundaries) {
  const file = join(directory, 'sample.webm')
  const video = await readFile(file)
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 920 } })
  const metadata = await page.evaluate(
    async (src) => {
      const element = document.createElement('video')
      element.src = src
      await new Promise((resolve, reject) => {
        element.onloadedmetadata = resolve
        element.onerror = reject
      })
      return {
        width: element.videoWidth,
        height: element.videoHeight,
        ms: Math.round(element.duration * 1000),
      }
    },
    'data:video/webm;base64,' + video.toString('base64'),
  )
  assert.equal(metadata.width, viewport.width)
  assert.equal(metadata.height, viewport.height)
  assert.ok(metadata.ms >= 8000 && metadata.ms <= 14000)
  console.log(`${metadata.width} × ${metadata.height}, ${metadata.ms / 1000} s, ${video.length} bytes`)
  if (boundaries) boundaries.push(metadata.ms)
  for (const [language, name] of ['sample.srt', 'sample.zh.srt'].entries()) {
    const subtitles = join(directory, name)
    if (boundaries) await writeFile(subtitles, srt(boundaries, language))
    await page.goto(app)
    await page.getByTestId('files').setInputFiles(file)
    await page.locator('.step-row').first().waitFor({ timeout: 30_000 })
    assert.equal(await page.locator('.step-row').count(), captions.length)
    await page.getByRole('button', { name: 'Import subtitles' }).click()
    await page.locator('input[accept*=".srt"]').setInputFiles(subtitles)
    await expect(page.locator('.subtitle-list input:checked')).toHaveCount(captions.length)
    await page.getByRole('button', { name: /Apply instructions/ }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save project' }).click()
    const { frames } = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    assert.deepEqual(
      frames.map((frame) => frame.note),
      captions.map((pair) => pair[language]),
    )
    const cueTimes = [
      ...(await readFile(subtitles, 'utf8')).matchAll(/(\d\d:\d\d:\d\d,\d{3}) --> (\d\d:\d\d:\d\d,\d{3})/g),
    ]
    const ms = (stamp) => Date.parse('1970-01-01T' + stamp.replace(',', '.') + 'Z')
    frames.forEach(({ time }, i) => {
      assert.ok(time * 1000 >= ms(cueTimes[i][1]) && time * 1000 < ms(cueTimes[i][2]))
    })
    console.log(name, frames.map((f) => f.time.toFixed(2)).join(', '), 's')
  }
  await page.close()
}

const args = process.argv.slice(2)
if (args.length && (args.length !== 1 || args[0] !== '--check'))
  throw new Error('Usage: node examples/recording/capture.mjs [--check]')
const check = args[0] === '--check'
const directory = check ? here : join(here, '.local')
if (!check) await mkdir(directory, { recursive: true })
const browser = await chromium.launch({
  args: ['--disable-lcd-text', '--font-render-hinting=none', '--force-color-profile=srgb'],
})
try {
  const times = check ? undefined : await record(browser, join(directory, 'capture.webm'))
  if (!check) await compact(directory)
  await verify(browser, directory, times)
} finally {
  await browser.close()
}
