import { expect, test, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

test.use({ trace: 'off' })
const url = pathToFileURL(resolve('dist/index.html')).href
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const one = '1000000'
const exec = promisify(execFile)
const cli = (...args: string[]) =>
  exec(process.execPath, ['bin/framecrumb.mjs', ...args], { windowsHide: true })

test('a 1 MB zoom GIF keeps all four steps and its full playback time', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium GIF ImageDecoder.')
  await page.context().setOffline(true)
  await page.setViewportSize({ width: 355, height: 728 })
  await page.goto(url + '?lang=zh&demo=trace')
  await expect(page.locator('.step-row')).toHaveCount(4)
  await button(page, '导出').click()
  await page.locator('.export-option.gif').click()
  await page.getByRole('checkbox', { name: '放大点击位置' }).check()
  const limit = page.getByRole('combobox', { name: '体积上限' })
  const width = page.getByRole('combobox', { name: '宽度' })
  await expect(limit).toHaveValue('0')
  await limit.selectOption(one)
  await width.selectOption('1200')
  await button(page, '预览 GIF').click()
  await expect(page.locator('.gif-preview img')).toBeVisible({ timeout: 26000 })
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, '下载 GIF').click()])
  const raw = await readFile(await download.path())
  expect(raw.length).toBeLessThanOrEqual(1_000_000)
  await expect(page.locator('.gif-meta span')).toHaveAttribute(
    'title',
    raw.length.toLocaleString('zh') + ' 字节',
  )
  await expect(page.locator('.gif-meta span')).toContainText(raw.length < 1_000_000 ? 'kB' : 'MB')
  expect(raw.readUInt16LE(6)).toBeLessThan(1200)
  expect(raw.readUInt16LE(6)).toBeGreaterThanOrEqual(320)
  const playback = await page.evaluate(async (s) => {
    const d = new ImageDecoder({ type: 'image/gif', data: Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) })
    await d.tracks.ready
    const total = d.tracks.selectedTrack!.frameCount
    const ms: number[] = []
    for (let i = 0; i < total; i++) {
      const { image } = await d.decode({ frameIndex: i })
      ms.push(image.duration! / 1000)
      image.close()
    }
    d.close()
    return ms
  }, raw.toString('base64'))
  expect(playback.at(-1)).toBe(2200)
  expect(playback.length).toBeGreaterThanOrEqual(28)
  const count = (playback.length - 1) / 3
  expect(Number.isInteger(count)).toBe(true)
  for (let i = 0; i < 3; i++)
    expect(playback.slice(i * count, (i + 1) * count).reduce((a, v) => a + v, 0)).toBe(2200)
  await button(page, '调整设置').click()
  await expect(limit).toHaveValue(one)
  await expect(width).toHaveValue('1200')
})

// A busy, changing image on every slide cannot be compressed to 1 MB
// even at 320 px. Use disposable data, no imported recordings or network.
test('an impossible limit keeps the GIF settings and never writes a partial export', async ({
  page,
}, info) => {
  test.setTimeout(90000)
  await page.context().setOffline(true)
  await page.goto(url + '?lang=en')
  const shots = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 240
    const c = canvas.getContext('2d')!
    const image = c.createImageData(320, 240)
    let seed = 112358
    return Array.from({ length: 20 }, () => {
      for (let j = 0; j < image.data.length; j += 4) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        image.data[j] = seed >>> 24
        image.data[j + 1] = (seed >>> 16) & 255
        image.data[j + 2] = (seed >>> 8) & 255
        image.data[j + 3] = 255
      }
      c.putImageData(image, 0, 0)
      return canvas.toDataURL('image/jpeg', 0.87).split(',')[1]
    })
  })
  const inputs = []
  for (const [i, s] of shots.entries()) {
    const path = info.outputPath('step-' + i + '.jpg')
    await writeFile(path, Buffer.from(s, 'base64'))
    inputs.push(path)
  }
  let downloads = 0
  page.on('download', () => downloads++)
  await page.getByTestId('files').setInputFiles(inputs)
  await expect(page.locator('.step-row')).toHaveCount(20)
  await button(page, 'Export').click()
  await page.locator('.export-option.gif').click()
  const limit = page.getByRole('combobox', { name: 'File limit' })
  await limit.selectOption(one)
  await page.getByRole('combobox', { name: 'Width' }).selectOption('600')
  await button(page, 'Download').click()
  await expect(page.locator('.fit-note[role=alert]')).toContainText('Raise the limit', { timeout: 35000 })
  await expect(limit).toHaveValue(one)
  expect(downloads).toBe(0)
  await limit.selectOption('10000000')
  await expect(page.locator('.fit-note[role=alert]')).toHaveCount(0)
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()])
  expect((await readFile(await download.path())).length).toBeLessThanOrEqual(10_000_000)
  const target = info.outputPath('test.gif'),
    original = info.outputPath('first.html')
  await writeFile(original, 'before')
  await writeFile(target, 'keep')
  await expect(
    cli(...inputs, '--force', '--max-gif-mb', '1', '--width', '320', '-o', original, '-o', target),
  ).rejects.toThrow(/Could not fit the GIF/)
  expect(await readFile(original, 'utf8')).toBe('before')
  expect(await readFile(target, 'utf8')).toBe('keep')
})

test('CLI flags reject invalid budgets and create repeatable capped GIFs', async ({}, info) => {
  test.setTimeout(60000)
  const target = info.outputPath('demo.gif')
  const input = 'examples/playwright/checklist.zip'
  const args = [
    input,
    '--zoom',
    '--max-gif-mb',
    '1',
    '--config',
    'examples/playwright/steps.json',
    '-o',
    target,
  ]
  await cli(...args)
  const before = await readFile(target)
  expect(before.length).toBeLessThanOrEqual(1_000_000)
  await cli(...args, '--check')
  expect((await readFile(target)).equals(before)).toBe(true)
  await expect(cli(input, '--max-gif-mb', '10', '-o', info.outputPath('foo.png'))).rejects.toThrow(
    /requires a .gif output/,
  )
  for (const bad of ['NaN', '0', '1.5', '101'])
    await expect(cli(input, '--max-gif-mb', bad, '-o', target)).rejects.toThrow(/must be an integer/)
})
