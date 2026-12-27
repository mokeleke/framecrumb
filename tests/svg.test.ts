import assert from 'node:assert/strict'
import test from 'node:test'
import { gifLayout, type ReelOptions } from '../src/reel/layout.ts'
import { svgEncoder } from '../src/reel/svg.ts'
import { changeViews } from '../src/reel/travel.ts'
import { zoomViews } from '../src/reel/zoom.ts'

const opt: ReelOptions = {
  title: '<title>should not be markup</title>',
  credit: false,
  locale: 'en',
  delayMs: 1600,
}
const frame = { width: 1024, height: 640, src: 'blob:ignored', note: '', title: '', time: null }
const layout = gifLayout([frame], 800)
const box = layout.screen
const canvas = (src = 'data:image/png;base64,AA==') => ({ toDataURL: () => src }) as HTMLCanvasElement

test('one raster per step, reusable stills and synchronized, strictly ordered SVG timelines', async () => {
  const count = 48
  const svg = svgEncoder(layout, count, opt)
  const views = zoomViews(1600, 800 * 610, count)
  for (let i = 0; i < count; i++) {
    svg.add(canvas(), box, { x: i % 2, y: (i % 3) / 2 }, views)
  }
  const blob = svg.finish()
  const s = await blob.text()
  assert.equal(blob.type, 'image/svg+xml')
  assert.equal(s.match(/data:image\/png;/g)?.length, count)
  assert.equal(s.match(/ id="step-\d+"/g)?.length, count)
  assert.equal(s.match(/ dur="76800ms"/g)?.length, count * 3)
  assert.doesNotMatch(s, /ignored|markup|script|foreignObject|<title|NaN|Infinity/)
  for (const [, values, times] of s.matchAll(/ values="([^"]+)" keyTimes="([^"]+)"/g)) {
    const t = times.split(';').map(Number)
    assert.equal(values.split(';').length, t.length)
    assert.equal(t[0], 0)
    assert.equal(t.at(-1), 1)
    assert.ok(t.every((v, i) => !i || v > t[i - 1]))
  }
})

test('shared change crops stay registered across cuts, including a middle hold', async () => {
  const svg = svgEncoder(layout, 3, opt)
  const crop = { x: 0.5, y: 0.25, w: 0.4, h: 0.4 }
  for (const [a, b] of [
    [undefined, crop],
    [crop, crop],
    [crop, undefined],
  ]) {
    svg.add(canvas(), box, undefined, changeViews(a, b, 1600, 9))
  }
  const s = await svg.finish().text()
  for (const kind of ['translate', 'scale']) {
    const matrices = Array.from(s.matchAll(new RegExp('type="' + kind + '" values="([^"]+)"', 'g')), (m) =>
      m[1].split(';'),
    )
    assert.equal(matrices.length, 3)
    assert.equal(matrices[0].at(-1), matrices[2][0])
    assert.ok(matrices[1].every((v) => v === matrices[2][0]))
    assert.equal(matrices[0][0], matrices[2].at(-1))
    assert.notEqual(matrices[0][0], matrices[2][0])
  }
})

test('the SVG writer rejects external and non-raster URLs, broken canvases and invalid geometry', () => {
  const svg = svgEncoder(layout, 1, opt)
  for (const bad of [
    'data:,',
    'https://example.org/slide',
    'data:image/svg+xml;base64,AA==',
    'data:image/png;base64,AA==" onload="bad',
  ]) {
    assert.throws(() => svg.add(canvas(bad), box), /width/)
  }
  assert.throws(() => svgEncoder(layout, 1, { ...opt, delayMs: NaN }), /duration/)
  assert.throws(() => svg.add(canvas(), box, { x: NaN, y: 0 }, zoomViews(1600, 400000, 1)), /geometry/)
})
