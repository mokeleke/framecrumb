import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { camera, zoomViews } from '../src/reel/zoom.ts'
import { gifLayout, type ReelFrame } from '../src/reel/layout.ts'

test('every camera move is symmetric, starts and ends wide, and preserves GIF time', () => {
  for (const delay of [1000, 1010, 1254, 1600, 2200, 4500, 6000, 60000]) {
    for (const [pixels, moves] of [
      [120000, 1],
      [850000, 5],
      [500000, 48],
    ]) {
      const views = zoomViews(delay, pixels, moves)
      assert.deepEqual(
        views.map((v) => v.amount),
        views.map((v) => v.amount).reverse(),
      )
      assert.equal(views[0].amount, 0)
      assert.equal(views.at(-1)!.amount, 0)
      const mid = (views.length - 1) / 2
      assert.equal(views[mid].amount, 1)
      assert.ok(views.slice(1, mid + 1).every((v, i) => v.amount > views[i].amount))
      assert.ok(views.every(({ ms }) => ms >= 20 && ms % 10 === 0))
      assert.equal(
        views.reduce((total, v) => total + v.ms, 0),
        Math.round(delay / 10) * 10,
      )
      assert.ok(views.length >= 9 && views.length <= 19)
    }
  }
  for (const bad of [0, NaN, 100, 999, 60001, 65000])
    assert.throws(() => zoomViews(bad, 500000, 2), RangeError)
})

test('large GIFs stay under the sampled pixel budget, counting static steps too', () => {
  for (const [width, height] of [
    [800, 500],
    [500, 900],
    [2000, 900],
  ]) {
    const frame: ReelFrame = { width, height, src: 'blob:local', time: null, title: 'UI', note: 'Action' }
    for (let count = 1; count <= 48; count++) {
      const frames = Array<ReelFrame>(count).fill(frame)
      for (const moves of new Set([1, Math.ceil(count / 2), count])) {
        const size = gifLayout(frames, 1800, undefined, moves)
        const pixels = size.width * size.height
        const sampled = zoomViews(2200, pixels, moves, count).length * moves + count - moves
        assert.ok(pixels * sampled <= 96_000_000)
      }
    }
  }
})

test('the zoom never reveals pixels outside the still or loses a corner target', () => {
  for (const box of [
    { x: 0, y: 58, w: 960, h: 600 },
    { x: 225, y: 73, w: 190, h: 855 },
  ]) {
    for (const x of [0, 0.05, 0.33, 0.5, 0.93, 1])
      for (const y of [0, 0.01, 0.5, 0.75, 1]) {
        for (const view of zoomViews(2200, 600000, 4)) {
          const c = camera(box, { x, y }, view.amount)
          assert.ok(c.x <= box.x + 0.0001 && c.x + c.w >= box.x + box.w - 0.0001)
          assert.ok(c.y <= box.y + 0.0001 && c.y + c.h >= box.y + box.h - 0.0001)
          assert.ok(c.center.x >= box.x - 0.0001 && c.center.x <= box.x + box.w + 0.0001)
          assert.ok(c.center.y >= box.y - 0.0001 && c.center.y <= box.y + box.h + 0.0001)
          if (!view.amount) assert.deepEqual({ ...c, center: undefined }, { ...box, center: undefined })
        }
      }
  }
})

test('the published checklist includes only its four JPEGs and a reduced manifest', () => {
  const zip = unzipSync(readFileSync('examples/playwright/checklist.zip'))
  assert.deepEqual(
    Object.keys(zip).sort(),
    [1, 2, 3, 4].map((i) => 'screencast/task-' + i + '.jpeg').concat('trace.trace'),
  )
  const rows = strFromU8(zip['trace.trace'])
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  assert.equal(rows.length, 14)
  assert.deepEqual(rows[0], { type: 'context-options', monotonicTime: 0 })
  for (const [i, role] of ['tab', 'checkbox', 'tab', null].entries()) {
    const j = i * 4 + 1,
      frame = rows[j],
      file = 'screencast/task-' + (i + 1) + '.jpeg'
    assert.deepEqual(frame, {
      type: 'screencast-frame',
      pageId: 'checklist',
      file,
      width: 800,
      height: 500,
      timestamp: frame.timestamp,
    })
    assert.ok(Number.isInteger(frame.timestamp) && frame.timestamp >= 0 && frame.timestamp < 60000)
    assert.deepEqual([...zip[file].slice(0, 3)], [255, 216, 255])
    if (!role) continue
    const callId = 'click-' + (i + 1),
      { startTime } = rows[j + 1],
      { endTime } = rows[j + 3]
    const { x, y } = rows[j + 2].point
    assert.ok(Number.isFinite(x) && x >= 0 && x < 800 && Number.isFinite(y) && y >= 0 && y < 500)
    assert.ok(
      Number.isInteger(startTime) &&
        Number.isInteger(endTime) &&
        frame.timestamp <= startTime &&
        startTime <= endTime &&
        endTime < 60000,
    )
    assert.deepEqual(rows.slice(j + 1, j + 4), [
      {
        type: 'before',
        callId,
        startTime,
        class: 'Frame',
        method: 'click',
        params: { selector: 'internal:role=' + role },
      },
      { type: 'input', callId, point: { x, y } },
      { type: 'after', callId, endTime },
    ])
  }
})
