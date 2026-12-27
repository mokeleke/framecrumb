import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

test.use({ trace: 'off' })
const app = pathToFileURL(resolve('dist/index.html')).href
type Raster = { width: number; height: number; data: Buffer }
const png = createRequire(import.meta.url)('pngjs').PNG.sync as {
  read(bytes: Buffer): Raster
  write(image: Raster): Buffer
}
const secret = 'private-source-44'
function project() {
  const width = 360,
    height = 240
  const data = Buffer.alloc(width * height * 4)
  // Solid pink rectangle inside the mask, a visible blue background outside.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const hidden = x >= 135 && x < 225 && y >= 90 && y < 150
      data.writeUInt32BE(hidden ? 0xff0099ff : 0x3979f1ff, (y * width + x) * 4)
    }
  const raw = Buffer.concat([png.write({ width, height, data }), Buffer.from(secret)])
  const frame = {
    time: 1.2,
    src: 'data:image/png;base64,' + raw.toString('base64'),
    title: 'Review <draft> 一',
    note: 'Check the blue area.\nA & B',
    marks: [{ kind: 'mask', x: 0.25, y: 0.25, w: 0.5, h: 0.5 }],
  }
  const body = {
    format: 'framecrumb',
    version: 1,
    title: 'Safety & privacy',
    frames: [frame, { ...frame, title: '', time: null, note: '确认遮挡。', pin: { x: 0.09, y: 0.1 } }],
  }
  return Buffer.from(JSON.stringify(body))
}
function inspect(bytes: Buffer, credit: boolean) {
  const parts = unzipSync(bytes)
  const body = strFromU8(parts['word/document.xml'])
  expect(body).toContain('Safety &amp; privacy')
  expect(body).toContain('Review &lt;draft&gt; 一')
  expect(body).toContain('A &amp; B')
  expect(body).toContain('确认遮挡。')
  expect(body).toContain('<w:br/>')
  expect(body.match(/<wp:inline /g)).toHaveLength(2)
  expect(body.match(/w:val="Instruction"/g)).toHaveLength(2)
  expect(Object.keys(parts).sort()).toEqual(
    [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/footer1.xml',
      'word/styles.xml',
      'word/media/step-01.png',
      'word/media/step-02.png',
      ...(credit ? ['word/_rels/footer1.xml.rels'] : []),
    ].sort(),
  )
  for (const data of Object.values(parts)) expect(Buffer.from(data).includes(secret)).toBe(false)
  for (const n of [1, 2]) {
    const raster = png.read(Buffer.from(parts['word/media/step-0' + n + '.png']))
    expect([raster.width, raster.height]).toEqual([360, 240])
    const pixel = (x: number, y: number) => raster.data.readUInt32BE((y * 360 + x) * 4)
    let exposed = 0
    for (let y = 90; y < 150; y++) for (let x = 135; x < 225; x++) if (pixel(x, y) !== 0x171a21ff) exposed++
    expect(exposed).toBe(0)
    const visible = pixel(330, 200)
    expect(visible >>> 24).toBeLessThan(90)
    expect((visible >>> 8) & 255).toBeGreaterThan(205)
    if (n === 2) {
      let red = 0
      for (let y = 0; y < 85; y++) for (let x = 0; x < 97; x++) if (pixel(x, y) >>> 24 > 190) red++
      expect(red).toBeGreaterThan(80)
    }
  }
  return { body, parts }
}

for (const locale of ['en', 'zh']) {
  test(
    'offline Word download contains editable text and only baked screenshots in ' + locale,
    async ({ page, context }) => {
      await context.setOffline(true)
      const zh = locale === 'zh'
      if (zh) await page.setViewportSize({ width: 360, height: 680 })
      const external: string[] = []
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) external.push(r.url())
      })
      await page.goto(app + '?lang=' + locale)
      await page
        .locator('[data-testid=files]')
        .setInputFiles({ name: secret + '.crumb', mimeType: 'application/json', buffer: project() })
      await expect(page.locator('.step-row')).toHaveCount(2, { timeout: 24_000 })
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button(zh ? '导出' : 'Export').click()
      const modal = page.locator('.export-modal')
      await modal.getByRole('button', { name: zh ? /Word 文档/ : /Word document/ }).click()
      const times = modal.getByRole('checkbox', {
        name: zh ? '标题中包含时间戳' : 'Include timestamps in headings',
      })
      await expect(times).not.toBeChecked()
      if (zh) await modal.getByRole('checkbox', { name: '附上 Framecrumb 署名' }).uncheck()
      else await times.check()
      expect(await modal.evaluate((m) => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(1)
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        button(zh ? '下载' : 'Download').click(),
      ])
      expect(download.suggestedFilename()).toMatch(/\.docx$/)
      const { body } = inspect(await readFile(await download.path()), !zh)
      expect(body.includes('00:01.2')).toBe(!zh)
      expect(external).toEqual([])
    },
  )
}

test('CLI checks a Word handout against the same PNGs and preserves downstream edits', async ({
  browserName,
}, info) => {
  test.skip(browserName !== 'chromium', 'The CLI uses Chromium.')
  const exec = promisify(execFile)
  const path = info.outputPath('guide.docx')
  const source = info.outputPath(secret + '.crumb')
  await writeFile(source, project())
  const args = [
    resolve('bin/framecrumb.mjs'),
    source,
    '--no-credit',
    '--no-timestamps',
    '-o',
    path,
    '-o',
    info.outputPath('guide.md'),
  ]
  const command = (...extra: string[]) => exec(process.execPath, [...args, ...extra], { windowsHide: true })
  await command()
  const bytes = await readFile(path)
  const { body, parts } = inspect(bytes, false)
  expect(body).not.toContain('00:01.2')
  for (const n of [1, 2]) {
    const name = 'step-0' + n + '.png'
    expect(Buffer.from(parts['word/media/' + name])).toEqual(
      await readFile(info.outputPath('guide.assets', name)),
    )
  }
  await command('--check')
  await writeFile(path, 'edited downstream')
  await expect(command('--check')).rejects.toThrow(/outdated output/i)
  expect(await readFile(path, 'utf8')).toBe('edited downstream')
})
