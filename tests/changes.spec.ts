import { test, expect, type Page } from '@playwright/test'
import { build } from 'esbuild'
import type { Locale, Step } from '../src/types.ts'
import type { ChangeStatus } from '../src/refresh/diff.ts'

declare global {
  interface Window {
    changes: {
      compare: typeof import('../src/refresh/diff.ts').compareChanges
      show: (a: Step, b: Step, locale?: Locale) => Promise<ChangeStatus>
      switchPair: (a: Step, b: Step) => ChangeStatus[]
    }
  }
}

let script: string
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
      import { createElement } from 'react'
      import { createRoot } from 'react-dom/client'
      import { flushSync } from 'react-dom'
      import { Changes } from './src/refresh/Changes'
      export { compareChanges as compare } from './src/refresh/diff'
      const root = createRoot(document.querySelector('aside'))
      export function show(before, after, locale = 'en') {
        return new Promise(onStatus => root.render(createElement(Changes, { before, after, locale, onStatus })))
      }
      export function switchPair(before, after) {
        const calls = []
        const render = frame => flushSync(() => root.render(createElement(Changes, {
          before, after: frame, locale: 'en', onStatus: status => calls.push(status)
        })))
        render(after)
        render({ ...after, height: after.height * 2 })
        return calls
      }
    `,
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    bundle: true,
    format: 'iife',
    globalName: 'changes',
    write: false,
  })
  script = result.outputFiles[0].text
})

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 })
  await page.setContent(`<!doctype html>
    <style>
      body{margin:0;background:#f2f5f8;color:#173040;font:16px Arial}
      header{position:fixed;left:0;width:200px;height:100%;background:#193e50;color:white;padding:24px}
      p{line-height:2.3} main{position:absolute;left:300px;width:560px;top:30px;background:white;border-radius:18px;padding:42px}
      input{height:40px;border:1px solid #eee;background:#f4f7f8;border-radius:8px;padding:0 12px;width:88%}
      button{position:fixed;left:720px;top:450px;background:#265de7;color:white;width:160px;height:50px;border:none;border-radius:10px;font-weight:700}
      aside{position:absolute;inset:0;pointer-events:none}
    </style>
    <header><h3>Workspace</h3><p>Project overview<br>Export<br>Members<br>Settings</p></header>
    <main><h1>Share a progress report</h1><p>Project name<br><input value="Dawnlight"></p>
      <p>Access<br><input value="Private"></p><p>Select all members to notify when you are ready.</p>
      <button onclick="this.textContent='Saved';this.style.background='#16844d'">Save settings</button>
    </main><aside></aside>`)
  await page.addScriptTag({ content: script })
})
async function capture(page: Page): Promise<Step> {
  const src = 'data:image/png;base64,' + (await page.screenshot()).toString('base64')
  return { width: 1000, height: 600, src, id: 'capture', time: null, title: '', note: '', marks: [] }
}

test('real webpage edits have local bounds, JPEG and WebP re-encoding are quiet', async ({ page }) => {
  const before = await capture(page)
  await page.getByRole('button').click()
  await page.locator('button').blur()
  const saved = await capture(page)
  await page.locator('input').last().fill('Invite only')
  await page.locator('input').last().blur()
  const edited = await capture(page)
  const report = await page.evaluate(
    async ({ before, saved, edited }) => {
      const { compare, show } = window.changes
      const convert = async (frame: Step, mime: string, quality: number, scale = 1) => {
        const img = new Image()
        img.src = frame.src
        await img.decode()
        const canvas = document.createElement('canvas')
        const width = (canvas.width = frame.width * scale),
          height = (canvas.height = frame.height * scale)
        const ctx = canvas.getContext('2d')!
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, width, height)
        return { ...frame, src: canvas.toDataURL(mime, quality), width, height }
      }
      const quiet = []
      for (const [type, q] of [
        ['image/jpeg', 0.6],
        ['image/jpeg', 0.8],
        ['image/webp', 0.96],
      ] as const)
        quiet.push((await compare(before, await convert(before, type, q))).status)
      quiet.push((await compare(before, await convert(before, 'image/jpeg', 0.78, 0.6))).status)
      return {
        quiet,
        button: await compare(before, saved),
        both: await compare(before, edited),
        scaled: await compare(before, await convert(edited, 'image/png', 1, 0.7)),
        status: await show(before, edited, 'zh'),
      }
    },
    { before, saved, edited },
  )
  expect(report.quiet).toEqual(['unchanged', 'unchanged', 'unchanged', 'unchanged'])
  expect(report.button.regions).toHaveLength(1)
  const button = report.button.regions[0]
  expect(button.x).toBeLessThanOrEqual(0.72)
  expect(button.y).toBeLessThanOrEqual(0.75)
  expect(button.x + button.w).toBeGreaterThanOrEqual(0.88)
  expect(button.w * button.h).toBeLessThan(0.035)
  expect(report.both.regions).toHaveLength(2)
  expect(report.both.regions.some((r) => r.x < 0.38 && r.y > 0.4 && r.x + r.w > 0.38)).toBe(true)
  expect(
    report.scaled.regions.some((r) => r.x < 0.8 && r.x + r.w > 0.8 && r.y < 0.79 && r.y + r.h > 0.79),
  ).toBe(true)
  expect(report.status).toBe('ready')
  await expect(page.getByRole('img', { name: '新画面的可见变化区域' })).toBeVisible()
  expect(await page.evaluate(() => document.elementFromPoint(800, 470)?.tagName)).toBe('BUTTON')
})

test('live and burned areas cannot influence the overlay or show through its fill', async ({ page }) => {
  const data = await page.evaluate(async () => {
    const a = { x: 0.371, y: 0.251, w: 0.128, h: 0.148 }
    const b = { x: 0.483, y: 0.254, w: 0.127, h: 0.172 }
    function shot(colour: string, changed: boolean): Step {
      const c = document.createElement('canvas')
      const w = (c.width = 1000),
        h = (c.height = 600)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, w, h)
      if (changed) {
        ctx.fillStyle = '#163159'
        ctx.fillRect(180, 65, 630, 270)
      }
      ctx.fillStyle = colour
      for (const area of [a, b]) ctx.fillRect(area.x * w, area.y * h, area.w * w, area.h * h)
      return {
        src: c.toDataURL(),
        id: 'test',
        width: w,
        height: h,
        time: null,
        title: '',
        note: '',
        marks: [],
      }
    }
    const before: Step = { ...shot('black', false), marks: [{ kind: 'mask', ...a }], burned: [b] }
    const { compare, show } = window.changes
    const hidden = await compare(before, shot('red', false))
    const red = await compare(before, shot('red', true))
    const blue = await compare(before, shot('blue', true))
    // Put the overlay on plain white to inspect actual SVG compositing,
    // without relying on the editor's separate solid mask layer.
    document.body.style.background = 'white'
    document.querySelector('header')!.remove()
    document.querySelector('main')!.remove()
    await show(before, shot('blue', true))
    return { hidden, red, blue }
  })
  expect(data.hidden.status).toBe('unchanged')
  expect(data.red).toEqual(data.blue)
  expect(data.red.regions).toHaveLength(1)
  await expect(page.getByRole('img', { name: 'Visible changes on the new screen' })).toBeVisible()
  const pixels = await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = 1000
      c.height = 600
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [300, 430, 490, 570].map((x) => [...ctx.getImageData(x, 195, 1, 1).data])
    },
    'data:image/png;base64,' + (await page.screenshot()).toString('base64'),
  )
  expect(pixels[0][2]).toBeLessThan(245)
  for (const masked of pixels.slice(1)) expect(masked).toEqual([255, 255, 255, 255])
})

test('changing candidates cancels stale work and invalid sources never trigger network access', async ({
  page,
}) => {
  const before = await capture(page)
  await page.locator('button').click()
  const after = await capture(page)
  const requests: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) requests.push(req.url())
  })
  const statuses = await page.evaluate(
    async ({ before, after }) => {
      const { show, switchPair } = window.changes
      const calls = switchPair(before, after)
      await new Promise((r) => setTimeout(r, 100))
      const invalid = await show(before, { ...after, src: 'https://example.invalid/no.png' })
      const ready = await show(before, after)
      const same = await show(before, before)
      return { calls, invalid, ready, same }
    },
    { before, after },
  )
  expect(statuses).toEqual({ calls: ['size'], invalid: 'error', ready: 'ready', same: 'unchanged' })
  await expect(page.locator('aside svg')).toHaveCount(0)
  expect(requests).toEqual([])
})
