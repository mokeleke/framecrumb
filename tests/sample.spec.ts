import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'

const app = pathToFileURL(resolve('dist/index.html')).href
// Decoding the full clip can take longer than a UI interaction on shared CI CPUs.
const decoding = { timeout: 15_000 }

test('the repository link has a readable label and stays on screen without contacting GitHub', async ({
  page,
  context,
}) => {
  await context.setOffline(true)
  const external: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) external.push(r.url())
  })
  for (const locale of ['zh', 'en']) {
    await page.goto(app + '?lang=' + locale)
    const link = page.locator('header').getByRole('link', { name: /GitHub/ })
    await expect(link).toHaveAttribute('href', 'https://github.com/mokeleke/framecrumb')
    await expect(link).toHaveAttribute('rel', /noreferrer/)
    await page.evaluate(() => document.fonts.ready)
    for (const width of [300, 320, 375, 535, 536, 544, 545, 821, 986, 1000, 1171, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      // Some browsers reserve space for a scrollbar in the CSS viewport.
      await page.waitForFunction((w) => window.innerWidth === w, width)
      const compact = await page.evaluate(() => matchMedia('(max-width: 535px)').matches)
      await expect(link).toHaveAccessibleName(
        compact ? 'GitHub' : locale === 'zh' ? '在 GitHub 收藏' : 'Star on GitHub',
      )
      await expect
        .poll(
          () =>
            link.evaluate((el) => {
              const rect = el.getBoundingClientRect()
              const header = el.closest('header')!
              return (
                header.scrollWidth <= header.clientWidth + 1 &&
                rect.left >= 0 &&
                rect.right <= innerWidth &&
                el.contains(document.elementFromPoint(rect.right - 4, rect.top + rect.height / 2))
              )
            }),
          { message: `Repository link hit area at ${width}px in ${locale}` },
        )
        .toBe(true)
    }
  }
  expect(external).toEqual([])
})

test('the arrow at the outer edge of the recording link is clickable at laptop widths', async ({ page }) => {
  await page.goto('/?lang=en')
  const sample = page.locator('.privacy-line button')
  await page.locator('.demo img').waitFor()
  for (const width of [950, 1024, 1080, 1160, 1440]) {
    await page.setViewportSize({ width, height: 860 })
    const box = (await sample.boundingBox())!
    const inside = await sample.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(rect.right - 2, rect.top + rect.height / 2))
    })
    expect(inside).toBe(true)
    if (width === 1080) {
      await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2)
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
    }
  }
})
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

for (const lang of ['en', 'zh'] as const) {
  test(
    'sample runs the real video and caption pipeline offline in ' + lang,
    async ({ page, context, browserName }, info) => {
      const zh = lang === 'zh'
      const calls: string[] = []
      page.on('request', (req) => {
        if (/^https?:/i.test(req.url())) calls.push(req.url())
      })
      await context.setOffline(true)
      await page.goto(app + '?lang=' + lang + (zh ? '' : '&demo=recording'))
      if (zh) await button(page, '试用 10 秒录屏').click()
      const dialog = page.getByRole('dialog')
      await Promise.race([
        dialog
          .locator('video')
          .evaluate(
            (el: HTMLVideoElement) =>
              new Promise<void>((resolve) => {
                if (el.readyState >= 2 || el.error) return resolve()
                for (const evt of ['loadeddata', 'error'])
                  el.addEventListener(evt, () => resolve(), { once: true })
              }),
          )
          .catch(() => {}),
        dialog
          .getByRole('alert')
          .waitFor({ timeout: 6000 })
          .catch(() => {}),
      ])
      const [input] = await Promise.all([
        page.waitForEvent('download'),
        button(page, zh ? '下载视频和字幕' : 'Video + subtitles').click(),
      ])
      const zip = unzipSync(await readFile(await input.path()))
      for (const f of ['sample.webm', 'sample.srt', 'sample.zh.srt'])
        expect(Buffer.from(zip[f]).equals(await readFile(resolve('examples/recording', f)))).toBe(true)
      if (await dialog.getByRole('alert').isVisible()) {
        expect(browserName).toBe('webkit')
        await dialog.getByRole('button', { name: zh ? '编辑示例' : 'Edit example' }).click()
        await expect(page.locator('.step-row')).toHaveCount(4)
        expect(calls).toEqual([])
        return
      }
      await page.screenshot({ path: info.outputPath('recording.png') })
      await button(page, zh ? '提取步骤' : 'Extract steps').click()
      await expect(page.locator('.step-row')).toHaveCount(5, decoding)
      const notes = (
        await readFile(zh ? 'examples/recording/sample.zh.srt' : 'examples/recording/sample.srt', 'utf8')
      )
        .trim()
        .split(/\r?\n\r?\n/)
        .map((cue) => cue.split(/\r?\n/).at(-1)!)
      for (const [i, note] of notes.entries()) {
        const step = page.getByRole('listitem').nth(i).getByRole('button')
        await expect(step).toHaveAccessibleName(
          new RegExp(`^${zh ? '选择步骤' : 'Select step'} 0${i + 1} · `),
        )
        await step.click()
        await expect(page.getByRole('textbox', { name: zh ? '操作说明' : 'Instructions' })).toHaveValue(note)
      }
      for (const width of [320, 360, 390, 768, 850, 920, 1125, 1270, 1440]) {
        await page.setViewportSize({ width, height: 830 })
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(overflow, 'viewport ' + width).toBe(0)
        if ([390, 1270].includes(width))
          await page.screenshot({ path: info.outputPath('editor-' + width + '.png') })
      }
      await button(page, zh ? '更新截图' : 'Refresh screenshots').click()
      await button(page, zh ? '较多' : 'More').click()
      await button(page, zh ? '重新检测原录屏' : 'Rescan original recording').click()
      await expect(page.locator('.comparison-frame img')).toHaveCount(2, decoding)
      expect(calls).toEqual([])
    },
  )
}

test('users can opt out of sample captions, and leaving a sample restores the start page', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit' && process.platform === 'win32',
    'The Windows WebKit build has no decoder for this WebM.',
  )
  await page.goto('/?lang=en&demo=recording')
  await page.getByRole('checkbox').uncheck()
  await button(page, 'Extract steps').click()
  await expect(page.locator('.step-row')).toHaveCount(5, decoding)
  await expect(page.getByRole('textbox', { name: 'Instructions' })).toHaveValue('')
  await button(page, 'Framecrumb · Back to start').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, 'Try a 10s recording')).toBeVisible()
})
