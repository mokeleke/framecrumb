import { expect, test } from '@playwright/test'
import { build } from 'esbuild'
import type { Step } from '../src/types.ts'

declare global {
  interface Window {
    refreshTest: typeof import('../src/refresh/index.ts') &
      Pick<typeof import('../src/example.ts'), 'exampleGuide'>
  }
}

let script: string
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: "export * from './src/refresh/index'; export {exampleGuide} from './src/example'",
      resolveDir: process.cwd(),
    },
    format: 'iife',
    bundle: true,
    write: false,
    globalName: 'refreshTest',
  })
  script = result.outputFiles[0].text
})
test.beforeEach(async ({ page }) => {
  await page.route('http://localhost/refresh-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  await page.goto('http://localhost/refresh-test')
  await page.addScriptTag({ content: script })
})

test('matches actual browser screenshots around an inserted page, deleted chart and layout edits', async ({
  page,
}) => {
  await page.setViewportSize({ width: 840, height: 480 })
  await page.addStyleTag({
    content: `
    body {margin:0;background:#f4f5f8;color:#162e44;font:16px Arial}
    aside {float:left;width:150px;padding:24px 22px;background:#18314a;color:white;height:100vh}
    aside p {padding:13px;margin:4px 0;border-radius:7px} p.active {background:#32668a}
    section {margin-left:215px;padding:5px 12px}
    article {background:white;line-height:2.5;padding:22px;border:1px solid #d1d7e4;border-radius:10px}
    h2 {font-size:26px} label {display:block} h3 {line-height:100%}
    button {background:#265dd9;border:none;color:white;border-radius:6px;padding:10px 18px}
    input {height:35px;width:95%;padding:2px 10px;border:1px solid #d9dee5;border-radius:8px}
    strong {position:absolute;top:17px;right:14px;background:#f7e5b7;padding:4px 13px}
  `,
  })
  async function capture(index: number, updated: boolean): Promise<Step> {
    await page.evaluate(
      ({ index, updated }) => {
        const tabs = ['Account', 'Workspace', 'Activity', 'Privacy', 'Billing', 'Members']
        const contents = [
          '<label>Display name<input value="Ada"></label><label>Primary email<input value="name@example.org"></label>',
          '<label>Team name<input value="Red Comet"></label><label>Workspace URL<input value="example.org/red"></label>',
          '<h3>Weekly usage</h3><div style="display:flex;gap:10px;align-items:flex-end;height:164px">' +
            [16, 61, 84, 40, 122, 109, 146]
              .map((h) => '<div style="flex:1;height:' + h + 'px;background:#e64739"></div>')
              .join('') +
            '</div>',
          '<h3>Project visibility</h3>Allow links to projects<br>Allow cookies<br>Enable team access',
          '<div style="background:#36327e;border-radius:12px;color:white;padding:14px"><h3>Pro plan</h3>Next payment 2 January<br>$14.00 / month</div>',
          '<h3>People</h3>Ada<br>Gerry<br>Max',
        ]
        document.body.innerHTML =
          '<aside><h2>FrameLab</h2>' +
          tabs.map((s, i) => '<p class="' + (i === index ? 'active' : '') + '">' + s + '</p>').join('') +
          '</aside><section><h2>' +
          tabs[index] +
          '</h2><article>' +
          contents[index] +
          '<br><button>Save changes</button></article></section>' +
          (updated ? '<strong>Beta</strong>' : '')
      },
      { index, updated },
    )
    const src = 'data:image/png;base64,' + (await page.screenshot()).toString('base64')
    return { src, width: 840, height: 480, marks: [], title: '', note: '', id: String(index), time: null }
  }
  const before: Step[] = [],
    after: Step[] = []
  for (const i of [0, 1, 2, 3, 4]) before.push(await capture(i, false))
  for (const i of [0, 5, 1, 3, 4]) after.push(await capture(i, true))
  const results = await page.evaluate(
    async ({ before, after }) => {
      const { matchFrames } = window.refreshTest
      return { same: await matchFrames(before, before), edited: await matchFrames(before, after) }
    },
    { before, after },
  )
  expect(results.same.map((p) => p.next)).toEqual([0, 1, 2, 3, 4])
  expect(results.same.every((p) => p.confidence === 'high')).toBe(true)
  expect(results.edited.map((p) => p.next)).toEqual([0, 2, null, 3, 4])
  expect(results.edited[2].confidence).toBe('missing')
})

test('respects both live and burned masks, including when all candidate differences are hidden', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { exampleGuide, matchFrames } = window.refreshTest
    const original = exampleGuide('en').steps[0]
    const rect = { x: 0.1, y: 0.2, w: 0.45, h: 0.5 }
    const image = new Image()
    image.src = original.src
    await image.decode()
    const canvas = document.createElement('canvas')
    const width = (canvas.width = original.width),
      height = (canvas.height = original.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const patch = (fill: string) => {
      ctx.fillStyle = fill
      ctx.fillRect(rect.x * width, rect.y * height, rect.w * width, rect.h * height)
      return { ...original, src: canvas.toDataURL() }
    }
    const burned = { ...patch('#171a21'), burned: [rect] }
    const live: Step = { ...patch('#ff0000'), marks: [{ kind: 'mask', ...rect }] }
    const incoming = [patch('#31cd40'), patch('#2e21d0')]
    const hidden: Step = { ...original, burned: [{ x: 0, y: 0, w: 1, h: 1 }] }
    return {
      burned: await matchFrames([burned], incoming),
      live: await matchFrames([live], incoming),
      unmasked: await matchFrames([original], incoming),
      hidden: await matchFrames([hidden], incoming),
    }
  })
  expect(result.live).toEqual(result.burned)
  expect(result.live[0]).toMatchObject({ next: 0, confidence: 'review' })
  expect(result.live[0].score).toBeGreaterThan(0.999)
  expect(result.unmasked[0].score).toBeLessThan(0.8)
  expect(result.hidden[0]).toMatchObject({ next: null, confidence: 'missing' })
})

test('resized JPEG and small translations stay in order, repeated states never get high confidence', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { exampleGuide, matchFrames } = window.refreshTest
    const old = exampleGuide('en').steps
    const transform = async (step: Step, resize: boolean) => {
      const img = new Image()
      img.src = step.src
      await img.decode()
      const canvas = document.createElement('canvas')
      const width = (canvas.width = step.width * (resize ? 0.65 : 1))
      const height = (canvas.height = step.height * (resize ? 0.65 : 1))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, resize ? 0 : 42, resize ? 0 : 42, width, height)
      return {
        src: resize ? canvas.toDataURL('image/jpeg', 0.67) : canvas.toDataURL(),
        time: null,
        width,
        height,
      }
    }
    const variants = async (resize: boolean) =>
      matchFrames(old, await Promise.all(old.map((s) => transform(s, resize))))
    const progress: number[] = []
    const repeated = Array.from({ length: 48 }, (_, i) => old[i % 4])
    return {
      jpeg: await variants(true),
      shifted: await variants(false),
      deleted: await matchFrames(old, [old[0], old[1], old[1], old[3]]),
      repeats: await matchFrames(repeated, repeated, { onProgress: (p) => progress.push(p) }),
      progress,
    }
  })
  expect(result.jpeg.map((m) => m.next)).toEqual([0, 1, 2, 3])
  expect(result.shifted.map((m) => m.next)).toEqual([0, 1, 2, 3])
  expect(result.shifted.every((m) => m.confidence === 'review')).toBe(true)
  expect(result.deleted.map((m) => m.next)).toEqual([0, 1, null, 3])
  expect(result.repeats).toHaveLength(48)
  expect(result.repeats.every((m, i) => m.previous === i && m.next === i && m.confidence === 'review')).toBe(
    true,
  )
  expect(result.progress[0]).toBe(0)
  expect(result.progress.at(-1)).toBe(1)
  expect(result.progress.every((p, i, values) => !i || p > values[i - 1])).toBe(true)
})

test('abort works during decoding and scoring, external URLs never initiate a request', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https:')) requests.push(request.url())
  })
  const result = await page.evaluate(async () => {
    const { matchFrames, exampleGuide } = window.refreshTest
    const old = exampleGuide('en').steps
    const abortAt = async (point: number) => {
      const controller = new AbortController()
      try {
        await matchFrames(old, old, {
          signal: controller.signal,
          onProgress: (f) => {
            if (f >= point) controller.abort()
          },
        })
      } catch (error) {
        return (error as Error).name
      }
    }
    const external = { ...old[0], src: 'https://example.org/external.png' }
    const failure = await matchFrames([external], old).then(
      () => '',
      (error) => error.message,
    )
    return [await abortAt(0.1), await abortAt(0.8), failure]
  })
  expect(result).toEqual(['AbortError', 'AbortError', 'Expected a local still image.'])
  expect(requests).toEqual([])
})
