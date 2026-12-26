import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { MAX_STEPS } from '../src/types.ts'
import { HEADER, checkFrames, gifLayout, sheetLayout, timecode, type ReelFrame } from '../src/reel/layout.ts'

function frame(width = 1280, height = 720): ReelFrame {
  return { width, height, title: 'Title', note: 'Note', time: 1.5, src: 'blob:prepared' }
}

test('reel limits reject empty, oversized and non-local inputs before decoding', () => {
  assert.throws(() => checkFrames([], 'zh'), RangeError)
  assert.throws(() => checkFrames(Array(MAX_STEPS + 1).fill(frame()), 'en'), RangeError)
  for (const width of [0, -2, 0.5, NaN, Infinity, 100_000]) {
    assert.throws(() => checkFrames([frame(width)], 'en'), RangeError)
  }
  assert.throws(() => checkFrames([frame(12000, 12000)], 'zh'), RangeError)
  for (const src of [
    'https://example.org/private.png',
    '//example.org',
    'data:image/svg+xml;base64,AAAA',
    '',
  ]) {
    assert.throws(() => checkFrames([{ ...frame(), src }], 'en'), TypeError)
  }
  assert.doesNotThrow(() => checkFrames(Array(MAX_STEPS).fill(frame()), 'en'))
})

test('timecodes round before carrying to the next minute and hour', () => {
  assert.equal(timecode(null), '')
  assert.equal(timecode(-1), '')
  assert.equal(timecode(NaN), '')
  assert.equal(timecode(0), '00:00.0')
  assert.equal(timecode(9.841), '00:09.8')
  assert.equal(timecode(59.99), '01:00.0')
  assert.equal(timecode(3599.999), '1:00:00.0')
})

test('GIF and sheet layouts adapt to orientation and respect explicit widths', () => {
  const landscape = [frame()]
  const portrait = [frame(360, 800)]
  for (const layout of [gifLayout, sheetLayout]) {
    const wide = layout(landscape)
    const tall = layout(portrait)
    assert(wide.width > wide.height)
    assert(tall.height > tall.width)
    assert.equal(layout(landscape, 720).width, 720)
    assert(layout(landscape).height > layout([{ ...frame(), note: '' }]).height)
  }
  const mixed = gifLayout([frame(16, 9), frame(9, 16)])
  assert.equal(mixed.screen.w, mixed.screen.h)
})

test('every supported count preserves row order, space for text, and pixel budgets', () => {
  const sizes = [frame(16, 9), frame(9, 20), frame(1, 1), frame(1, 200), frame(300, 1)]
  for (let n = 1; n <= MAX_STEPS; n++) {
    for (const sample of [...sizes, null]) {
      const frames = Array.from({ length: n }, (_, i) => sample ?? sizes[(i * 3 + n) % sizes.length])
      const sheet = sheetLayout(frames, 1e9)
      const gif = gifLayout(frames, 1e9)
      assert(sheet.width > 0 && sheet.height > 0 && Math.max(sheet.width, sheet.height) <= 6400)
      assert(sheet.width * sheet.height <= 14_000_000)
      assert(gif.width > 0 && gif.height > 0 && Math.max(gif.width, gif.height) <= 1800)
      assert(gif.width * gif.height <= 1_550_000)
      assert(gif.width * gif.height * n <= 24_000_000)
      assert.equal(sheet.cells.length, n)
      sheet.cells.forEach((box, i) => {
        assert(box.x >= 0 && box.y > HEADER && box.w > 0 && box.h > 0)
        assert(box.x + box.w <= sheet.w && box.y + box.h + 100 <= sheet.h)
        if (i === 0) return
        const prev = sheet.cells[i - 1]
        if (prev.y === box.y) assert(prev.x + prev.w < box.x)
        else assert(prev.y + prev.h + 100 <= box.y)
      })
    }
  }
})
