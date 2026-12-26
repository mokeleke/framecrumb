import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'

// Opt in to the slower benchmark. This records a purpose-built document UI using
// Playwright's browser recorder, then verifies visual evidence in the exported JPEGs.
const documentFixture = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Field notes — recording fixture</title>
<style>
* {box-sizing: border-box}
body {margin:0; color:#212329; font:18px Arial, sans-serif}
aside {position:fixed; inset:0 auto 0 0; width:288px; background:#f6f6f8; padding:32px}
aside h2 {margin:0 0 44px; font-size:28px}
aside p {padding:14px 0; color:#434446}
main {margin:0 400px 0 333px; padding-top:100px}
header {position:fixed; top:0; left:289px; right:0; background:white; height:96px; border-bottom:1px solid #eee; display:flex; align-items:center; justify-content:space-between; padding:0 48px}
h1 {font-size:26px}
button {font:inherit; border:0; padding:12px 24px; background:#2057fb; color:white; border-radius:7px}
#menu {position:fixed; right:48px; top:105px; width:184px; border:1px solid #dedfe1; background:white; border-radius:6px; padding:4px}
#menu button {background:white; color:#252630; width:100%; text-align:left; padding:12px 16px}
table {width:100%;border-collapse:collapse}
td {padding:22px 10px; border-bottom:1px solid #eee}
td:first-child {width:57%}
td:nth-child(2) {color:#6b6d73}
#modal {width:620px; border:0; padding:32px; border-radius:14px}
#modal::backdrop {background:#181e285e}
#modal h2 {margin:0 0 24px}
#modal input {width:100%; padding:15px; font:inherit; border:1px solid #ddd; border-radius:6px}
#confirm {display:block;margin:24px 0 0 auto}
#toast {position:fixed; bottom:28px; left:760px; background:#08854c; border-radius:9px; color:#fff; padding:20px 30px}
#last {padding:28px 32px;background:#caa330;color:#211931;margin:8px 0 30px}
</style>
<aside><h2>Field notes</h2><p>Overview</p><p>Recent</p><p>Team spaces</p><p>Work in progress</p><p>Archive</p></aside>
<header><h1>Design references</h1><button id="actions" onclick="menu.hidden=false">Actions</button></header>
<main><table id="entries"></table><div id="last">End of list</div></main>
<div id="menu" hidden><button>Duplicate</button><button id="move" onclick="menu.hidden=true;modal.showModal()">Move to…</button><button>Archive</button></div>
<dialog id="modal"><h2>Move to a collection</h2><input placeholder="Search for a collection" id="query"><button id="confirm" onclick="modal.close();toast.hidden=false">Move document</button></dialog>
<button id="toast" hidden onclick="toast.hidden=true;window.scrollTo({top:document.body.scrollHeight,behavior:'smooth'})">Moved • View destination</button>
<script>
const items=['Research','Sketches','Proposal','Presentation','Release notes','Link to article','Feedback','Milestones']
for(let i=0; i<46; ++i) {
 const row=entries.insertRow()
 row.insertCell().textContent=(i+1)+'. '+items[i%8]
 row.insertCell().textContent=['Ari','Bryn','Eve','Sofia'][i%4]
 row.insertCell().textContent='Dec '+(1+i%27)+', 2026'
}
</script></html>`

const longRun = process.env.FRAMECRUMB_BENCHMARK === 'long'
if (process.env.FRAMECRUMB_BENCHMARK === '1' || longRun) {
  test('1080p document walkthrough: adaptive decoding vs. accurate seeks', async ({
    browser,
    page,
  }, testInfo) => {
    test.setTimeout(longRun ? 480_000 : 240_000)
    const size = { width: 1920, height: 1080 }
    const context = await browser.newContext({
      viewport: size,
      recordVideo: { dir: testInfo.outputPath('video'), size },
    })
    const source = await context.newPage()
    const recording = source.video()!
    const expected: string[] = []
    try {
      await source.setContent(documentFixture)
      for (let round = 0; round < (longRun ? 8 : 3); ++round) {
        await source.evaluate(() => window.scrollTo(0, 0))
        await source.waitForTimeout(1400)
        for (const selector of ['#actions', '#move', '#confirm', '#toast']) {
          await source.locator(selector).click()
          // Dwell times are part of the input recording, not UI synchronization.
          await source.waitForTimeout(selector === '#toast' ? 2300 : 1400)
        }
        expected.push('list', 'menu', 'dialog', 'toast', 'end')
      }
    } finally {
      await context.close()
    }
    const bundle = buildSync({
      entryPoints: ['src/media/index.ts'],
      format: 'iife',
      globalName: 'detector',
      target: 'es2022',
      bundle: true,
      write: false,
    })
    await page.setContent('<input type="file">')
    await page.setInputFiles('input', await recording.path())
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const results = []
    for (const mode of ['adaptive', 'seek'] as const) {
      const result = await page.evaluate(async (mode) => {
        const file = document.querySelector('input')!.files![0]
        const { detector } = window as unknown as { detector: typeof import('../src/media/index') }
        const proto = HTMLVideoElement.prototype
        const original = proto.requestVideoFrameCallback
        let callbacks = 0
        if (mode === 'seek') {
          Object.defineProperty(proto, 'requestVideoFrameCallback', {
            value: undefined,
            configurable: true,
            writable: true,
          })
        } else if (original) {
          proto.requestVideoFrameCallback = function (callback) {
            ++callbacks
            return original.call(this, callback)
          }
        }
        const start = performance.now()
        const output = await detector.detectVideo(file, { maxSteps: 48 }).finally(() => {
          proto.requestVideoFrameCallback = original
        })
        const elapsedMs = Math.round(performance.now() - start)
        const canvas = document.createElement('canvas')
        canvas.width = 1920
        canvas.height = 1080
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        const tags = []
        for (const frame of output.frames) {
          const image = new Image()
          image.src = frame.src
          await image.decode()
          context.drawImage(image, 0, 0)
          // Identify the actual modal shade, toast, bottom banner, and small
          // menu labels. No timestamps or tracking markers are drawn into the UI.
          const [red, green, blue] = context.getImageData(785, 1010, 1, 1).data
          const [r, g, b] = context.getImageData(355, 995, 1, 1).data
          const [shade] = context.getImageData(12, 12, 1, 1).data
          const patch = context.getImageData(1700, 110, 150, 137).data
          let ink = 0
          for (let i = 0; i < patch.length; i += 4) if (patch[i] < 100) ++ink
          const tag =
            shade < 200
              ? 'dialog'
              : green > 85 && red < 70 && blue < 120
                ? 'toast'
                : r > 150 && g > 100 && b < 100
                  ? 'end'
                  : ink > 80
                    ? 'menu'
                    : 'list'
          tags.push({ tag, seconds: frame.time, hint: frame.hint })
        }
        return { mode, duration: output.duration, sampled: output.sampled, elapsedMs, callbacks, tags }
      }, mode)
      results.push(result)
      console.log(JSON.stringify({ ...result, tags: result.tags.map((tag) => tag.tag) }))
    }
    await testInfo.attach('recording-benchmark', {
      body: JSON.stringify(results, null, 2),
      contentType: 'application/json',
    })
    for (const result of results) {
      expect(result.tags.map((tag) => tag.tag)).toEqual(expected)
      for (const item of result.tags.filter((item) => item.tag === 'menu')) {
        expect(item.hint?.x).toBeGreaterThan(0.85)
        expect(item.hint?.y).toBeLessThan(0.26)
      }
    }
  })
}
