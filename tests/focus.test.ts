import assert from 'node:assert/strict'
import test from 'node:test'
import type { Rect } from '../src/types'
import { focusWindows, MAX_DETAILS, windowInsets } from '../src/review/focus'

const rect = (x: number, y: number, w = 0.03, h = 0.03) => ({ x, y, w, h })
function inside(a: Rect, b: Rect) {
  for (const k of ['x', 'y'] as const) {
    const span = k === 'x' ? 'w' : 'h'
    assert.ok(a[k] >= b[k] - 1e-8 && a[k] + a[span] <= b[k] + b[span] + 1e-8)
  }
}

test('detail windows frame the whole edit without leaving the picture at any edge', () => {
  for (const x of [0, 0.02, 0.3, 0.5, 0.94, 0.999]) {
    for (const y of [0, 0.22, 0.7, 0.99]) {
      for (const span of [0.001, 0.1, 0.32, 0.46]) {
        const region = rect(x, y, Math.min(1 - x, span), Math.min(1 - y, span / 2))
        const [view] = focusWindows([region])
        assert.equal(view.w, view.h)
        assert.ok(view.w >= 0.25 && view.w <= 0.68)
        inside(view, rect(0, 0, 1, 1))
        inside(region, view)
        const css = windowInsets(view)
        assert.match(css, /^(?:-?\d+(?:\.\d+)?% ){3}-?\d+(?:\.\d+)?%$/)
        const [t, r, b, l] = css.split(' ').map(parseFloat)
        assert.ok([t, r, b, l].every((n) => n <= 0))
        assert.ok(Math.abs(100 - t - b - 100 / view.h) < 0.00002)
        assert.ok(Math.abs(100 - l - r - 100 / view.w) < 0.00002)
      }
    }
  }
})
test('close controls share one detail, distant ones keep their own views', () => {
  const a = rect(0.74, 0.29, 0.2, 0.1)
  const b = rect(0.66, 0.44, 0.16, 0.05)
  const c = rect(0.025, 0.035)
  const input = [a, b, c]
  const windows = focusWindows(Object.freeze(input))
  assert.equal(windows.length, 2)
  inside(c, windows[0])
  inside(a, windows[1])
  inside(b, windows[1])
  assert.deepEqual(input, [a, b, c])
  assert.deepEqual(
    focusWindows([rect(0, 0, 0.9, 0.55), rect(0, 0, NaN), rect(-1, 2), rect(0.4, 0.2, -0.1)]),
    [],
  )
})
test('a noisy diff offers at most six details and keeps the highest-weight edits', () => {
  const all = Array.from({ length: 25 }, (_, i) => rect((i % 5) * 0.2, Math.floor(i / 5) * 0.2))
  const windows = focusWindows(all)
  assert.equal(windows.length, MAX_DETAILS)
  assert.equal(windows.length, 6)
  for (const [i, view] of windows.entries()) inside(all[i], view)
})
