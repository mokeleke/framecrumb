import { expect, test } from '@playwright/test'
import { build } from 'esbuild'

declare global {
  interface Window {
    pinTest: typeof import('../src/images') & typeof import('../src/pin')
  }
}

let script: string
test.beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: { contents: "export * from './src/images'; export * from './src/pin'", resolveDir: process.cwd() },
    bundle: true,
    format: 'iife',
    globalName: 'pinTest',
    write: false,
  })
  script = outputFiles[0].text
})
test.beforeEach(async ({ page }) => {
  await page.addScriptTag({ content: script })
})

test('numbered screenshots preserve checkbox edges and horizontal button labels', async ({ page }) => {
  const changed = await page.evaluate(() => {
    const { drawPin, canvasOf } = window.pinTest
    const results = []
    for (const dark of [true, false]) {
      for (const label of ['Continue', 'Approve', 'Save changes', 'Checkbox']) {
        const small = label === 'Save changes'
        const ctx = small ? canvasOf(496, 180) : canvasOf(800, 514)
        const { width, height } = ctx.canvas
        const x = width / 2,
          y = height / 2
        ctx.fillStyle = dark ? '#182c40' : 'white'
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = dark ? 'white' : '#182c40'
        const check = label === 'Checkbox'
        if (check) {
          ctx.strokeStyle = ctx.fillStyle
          ctx.strokeRect(x - 10, y - 10, 20, 20)
          ctx.fillText('Agree to terms', x + 25, y + 5)
        } else {
          ctx.fillRect(x - 65, y - 20, 130, 40)
          ctx.fillStyle = dark ? '#182c40' : 'white'
          ctx.font = small ? 'bold 17px Arial' : '13px Arial'
          ctx.textAlign = 'center'
          ctx.fillText(label, x, y + (small ? 6 : 4))
        }
        const read = () =>
          (check ? ctx.getImageData(x - 11, y - 11, 22, 22) : ctx.getImageData(x - 58, y - 7, 116, 15)).data
        const before = read()
        drawPin(ctx, { x: 0.5, y: 0.5 }, 12)
        if (!read().every((byte, i) => byte === before[i])) results.push({ label, dark })
      }
    }
    return results
  })
  expect(changed).toEqual([])
})

test('keep two-digit badges in frame and preserve the true target at every edge', async ({ page }) => {
  const failures = await page.evaluate(() => {
    const { drawPin, canvasOf, pinLayout } = window.pinTest
    const errors = []
    for (const [w, h] of [
      [1, 1],
      [16, 24],
      [64, 64],
      [390, 844],
      [800, 514],
      [1600, 96],
    ]) {
      const ctx = canvasOf(w, h)
      for (const x of [0, 0.5, 1])
        for (const y of [0, 0.5, 1]) {
          ctx.fillStyle = '#172230'
          ctx.fillRect(0, 0, w, h)
          const layout = pinLayout(ctx, { x, y })
          const { radius: r, badge: b, ring } = layout
          const where = { w, h, x, y }
          if (
            layout.x !== w * x ||
            layout.y !== h * y ||
            Math.min(b.x, b.y, w - b.x, h - b.y) < 1.1 * r ||
            Math.hypot(b.x - layout.x, b.y - layout.y) < ring + r
          )
            errors.push(where)
          drawPin(ctx, { x, y }, 48)
          if (Math.min(w, h) < 64) continue
          const sample = ctx.getImageData(b.x - r * 0.65, b.y - r * 0.5, r * 1.3, r).data
          let white = 0,
            red = 0
          for (let i = 0; i < sample.length; i += 4) {
            if (sample[i + 1] > 200) white++
            if (sample[i] > 175 && sample[i + 1] < 100) red++
          }
          if (!white || !red) errors.push(where)
        }
    }
    return errors
  })
  expect(failures).toEqual([])
})

test('a blank margin wins over a crowded one', async ({ page }) => {
  const directions = await page.evaluate(() => {
    const { canvasOf, pinLayout } = window.pinTest
    return [-1, 1].map((side) => {
      const ctx = canvasOf(400, 300)
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 400, 300)
      ctx.fillStyle = 'black'
      for (let x = 0; x < 400; x += 4) {
        if ((x - 200) * side > 15) ctx.fillRect(x, 0, 2, 300)
      }
      return Math.sign(pinLayout(ctx, { x: 0.5, y: 0.5 }).badge.x - 200)
    })
  })
  expect(directions).toEqual([1, -1])
})

test('covered content cannot change the placement or leak through the open ring', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { bake, canvasOf, imageOf } = window.pinTest
    async function render(secret: string) {
      const ctx = canvasOf(400, 200)
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 400, 200)
      ctx.fillStyle = secret
      for (let i = 145; i < 255; i += 4) ctx.fillRect(i, 61, 2, 78)
      const step = {
        id: 'overlapping',
        title: '',
        note: '',
        time: null,
        width: 400,
        height: 200,
        src: ctx.canvas.toDataURL(),
        pin: { x: 0.5, y: 0.5 },
        marks: [{ kind: 'mask' as const, x: 0.35, y: 0.3, w: 0.3, h: 0.4 }],
      }
      const png = await bake(step, 48, 'numbered', true)
      ctx.drawImage(await imageOf(png), 0, 0)
      return {
        png,
        webp: await bake(step, 48, 'numbered'),
        pixel: [...ctx.getImageData(200, 100, 1, 1).data],
      }
    }
    const a = await render('white')
    const b = await render('red')
    return { png: a.png === b.png, webp: a.webp === b.webp, target: b.pixel }
  })
  expect(results).toEqual({ png: true, webp: true, target: [23, 26, 33, 255] })
})
