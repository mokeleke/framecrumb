import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

test.use({ trace: 'off' })
const app = pathToFileURL(resolve('dist/index.html')).href

for (const lang of ['en', 'zh'] as const) {
  test(
    'the bundled trace opens offline, previews the same GIF it downloads and restores settings in ' + lang,
    async ({ page }) => {
      const cn = lang === 'zh'
      const errors: string[] = []
      const btn = (en: string, zh: string) => page.getByRole('button', { name: cn ? zh : en, exact: true })
      await page.context().setOffline(true)
      if (cn) await page.setViewportSize({ width: 375, height: 740 })
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) errors.push(r.url())
      })
      page.on('pageerror', (e) => errors.push(e.message))
      await page.addInitScript(() => {
        const create = URL.createObjectURL.bind(URL),
          revoke = URL.revokeObjectURL.bind(URL)
        const gifs = new Map<string, Blob>()
        URL.createObjectURL = (blob) => {
          const url = create(blob)
          if (blob instanceof Blob && blob.type === 'image/gif') gifs.set(url, blob)
          return url
        }
        URL.revokeObjectURL = (url) => {
          gifs.delete(url)
          revoke(url)
        }
        Object.assign(window, { gifs })
      })
      await page.addInitScript((denied) => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            async writeText(value: string) {
              if (denied) throw new Error('permission denied')
              Object.assign(window, { clipboardText: value })
            },
          },
        })
      }, cn)
      await page.goto(app + '?lang=' + lang + (cn ? '' : '&demo=trace'))
      if (cn) await btn('Try a Playwright trace', '试用 Playwright 跟踪文件').click()
      await expect(page.locator('.step-row')).toHaveCount(4)
      await expect(page.locator('.hotspot.static').first()).toBeVisible({ timeout: 2000 })
      if (!cn) await page.locator('.document-title').fill('Ship [now](test) & <details>')
      await btn('Export', '导出').click()
      await page.locator('.export-option.gif').click()
      const zoom = page.getByRole('checkbox', { name: cn ? '放大点击位置' : 'Zoom in on hotspots' })
      await expect(zoom).not.toBeChecked()
      await zoom.check()
      const options = page.locator('.gif-options select')
      await options.first().selectOption('1600')
      await options.last().selectOption('600')
      await btn('Preview GIF', '预览 GIF').click()
      const img = page.locator('.gif-preview img')
      await expect(img).toBeVisible({ timeout: 24000 })
      await expect(page.locator('.gif-meta')).toContainText('600 ×')
      await expect(page.locator('.gif-preview')).toBeInViewport()
      const active = () => page.evaluate(() => (window as unknown as { gifs: Map<string, Blob> }).gifs.size)
      for (let i = 0; i < 2; i++) {
        await btn('Show first frame', '查看首帧').click()
        await expect(img).toHaveAttribute('src', /^data:image\/png/)
        await expect.poll(active).toBe(0)
        await btn('Play again', '重新播放').click()
        await expect(img).toHaveAttribute('src', /^blob:/)
        await img.evaluate((el) => (el as HTMLImageElement).decode())
        await expect.poll(active).toBe(1)
      }
      const bytes = await img.evaluate(async (el) => {
        const file = (window as unknown as { gifs: Map<string, Blob> }).gifs.get(
          (el as HTMLImageElement).src,
        )!
        return new Promise<string>((resolve) => {
          const r = new FileReader()
          r.onload = () => resolve(String(r.result).split(',')[1])
          r.readAsDataURL(file)
        })
      })
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        btn('Download GIF', '下载 GIF').click(),
      ])
      expect(download.suggestedFilename()).toMatch(/\.gif$/)
      expect((await readFile(await download.path())).equals(Buffer.from(bytes, 'base64'))).toBe(true)
      await btn('Copy Markdown', '复制 Markdown').click()
      const filename = download.suggestedFilename()
      if (cn) {
        const input = page.locator('.gif-tip input')
        await expect(input).toHaveValue('![完成任务后，去哪里找它？](./' + filename + ')')
        await input.focus()
        expect(
          await input.evaluate(
            (el: HTMLInputElement) => el.selectionEnd! - el.selectionStart! === el.value.length,
          ),
        ).toBe(true)
      } else {
        await expect(page.locator('.gif-tip')).toContainText('Markdown copied.')
        expect(
          await page.evaluate(() => (window as unknown as { clipboardText: string }).clipboardText),
        ).toBe('![Ship \\[now\\]\\(test\\) &amp; &lt;details&gt;](./' + filename + ')')
      }
      await btn('Adjust settings', '调整设置').click()
      await expect(zoom).toBeChecked()
      await expect(options.first()).toHaveValue('1600')
      await expect(options.last()).toHaveValue('600')
      await btn('Cancel', '取消').click()
      await expect(page.locator('dialog[open]')).toHaveCount(0)
      expect(errors).toEqual([])
    },
  )
}

test('a zoom GIF keeps the mask on every frame, leaves unmarked steps wide and can be cancelled', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium GIF ImageDecoder for independent verification.')
  await page.context().setOffline(true)
  await page.goto(app)
  const js = buildSync({
    entryPoints: ['src/exports.ts'],
    bundle: true,
    format: 'iife',
    globalName: 'outputForTest',
    write: false,
  }).outputFiles[0].text
  await page.addScriptTag({ content: js })
  const stats = await page.evaluate(async () => {
    const { generate } = (window as unknown as { outputForTest: typeof import('../src/exports.ts') })
      .outputForTest
    const src = document.createElement('canvas')
    src.width = 800
    src.height = 500
    const draw = src.getContext('2d')!
    draw.fillStyle = 'white'
    draw.fillRect(0, 0, 800, 500)
    draw.fillStyle = '#fc00cc'
    draw.fillRect(345, 215, 110, 70)
    const input = {
      id: 'm',
      time: null,
      title: 'Redaction',
      note: '',
      width: 800,
      height: 500,
      src: src.toDataURL(),
      marks: [{ kind: 'mask' as const, x: 0.4, y: 0.4, w: 0.2, h: 0.2 }],
    }
    const guide = {
      title: 'Move',
      steps: [
        { ...input, pin: { x: 0.5, y: 0.5 } },
        { ...input, id: 'end' },
      ],
    }
    const opt = { locale: 'en' as const, zoom: true, delayMs: 1600, width: 600, credit: false }
    const progress: number[] = []
    const { file } = await generate(guide, 'gif', { ...opt, onProgress: (n) => progress.push(n) })
    const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type })
    await decoder.tracks.ready
    const count = decoder.tracks.selectedTrack!.frameCount
    const w: number[] = [],
      ms: number[] = []
    let exposed = 0
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { willReadFrequently: true })!
    for (let i = 0; i < count; ++i) {
      const { image } = await decoder.decode({ frameIndex: i })
      canvas.width = image.displayWidth
      canvas.height = image.displayHeight
      ctx.drawImage(image, 0, 0)
      ms.push((image.duration ?? 0) / 1000)
      image.close()
      const data = ctx.getImageData(0, 36, 600, 375).data
      let dark = 0
      for (let j = 0; j < data.length; j += 4) {
        if (data[j] > 200 && data[j + 1] < 60 && data[j + 2] > 150) exposed++
        if (data[j] < 50 && data[j + 1] < 50 && data[j + 2] < 50) dark++
      }
      w.push(dark)
    }
    decoder.close()
    const controller = new AbortController()
    const cancel = await generate(guide, 'gif', {
      ...opt,
      signal: controller.signal,
      onProgress(n) {
        if (n > 0.42) controller.abort()
      },
    }).then(
      () => false,
      (e) => e.name === 'AbortError',
    )
    const noTarget = await generate({ title: '', steps: [input] }, 'gif', opt).then(
      () => 'unexpected',
      (e) => e.message,
    )
    return { progress, count, w, ms, cancel, noTarget, exposed }
  })
  expect(stats.exposed).toBe(0)
  expect(stats.count).toBeGreaterThan(12)
  expect(stats.w[0]).toBeGreaterThan(7500)
  expect(Math.max(...stats.w)).toBeGreaterThan(stats.w[0] * 2.5)
  expect(Math.abs(stats.w.at(-2)! - stats.w[0])).toBeLessThan(250)
  expect(stats.ms.at(-1)).toBe(1600)
  expect(stats.ms.reduce((a, b) => a + b, 0)).toBe(3200)
  expect(stats.progress.at(-1)).toBe(1)
  expect(stats.progress.every((v, i, a) => !i || v >= a[i - 1])).toBe(true)
  expect(stats.cancel).toBe(true)
  expect(stats.noTarget).toContain('hotspot')
})

test('the CLI repeats a zoom export, and rejects conflicting or empty targets', async ({}, info) => {
  const run = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      ['bin/framecrumb.mjs', 'examples/playwright/checklist.zip', '--zoom', ...args],
      { windowsHide: true },
    )
  const out = info.outputPath('test.gif')
  const args = ['--config', 'examples/playwright/steps.json', '--width', '600', '-o', out]
  await run(...args)
  expect((await readFile(out)).subarray(0, 3).toString()).toBe('GIF')
  await run(...args, '--check')
  await expect(run(...args, '--no-pins')).rejects.toThrow(/--no-pins/)
  await expect(run(...args, '--delay', '200')).rejects.toThrow(/1000 ms/)
  await expect(run('-o', info.outputPath('other.png'))).rejects.toThrow(/\.gif or \.svg output/)
})
