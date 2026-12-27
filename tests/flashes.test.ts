import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { SCAN_HEIGHT, SCAN_WIDTH, type Sample } from '../src/media/detection.ts'
import { FlashSearch, flashPlan } from '../src/media/flashes.ts'
import { returningRegions } from '../src/moment/timeline.ts'

function screen(...boxes: number[][]) {
  const pixels = new Uint16Array(SCAN_WIDTH * SCAN_HEIGHT)
  for (const [x, y, w, h, color = 0xffff] of boxes) {
    for (let row = y; row < y + h; row++) {
      pixels.fill(color, row * SCAN_WIDTH + x, row * SCAN_WIDTH + x + w)
    }
  }
  return pixels
}
const blank = screen()
const badge = [14, 13, 6, 3]
const shown = screen(badge)
const series = (n: number, paint: (i: number) => Uint16Array): Sample[] =>
  Array.from({ length: n }, (_, i) => ({ time: i / 25, pixels: paint(i) }))
function detect(samples: Sample[], cut?: number) {
  const search = new FlashSearch()
  if (cut) search.add(samples.slice(0, cut), false)
  search.add(samples.slice(cut ?? 0), true)
  return search.results()
}

test('scan spacing stays dense across batches and does not allocate an entire movie', () => {
  for (const duration of [0.0003, 0.01, 0.08, 3.6, 29.96, 30, 60, 65, 91.65, 1800]) {
    const { sampled, interval, batches } = flashPlan(duration)
    assert.ok(interval > 0 && interval <= 0.04 + 1e-9)
    let count = 0
    for (const times of batches()) {
      assert.ok(times.length > 0 && times.length <= 750)
      for (const t of times) {
        assert.ok(t >= 0 && t < duration)
        assert.ok(Math.abs(t - interval * count++) < 1e-9)
      }
    }
    assert.equal(count, sampled)
  }
  for (const d of [0, -2, Infinity, NaN, Number.MAX_VALUE]) assert.throws(() => flashPlan(d))
  const { batches } = flashPlan(3600 * 24)
  assert.equal(batches().next().value?.length, 750)
})

test('detect a single sampled flash even as an unrelated message arrives', () => {
  const post = [80, 29, 50, 10]
  const posted = screen(post)
  const both = screen(badge, post)
  const samples = series(76, (i) => (i < 40 ? blank : i === 40 ? both : posted))
  const expected = [{ before: 39 / 25, at: 40 / 25, after: 41 / 25, spot: { x: 17 / 192, y: 14.5 / 108 } }]
  assert.deepEqual(detect(samples), expected)
  for (let cut = 36; cut < 48; cut++) assert.deepEqual(detect(samples, cut), expected)
})

test('a badge can appear one frame after the first page paint', () => {
  const opening = screen([0, 0, SCAN_WIDTH, SCAN_HEIGHT, 0x8410])
  const loading = series(62, (i) => (i < 20 ? opening : i >= 21 && i < 26 ? shown : blank))
  const expected = [{ before: 20 / 25, at: 23 / 25, after: 26 / 25, spot: { x: 17 / 192, y: 14.5 / 108 } }]
  assert.deepEqual(detect(loading), expected)
  for (const cut of [19, 20, 21, 23, 26, 27]) assert.deepEqual(detect(loading, cut), expected)
  // Do not accept a moving page edge as a flash on one isolated sample.
  assert.deepEqual(detect(series(62, (i) => (i < 20 ? opening : i === 21 ? shown : blank))), [])
})

test('a returning badge outranks unrelated draft text painted during two larger updates', () => {
  const channel = [110, 20, 38, 10]
  const draft = screen(channel, [70, 90, 20, 2])
  const post = [110, 62, 24, 13]
  const sent = screen(channel, post)
  const notified = screen(channel, post, badge)
  const samples = series(75, (i) => (i < 12 ? blank : i < 30 ? draft : i < 35 ? notified : sent))
  assert.deepEqual(detect(samples), [
    { before: 29 / 25, at: 32 / 25, after: 35 / 25, spot: { x: 17 / 192, y: 14.5 / 108 } },
  ])
})

test('a fading label and a hard reset survive splitting at either edge', () => {
  const ramps = [0x39e7, 0x8410, 0xc618, 0xffff, 0xffff, 0xc618, 0x8410, 0x39e7]
  const samples = series(144, (i) =>
    i >= 48 && i < 56 ? screen([...badge, ramps[i - 48]]) : i >= 94 && i < 99 ? shown : blank,
  )
  const expected = detect(samples)
  assert.equal(expected.length, 2)
  const fade = expected.find((m) => m.at < 3)!
  assert.ok(fade.before < 48 / 25 && fade.at >= 49 / 25 && fade.at <= 54 / 25 && fade.after >= 56 / 25)
  for (const cut of [47, 48, 51, 55, 56, 57, 90, 97, 99, 100])
    assert.deepEqual(detect(samples, cut), expected)
})

test('brief small text is visible but carets, pointers, noise and lasting edits are ignored', () => {
  const event = (other: Uint16Array) => detect(series(45, (i) => (i >= 10 && i < 16 ? other : blank)))
  assert.equal(event(screen([15, 21, 5, 2])).length, 1)
  assert.deepEqual(event(screen([15, 21, 1, 9])), [])
  assert.deepEqual(event(screen([15, 21, 2, 3])), [])
  assert.deepEqual(event(screen([4, 4, 110, 35, 0x0841])), [])
  assert.deepEqual(detect(series(42, (i) => screen([3 + i * 3, 33, 4, 4]))), [])
  assert.deepEqual(detect(series(70, (i) => (i >= 10 ? shown : blank))), [])
  assert.deepEqual(detect(series(70, (i) => (i >= 10 && i < 44 ? shown : blank))), [])
  assert.deepEqual(detect(series(2, () => shown)), [])
})

test('rank the most visible reversals first, keep at most six and reject cancellation', () => {
  const set = series(160, (i) => {
    const index = Math.floor(i / 20)
    return i % 20 >= 9 && i % 20 < 13 ? screen([18, 30, 5 + index * 2, 4]) : blank
  })
  const result = detect(set, 82)
  assert.deepEqual(
    result.map((r) => r.at),
    [150, 130, 110, 90, 70, 50].map((i) => i / 25),
  )
  assert.ok(result.every((r) => r.before < r.at && r.at < r.after))
  const cancelled = new AbortController()
  cancelled.abort()
  assert.throws(() => new FlashSearch().add(set, true, cancelled.signal), { name: 'AbortError' })
})

test('a shared close-up excludes lasting edits and small incidental overlaps', () => {
  const mark = { x: 0.125, y: 0.125, w: 0.25, h: 0.125 }
  const post = { ...mark, x: 0.6, y: 0.75 }
  assert.deepEqual(returningRegions([mark, post], [mark, post], [post]), [mark])
  assert.deepEqual(returningRegions([mark], [{ ...mark, x: 0.33 }], []), [])
  assert.deepEqual(returningRegions([mark], [mark], [{ ...mark, w: 0.01 }]), [])
})
