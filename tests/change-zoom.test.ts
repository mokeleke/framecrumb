import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { coverSequence } from '../src/model.ts'
import { sharedCrops, visibleChanges } from '../src/reel/changes.ts'
import { frameChange, outlines } from '../src/reel/gutters.ts'
import { timecode } from '../src/reel/layout.ts'
import { changeMoves, changeViews } from '../src/reel/travel.ts'
import type { Rect, Step } from '../src/types.ts'

const width = 320,
  height = 200
const paper = () => new Uint8ClampedArray(width * height * 4).fill(255)
function ink(
  data: Uint8ClampedArray,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number[] = [22, 22, 22],
) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set(color, 4 * (j * width + i))
}
const changes = (a: Uint8ClampedArray, b: Uint8ClampedArray) => visibleChanges(a, b, width, height, [])
const left = { x: 0.04, y: 0.22, w: 0.04, h: 0.06 }
const right = { x: 0.75, y: 0.85, w: 0.17, h: 0.08 }

test('a moved cursor and a blinking caret leave the camera wide, a simultaneous colored edit survives', () => {
  const a = paper(),
    b = paper()
  ink(a, 80, 130, 6, 9)
  ink(b, 210, 160, 6, 9)
  ink(b, 180, 65, 1, 8)
  assert.deepEqual(changes(a, b), [])
  ink(b, 25, 92, 11, 9, [36, 119, 215])
  const found = changes(a, b)
  assert.equal(found.length, 1)
  assert.ok(found[0].x < 0.09 && found[0].y < 0.49)
  const c = paper(),
    d = paper()
  ink(c, 132, 55, 8, 8)
  ink(d, 137, 59, 8, 8)
  assert.deepEqual(changes(c, d), [])
})

test('hold one crop through a return, pull back for remote edits and never zoom out-of-frame', () => {
  const edges = sharedCrops([
    [left],
    [{ ...left, x: 0.045 }],
    [right],
    [left, right],
    [],
    [{ x: 0, y: 0, w: 1, h: 1 }],
  ])
  assert.ok(edges[0] && edges[2])
  assert.equal(edges[0], edges[1])
  assert.notEqual(edges[1], edges[2])
  assert.deepEqual(edges.slice(3), [undefined, undefined, undefined])
  assert.equal(changeMoves(edges), 2)
  for (const delay of [1000, 1090, 1600, 2214, 59999, 60000]) {
    for (const samples of [4, 6, 9]) {
      let count = 0
      for (let i = 0; i <= edges.length; i++) {
        const shots = changeViews(edges[i - 1], edges[i], delay, samples)
        count += shots.length
        assert.equal(shots[0].crop, edges[i - 1])
        assert.equal(shots.at(-1)?.crop, edges[i])
        assert.equal(
          shots.reduce((sum, s) => sum + s.ms, 0),
          Math.round(delay / 10) * 10,
        )
        if (i === 1) assert.equal(shots.length, 1)
        if (i === 2) assert.ok(shots.some((s) => !s.crop))
        for (const { crop, ms } of shots) {
          assert.ok(ms >= 20 && ms % 10 === 0)
          if (!crop) continue
          assert.ok(crop.x >= 0 && crop.y >= 0 && crop.w === crop.h)
          assert.ok(crop.x + crop.w <= 1 + 1e-10 && crop.y + crop.h <= 1 + 1e-10)
        }
      }
      assert.equal(count, edges.length + 1 + 2 * samples * changeMoves(edges))
    }
  }
})

test('crop edges move into nearby whitespace and preserve the highlighted area at all four corners', () => {
  const a = paper(),
    b = paper()
  ink(a, 170, 55, 5, 94)
  ink(b, 80, 51, 20, 8, [222, 53, 41])
  const grid = outlines(a, b, width, height)
  const focus = { x: 0.25, y: 0.255, w: 0.06, h: 0.04 }
  const start = { x: 0.14, y: 0.1, w: 0.4, h: 0.4 }
  const best = frameChange(start, [focus], [grid])
  assert.ok(best.x + best.w < 170 / width || best.x + best.w > 175 / width)
  function contains(view: Rect, r: Rect) {
    assert.ok(view.x >= 0 && view.y >= 0 && view.x + view.w <= 1 && view.y + view.h <= 1)
    assert.ok(view.x <= r.x && view.y <= r.y)
    assert.ok(view.x + view.w >= r.x + r.w && view.y + view.h >= r.y + r.h)
  }
  contains(best, focus)
  for (const x of [0, 0.095, 0.41, 0.91, 0.96875])
    for (const y of [0, 0.05, 0.67, 0.96875]) {
      const r = { x, y, w: 1 / 32, h: 1 / 32 }
      const [view] = sharedCrops([[r]])
      assert.ok(view)
      contains(frameChange(view, [r], [grid]), r)
    }
})

test('every comparison frame gets the union of live and permanent masks without changing the editor', () => {
  const base: Step = {
    src: 'local',
    id: 'a',
    title: '',
    note: '',
    time: null,
    width,
    height,
    marks: [{ kind: 'box', ...left }],
    burned: [right],
  }
  const other: Step = {
    ...base,
    id: 'b',
    burned: undefined,
    marks: [
      { kind: 'mask', ...left },
      { kind: 'mask', ...right },
    ],
  }
  const covered = coverSequence([base, other])
  for (const s of covered) {
    assert.deepEqual(
      s.marks.filter((m) => m.kind === 'mask'),
      [
        { ...right, kind: 'mask' },
        { ...left, kind: 'mask' },
      ],
    )
    assert.equal(s.burned, undefined)
  }
  assert.equal(covered[0].marks.at(-1)?.kind, 'box')
  assert.equal(base.marks.length, 1)
  assert.deepEqual(base.burned, [right])
  assert.throws(() => coverSequence([{ ...base, burned: [{ ...left, w: NaN }] }]), /mask/)
})

test('close changes keep millisecond timestamps even across minute and hour boundaries', () => {
  assert.equal(timecode(3.10854545, true), '00:03.109')
  assert.equal(timecode(3.139, true), '00:03.139')
  assert.equal(timecode(59.9997, true), '01:00.000')
  assert.equal(timecode(3600.05, true), '1:00:00.050')
  assert.equal(timecode(3.139), '00:03.1')
  assert.equal(timecode(null, true), '')
})
