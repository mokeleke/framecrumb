import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { SCAN_WIDTH, SCAN_HEIGHT, type Sample } from '../src/media/detection.ts'
import { momentTimes, selectMoments } from '../src/media/moment.ts'
import { detailArea, stamp } from '../src/moment/timeline.ts'

function sequence(values: number[]) {
  return values.map((color, time): Sample => ({
    time,
    pixels: new Uint16Array(SCAN_WIDTH * SCAN_HEIGHT).fill(color),
  }))
}

test('a moment samples a bounded interval, including the requested video time', () => {
  for (const duration of [0.0001, 0.04, 0.3, 1, 100, 3660, 86401]) {
    for (const time of [0, duration / 3, duration / 2, duration]) {
      for (const span of [0.25, 0.5, 2, 6]) {
        const times = momentTimes(duration, { time, span })
        assert.ok(times.length > 0 && times.length <= 51)
        assert.ok(
          times.every(
            (t, i) =>
              t >= 0 && t < duration && (!i || t > times[i - 1]) && Math.abs(t - time) <= span / 2 + 1e-9,
          ),
        )
        if (time < duration - 0.001) assert.ok(times.includes(time))
      }
    }
  }
  const at = momentTimes(3600, { time: 3425.1 })
  assert.equal(at.length, 51)
  assert.equal(at[0], 3424.1)
  assert.equal(at.at(-1), 3426.1)
  for (const time of [-1, 10.01, NaN, Infinity]) assert.throws(() => momentTimes(10, { time }))
  for (const span of [0, 0.1, 6.01, NaN, Infinity]) assert.throws(() => momentTimes(10, { time: 2, span }))
})

test('one changed sample survives between two identical screens, with the nearest boundary on both sides', () => {
  const frames = sequence([0, 0, 0, 0xffff, 0, 0, 0])
  const { selected, changed } = selectMoments(frames, 3)
  assert.equal(changed, true)
  assert.deepEqual(
    selected.map((s) => s.time),
    [2, 3, 4],
  )
  assert.deepEqual(
    selectMoments(frames, 0).selected.map((s) => s.time),
    [0, 3, 4],
  )
  assert.deepEqual(
    selectMoments(frames, 6).selected.map((s) => s.time),
    [2, 3, 6],
  )
})

test('quiet clips return clearly labelled samples, and continuous motion is capped around the author’s frame', () => {
  const quiet = sequence([0, 0, 0, 0, 0, 0, 0])
  for (const t of [0, 2, 6]) {
    const result = selectMoments(quiet, t)
    assert.equal(result.changed, false)
    assert.equal(result.selected.length, 3)
    assert.ok(result.selected.includes(quiet[t]))
    assert.deepEqual(
      result.selected.map((s) => s.time),
      [0, t === 2 ? 2 : 3, 6],
    )
  }
  const busy = sequence(Array.from({ length: 51 }, (_, i) => (i % 2 ? 0xffff : 0)))
  for (const limit of [3, 4, 5, 6])
    for (const time of [0, 17, 50]) {
      const result = selectMoments(busy, time, limit)
      assert.equal(result.selected.length, limit)
      assert.ok(result.selected.includes(busy[time]))
      assert.equal(result.selected[0].time, 0)
      assert.equal(result.selected.at(-1)!.time, 50)
      assert.ok(result.selected.every((s, i) => !i || s.time > result.selected[i - 1].time))
    }
  assert.throws(() => selectMoments(busy, 4, 2))
  assert.throws(() => selectMoments(busy, 4, 7))
})

test('a shared zoom stays inside the image and never stretches a crop to fit', () => {
  const ratio = 16 / 9
  assert.equal(detailArea([], ratio, 3), undefined)
  assert.equal(detailArea([{ x: 0, y: 0, w: 0.95, h: 1 }], ratio, 3), undefined)
  for (const x of [0, 0.4, 0.95])
    for (const y of [0, 0.5, 0.96]) {
      const r = detailArea([{ x, y, w: 0.05, h: 0.04 }], ratio, 3)!
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 && r.y + r.h <= 1)
      assert.ok(r.x <= x && r.y <= y && r.x + r.w >= x + 0.05 && r.y + r.h >= y + 0.04)
      assert.ok(Math.abs((ratio * r.w) / r.h - 3) < 1e-6)
    }
  assert.equal(stamp(59.9999), '01:00.000')
  assert.equal(stamp(7260.121), '121:00.121')
  assert.equal(stamp(0.002), '00:00.002')
})
