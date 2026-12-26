import assert from 'node:assert/strict'
import test from 'node:test'
import { changedRegions, comparable, compareChanges } from '../src/refresh/diff.ts'
import type { Rect, Step } from '../src/types.ts'

const w = 512,
  h = 288
function image() {
  return new Uint8ClampedArray(4 * w * h).fill(255)
}
function paint(
  data: Uint8ClampedArray,
  left: number,
  top: number,
  width: number,
  height: number,
  rgb: number[],
) {
  for (let y = top; y < top + height; ++y) {
    for (let x = left; x < left + width; ++x) data.set(rgb, 4 * (w * y + x))
  }
}

test('detects a tiny toggle, preserves hue-only edits and ignores sparse outliers', () => {
  const a = image(),
    b = image()
  for (let y = 9; y < h; y += 23) {
    for (let x = 9; x < w; x += 23) paint(b, x, y, 1, 1, [0, 0, 0])
  }
  assert.deepEqual(changedRegions(a, b, w, h, []), [])
  paint(b, 272, 80, 6, 6, [0, 0, 0])
  paint(a, 12, 144, 52, 16, [220, 0, 0])
  paint(b, 12, 144, 52, 16, [0, 64, 0])
  const regions = changedRegions(a, b, w, h, [])
  assert.equal(regions.length, 2)
  for (const [x, y] of [
    [275, 83],
    [36, 152],
  ]) {
    assert.ok(regions.some((r) => r.x <= x / w && r.x + r.w >= x / w && r.y <= y / h && r.y + r.h >= y / h))
  }
  assert.ok(regions.reduce((a, r) => a + r.w * r.h, 0) < 0.025)
})

test('private pixels have zero effect on geometry, including the smoothing kernels', () => {
  const a = image(),
    b = image()
  const masks: Rect[] = [
    { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
    { x: 0, y: 0, w: 0.45, h: 0.45 },
  ]
  paint(b, 386, 86, 23, 8, [90, 3, 2])
  const expected = changedRegions(a, b, w, h, masks)
  assert.equal(expected.length, 1)
  for (const color of [
    [0, 0, 0],
    [255, 0, 255],
    [97, 115, 189],
  ]) {
    paint(a, 128, 72, 256, 144, color)
    paint(b, 0, 0, 230, 129, color)
    assert.deepEqual(changedRegions(a, b, w, h, masks), expected)
  }
  assert.deepEqual(changedRegions(a, b, w, h, [{ x: 0, y: 0, w: 1, h: 1 }]), [])
})

test('only comparably shaped captures proceed, allowing rounding during resize', async () => {
  const old: Step = {
    id: '1',
    title: '',
    note: '',
    marks: [],
    width: 1920,
    height: 1080,
    src: '',
    time: null,
  }
  assert.ok(comparable(old, { width: 1365, height: 768 }))
  assert.ok(comparable(old, { width: 960, height: 540 }))
  assert.equal((await compareChanges(old, { ...old, width: 1918 })).status, 'size')
  assert.equal((await compareChanges(old, { ...old, width: 1080, height: 1920 })).status, 'size')
  assert.equal((await compareChanges(old, { ...old, width: 0 })).status, 'error')
  assert.equal((await compareChanges({ ...old, burned: [{ x: -1, y: 0, w: 2, h: 1 }] }, old)).status, 'error')
  await assert.rejects(compareChanges(old, old, AbortSignal.abort()), { name: 'AbortError' })
})
