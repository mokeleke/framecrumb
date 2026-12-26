import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitGif, GifSizeError } from '../src/reel/fit.ts'

const options = { locale: 'en' as const, width: 960, maxGifBytes: 1000 }
const output = (bytes: number, width = 960, samples = 9) => ({
  file: new Blob([new Uint8Array(bytes)]),
  width,
  samples,
})

test('keeps a GIF that exactly fits and refuses a nonsensical budget', async () => {
  const original = output(1000)
  let calls = 0
  assert.equal(
    await fitGif(options, 4, 3, async (req) => {
      calls++
      assert.deepEqual(req, { width: 960 })
      return original
    }),
    original.file,
  )
  for (const n of [NaN, Infinity, -3, 0, 0.9])
    await assert.rejects(
      fitGif({ ...options, maxGifBytes: n }, 4, 3, async () => {
        calls++
        return original
      }),
      /Invalid GIF size limit/,
    )
  assert.equal(calls, 1)
})

test('a smaller width never raises the number of motion samples or regresses progress', async () => {
  const history: number[] = []
  const ranges: number[][] = []
  const file = await fitGif(
    { ...options, onProgress: (f) => history.push(f) },
    6,
    5,
    async ({ width = 960, samples = 9 }, progress) => {
      progress(0)
      progress(0.2)
      progress(1)
      ranges.push([width, samples])
      return output(ranges.length === 3 ? 982 : ranges.length === 2 ? 1098 : 2300, width, samples)
    },
  )
  assert.equal(file.size, 982)
  assert.equal(ranges.length, 3)
  assert.ok(
    ranges.slice(1).every(([w, s], i) => w <= ranges[i][0] && s <= ranges[i][1] && s >= 4 && w >= 320),
  )
  assert.ok(history.every((v, i) => v >= 0 && v <= 1 && (i === 0 || v >= history[i - 1])))
  assert.equal(history.at(-1), 1)
})

test('never returns an oversize file or loops without bound when estimates are wrong', async () => {
  const attempts: number[][] = []
  await assert.rejects(
    fitGif(options, 6, 5, async ({ width = 960, samples = 9 }) => {
      attempts.push([width, samples])
      return output(1001, width, samples)
    }),
    GifSizeError,
  )
  assert.equal(attempts.length, 4)
  assert.deepEqual(attempts.at(-1), [320, 4])
  let count = 0
  await assert.rejects(
    fitGif({ ...options, locale: 'zh' }, 2, 0, async () => {
      count++
      return output(1200, 320, 0)
    }),
    /提高上限/,
  )
  assert.equal(count, 1)
})

test('cancellation between attempts prevents re-encoding and saving', async () => {
  const c = new AbortController()
  let calls = 0
  await assert.rejects(
    fitGif({ ...options, signal: c.signal }, 4, 3, async () => {
      calls++
      c.abort()
      return output(1012)
    }),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
})
