import assert from 'node:assert/strict'
import test from 'node:test'
import { align } from '../src/refresh/align.ts'
import { matchFrames } from '../src/refresh/index.ts'
import { compare, describe, GRID_H, GRID_W } from '../src/refresh/visual.ts'
import { MAX_STEPS, type Step } from '../src/types.ts'

const matches = (scores: number[][]) =>
  align(scores.map((row) => row.map((score) => ({ score, clear: true }))))

test('one reliable anchor beats two weak pairings, and deletions keep old indices', () => {
  const result = matches([
    [0.62, 1],
    [0.12, 0.65],
    [0.2, 0.38],
  ])
  assert.deepEqual(result, [
    { previous: 0, next: 1, confidence: 'high', score: 1 },
    { previous: 1, next: null, confidence: 'missing', score: 0 },
    { previous: 2, next: null, confidence: 'missing', score: 0 },
  ])
})

test('ambiguity across rows, columns and equally good paths precludes a high label', () => {
  for (const scores of [
    [[1, 1]],
    [[1], [1]],
    [[1, 0.97]],
    [
      [0, 1],
      [1, 0],
    ],
    [[0.97]],
  ]) {
    const matched = matches(scores).filter((r) => r.next !== null)
    assert.equal(matched.length, 1)
    assert.equal(matched[0].confidence, 'review')
  }
  assert.deepEqual(
    matches([
      [1, 1],
      [1, 1],
    ]).map((s) => [s.next, s.confidence]),
    [
      [0, 'review'],
      [1, 'review'],
    ],
  )
})

test('bounded exhaustive search agrees with the dynamic program on small noisy sequences', () => {
  let state = 2147
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  for (let trial = 0; trial < 200; ++trial) {
    // Scores inside this band are all admissible, other scores below the floor are skips.
    const grid = Array.from({ length: 4 }, () =>
      Array.from({ length: 5 }, () => (random() < 0.35 ? 0.1 : 0.64 + 0.15 * random())),
    )
    const result = matches(grid)
    function brute(i: number, j: number): number {
      if (i === grid.length || j === grid[0].length) return 0
      let best = brute(i + 1, j)
      for (let k = j; k < grid[i].length; ++k) {
        if (grid[i][k] > 0.5) best = Math.max(best, (grid[i][k] - 0.5) ** 2 + brute(i + 1, k + 1))
      }
      return best
    }
    let score = 0,
      last = -1
    for (const [index, item] of result.entries()) {
      assert.equal(item.previous, index)
      if (item.next === null) continue
      assert.ok(item.next > last)
      assert.equal(item.score, grid[index][item.next])
      last = item.next
      score += (item.score - 0.5) ** 2
    }
    assert.ok(Math.abs(score - brute(0, 0)) < 1e-10)
  }
})

test('flat, heavily obscured or stretched frames do not supply strong visual evidence', () => {
  const flat = new Uint8ClampedArray(GRID_W * GRID_H * 4).fill(255)
  const blank = describe(flat.slice(), 1)
  assert.deepEqual(compare(blank, blank), { score: 1, clear: false })
  for (let i = 0; i < flat.length; i += 4) {
    if (((i / 4) % GRID_W) % 12 < 6) flat.fill(30, i, i + 3)
  }
  const base = describe(flat.slice(), 1)
  const masked = (w: number) => describe(flat.slice(), 1, [{ x: 0, y: 0, w, h: 1 }])
  assert.deepEqual(compare(base, base), { score: 1, clear: true })
  assert.deepEqual(compare(masked(0.52), base), { score: 1, clear: false })
  assert.deepEqual(compare(masked(0.95), base), { score: 0, clear: false })
  assert.equal(compare(base, describe(flat.slice(), 1.6)).clear, false)
})

test('empty, over-limit and pre-cancelled inputs never try to decode', async () => {
  const dummy: Step = { id: '', title: '', note: '', marks: [], src: '', width: 1, height: 1, time: null }
  const progress: number[] = []
  assert.deepEqual(await matchFrames([dummy], [], { onProgress: (x) => progress.push(x) }), [
    { previous: 0, next: null, confidence: 'missing', score: 0 },
  ])
  assert.deepEqual(progress, [0, 1])
  assert.deepEqual(await matchFrames([], [dummy]), [])
  await assert.rejects(matchFrames([dummy], Array(MAX_STEPS + 1).fill(dummy)), RangeError)
  await assert.rejects(matchFrames([dummy], [dummy], { signal: AbortSignal.abort() }), { name: 'AbortError' })
})
