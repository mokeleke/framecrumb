import { test, expect, type Page } from '@playwright/test'
import { createGuide } from 'framecrumb/playwright'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

test.use({ trace: 'off', viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 })

const html = `<!doctype html><meta charset="utf-8"><title>Private test context</title>
<style>*{box-sizing:border-box}body{margin:0}div,button{position:absolute;padding:0;border:none}
#account{left:40px;top:30px;width:140px;height:52px;background:#fc00cc}
#note{left:245px;top:35px;width:66px;height:32px;background:#ffb301}
button{background:#164c40;color:white;top:130px;left:246px;width:108px;height:42px}
#far{left:0;top:900px;width:120px;height:60px}
</style>
<div id="account">Sample account</div><div id="note">One</div>
<button onclick="this.textContent='Saved'">Save</button>
<div id="far">Below the fold</div>`

async function pixels(page: Page, src: string) {
  return page.evaluate(async (src) => {
    const im = new Image()
    im.src = src
    await im.decode()
    const c = document.createElement('canvas')
    c.width = im.naturalWidth
    c.height = im.naturalHeight
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(im, 0, 0)
    const pixel = (x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3))
    let exposed = 0
    const data = g.getImageData(0, 0, c.width, c.height).data
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 220 && data[i + 1] < 30 && data[i + 2] > 160) exposed++
    return { width: c.width, height: c.height, exposed, shared: pixel(165, 65), local: pixel(298, 62) }
  }, src)
}

test('capture saves only chosen screens with real CSS-pixel hotspots and burned masks at 2x scale', async ({
  page,
}, info) => {
  await page.context().setOffline(true)
  await page.setContent(html)
  const target = page.getByRole('button')
  const guide = createGuide(page, { title: 'Save a draft', mask: [page.locator('#account')] })
  await guide.capture('Click Save', { target, note: 'Choose Save once.' })
  await expect(target).toHaveText('Save')
  await target.click()
  await expect(target).toHaveText('Saved')
  await guide.capture('确认保存', { mask: [page.locator('#note')] })
  const path = info.outputPath('draft.crumb')
  await guide.save(path)
  await expect(guide.save(path)).rejects.toMatchObject({ code: 'EEXIST' })
  await expect(guide.save(info.outputPath('extra.png'))).rejects.toThrow(/.crumb/)
  const bytes = await readFile(path)
  expect(bytes).toEqual(guide.toBuffer())
  expect(bytes.toString()).not.toMatch(/Private test context|Sample account|#account|localhost|file:\/\//)
  const doc = JSON.parse(bytes.toString())
  expect(Object.keys(doc).sort()).toEqual(['format', 'frames', 'title', 'version'])
  expect(doc.frames).toHaveLength(2)
  expect(doc.frames[0]).toMatchObject({
    title: 'Click Save',
    note: 'Choose Save once.',
    time: null,
    pin: { x: 300 / 640, y: 151 / 400 },
    burned: [{ x: 40 / 640, y: 30 / 400, w: 140 / 640, h: 52 / 400 }],
  })
  expect(doc.frames[1].pin).toBeUndefined()
  expect(doc.frames[1].burned).toHaveLength(2)
  for (const [i, f] of doc.frames.entries()) {
    const raster = await pixels(page, f.src)
    expect(raster).toMatchObject({ width: 640, height: 400, exposed: 0, shared: [23, 26, 33] })
    expect(raster.local).toEqual(i === 0 ? [255, 179, 1] : [23, 26, 33])
  }
  await page.goto(pathToFileURL(resolve('dist/index.html')).href + '?lang=en')
  await page.getByTestId('files').setInputFiles(path)
  await expect(page.locator('.step-row')).toHaveCount(2)
  await expect(page.locator('.document-title')).toHaveValue('Save a draft')
  await expect(page.locator('.hotspot.static')).toBeVisible()
  const imported = await page.getByRole('group', { name: 'Step image' }).locator('img').getAttribute('src')
  const frame = await pixels(page, imported!)
  expect(frame.exposed).toBe(0)
  expect(frame.shared.every((v) => v < 50)).toBe(true)
})

test('every pixel in a fractional or rotated mask is opaque in the original project', async ({ page }) => {
  await page.context().setOffline(true)
  await page.setContent(html)
  await page.locator('#account').evaluate((el) => {
    el.style.transform = 'translate(0.37px, 0.29px) scale(0.973)'
  })
  await page.locator('#note').evaluate((el) => {
    el.style.transform = 'rotate(19deg)'
  })
  const guide = createGuide(page, { title: 'Fractional positions', mask: [page.locator('#account')] })
  await guide.capture('Two masks', { mask: [page.locator('#note')] })
  const [frame] = JSON.parse(guide.toBuffer().toString()).frames
  expect(frame.burned).toHaveLength(2)
  const counts = await page.evaluate(async ({ src, burned }) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return burned.map(({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => {
      const data = ctx.getImageData(
        Math.round(x * c.width),
        Math.round(y * c.height),
        Math.round(w * c.width),
        Math.round(h * c.height),
      ).data
      return data.reduce((count, value, i) => count + Number(value !== [23, 26, 33, 255][i % 4]), 0)
    })
  }, frame)
  expect(counts).toEqual([0, 0])
  expect((await pixels(page, frame.src)).exposed).toBe(0)
})

test('ambiguous, missing, foreign and off-screen locators never add a step', async ({ page, context }) => {
  await context.setOffline(true)
  await page.setContent(html)
  const other = await context.newPage()
  await other.setContent(html)
  const guide = createGuide(page, { title: 'A guide' })
  const button = page.locator('button')
  const tests = [page.locator('div'), page.locator('#missing'), other.locator('button')]
  for (const el of tests) {
    await expect(guide.capture('Target', { target: el })).rejects.toThrow(/one visible element/)
    await expect(guide.capture('Mask', { mask: [el] })).rejects.toThrow(/one visible element/)
  }
  await expect(guide.capture('Offscreen', { target: page.locator('#far') })).rejects.toThrow(/Scroll/)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect(guide.capture('Blocked', { target: button, mask: [button] })).rejects.toThrow(/covered/)
  await expect(guide.capture('Typo', { masks: [button] } as unknown as { mask: [] })).rejects.toThrow(
    /options/,
  )
  expect(() => guide.toBuffer()).toThrow(/Capture a step/)
  await other.close()
  const first = guide.capture('First', { target: button })
  const collision = expect(guide.capture('Concurrent')).rejects.toThrow(/current capture/)
  expect(() => guide.toBuffer()).toThrow(/current capture/)
  await Promise.all([first, collision])
  expect(JSON.parse(guide.toBuffer().toString()).frames).toHaveLength(1)
})

test('a control that moves during the screenshot is rejected and can be captured again', async ({ page }) => {
  await page.context().setOffline(true)
  await page.setContent(html)
  const target = page.locator('button')
  const guide = createGuide(page, { title: 'Demo' })
  const original = page.screenshot.bind(page)
  page.screenshot = async (options) => {
    const image = await original(options)
    await target.evaluate((el) => (el.style.left = '352px'))
    return image
  }
  await expect(guide.capture('Moving', { target })).rejects.toThrow(/moved/)
  page.screenshot = original
  await guide.capture('Ready', { target })
  const { frames } = JSON.parse(guide.toBuffer().toString())
  expect(frames).toHaveLength(1)
  expect(frames[0].pin).toEqual({ x: 406 / 640, y: 151 / 400 })
})
