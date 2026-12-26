import assert from 'node:assert/strict'
import test from 'node:test'
import {
  sampleTimes,
  SCAN_HEIGHT as H,
  SCAN_WIDTH as W,
  selectScenes,
  thumbnail,
  type Sample,
} from '../src/media/detection.ts'

// All synthetic artwork is generated in memory. Coordinates use the detector's grid.
type Box = [x: number, y: number, width: number, height: number, rgb: number]
function image(color = 0xf0f0f0, ...boxes: Box[]): Sample {
  const pixels = new Uint8ClampedArray(W * H * 4)
  for (const [x, y, w, h, rgb] of [[0, 0, W, H, color] as Box, ...boxes]) {
    for (let row = y; row < y + h; ++row) {
      for (let col = x; col < x + w; ++col) {
        const offset = (row * W + col) * 4
        pixels[offset] = rgb >>> 16
        pixels[offset + 1] = (rgb >>> 8) & 255
        pixels[offset + 2] = rgb & 255
        pixels[offset + 3] = 255
      }
    }
  }
  return thumbnail(pixels, 0)
}

const timeline = (frames: Sample[], spacing = 0.23) =>
  frames.map((sample, i) => ({ ...sample, time: i * spacing }))
const hold = (sample: Sample, n = 4) => Array<Sample>(n).fill(sample)
const idle = image()
const menu = image(undefined, [128, 20, 14, 9, 0x32356a])
const done = image(0x294aee)

test('sampling is bounded, ordered and stays inside even very short videos', () => {
  for (const duration of [0.001, 0.083, 0.2, 1, 20, 80, 3600, 86400]) {
    const sizes = []
    for (const detail of ['few', 'balanced', 'more'] as const) {
      const times = sampleTimes(duration, detail)
      assert.ok(times.length > 0 && times.length <= 780)
      assert.ok(times[0] > 0 && times.at(-1)! < duration)
      assert.ok(times.every((time, i) => i === 0 || times[i - 1] < time))
      sizes.push(times.length)
    }
    assert.ok(sizes[0] <= sizes[1] && sizes[1] <= sizes[2])
  }
})

test('a static frame stays single despite codec noise, pointer movement and a one-frame flash', () => {
  const pointer = Array.from({ length: 22 }, (_, i) =>
    image(i % 2 ? 0xeeeeec : 0xf3f3f4, [8 + 7 * i, 54, 3, 3, 0x111111]),
  )
  pointer[8] = done
  for (const detail of ['few', 'balanced', 'more'] as const) {
    assert.equal(selectScenes(timeline(pointer), detail, 24).length, 1)
  }
})

test('a compact menu and return to the start are separate steps with localized hints', () => {
  const frames = timeline([...hold(idle), ...hold(menu), ...hold(idle), ...hold(done)])
  const chosen = selectScenes(frames, 'balanced', 24)
  assert.equal(chosen.length, 4)
  assert.equal(chosen[0].hint, undefined)
  assert.equal(chosen[3].hint, undefined)
  for (const { hint } of chosen.slice(1, 3)) {
    assert.ok(hint)
    assert.ok(Math.abs(hint.x - 135 / W) < 0.025)
    assert.ok(Math.abs(hint.y - 24.5 / H) < 0.035)
  }
  chosen.forEach(({ time }, i) => assert.ok(time >= frames[4 * i].time && time <= frames[4 * i + 3].time))
})

test('a moving cursor never hides a real menu, even when crossing adjacent cells', () => {
  for (const size of [2, 3, 4]) {
    for (const stride of [2, 4, 7, 12, 17]) {
      const frames = Array.from({ length: 18 }, (_, i) => {
        const pointer: Box = [8 + ((i * stride) % 165), 56, size, size, 0]
        return i >= 6 && i < 12
          ? image(undefined, pointer, [135, 15, 12, 9, 0x17191d])
          : image(undefined, pointer)
      })
      assert.equal(selectScenes(timeline(frames), 'balanced', 24).length, 3)
    }
  }
})

test('sparse menu text over white is visible without a contrasting background panel', () => {
  const text = image(undefined, [130, 20, 7, 1, 0], [130, 24, 6, 1, 0], [130, 28, 4, 1, 0])
  const frames = timeline([...hold(idle), ...hold(text), ...hold(idle)])
  const chosen = selectScenes(frames, 'balanced', 24)
  assert.equal(chosen.length, 3)
  assert.ok(chosen[1].hint && chosen[1].hint.x > 0.6)
})

test('a series of small additions favors the completed text before submitting', () => {
  const typing = Array.from({ length: 10 }, (_, i) => image(undefined, [64, 30, i * 3, 1, 0x151515]))
  const frames = timeline([...typing, ...hold(done)])
  const chosen = selectScenes(frames, 'balanced', 24)
  assert.equal(chosen.length, 2)
  assert.equal(chosen[0].time, frames[typing.length - 1].time)
})

test('long scrolling transitions and short modal flashes do not become instructions', () => {
  const scrolling = Array.from({ length: 16 }, (_, i) =>
    image(undefined, [0, 5 * i, W, 20, 0x101325], [5, 2 + 5 * i, 36, 7, 0xff3344]),
  )
  const frames = timeline([...hold(idle), ...scrolling, ...hold(done)])
  const chosen = selectScenes(frames, 'balanced', 24)
  assert.equal(chosen.length, 2)
  assert.ok(chosen[0].time < frames[4].time)
  assert.ok(chosen[1].time >= frames.at(-4)!.time)
  assert.equal(selectScenes(timeline([...hold(idle), menu, ...hold(idle)]), 'balanced', 24).length, 1)
})

test('adjacent playback samples need enough elapsed time to count as a pause', () => {
  const frames = timeline([...hold(idle), ...hold(menu, 2), ...hold(done)])
  assert.equal(selectScenes(frames, 'balanced', 24).length, 3)
  // At high playback rates Firefox can deliver two samples only 133 ms apart.
  frames[4].time = 0.97
  frames[5].time = 1.103
  assert.equal(selectScenes(frames, 'balanced', 24).length, 2)
  assert.equal(selectScenes(frames, 'more', 24).length, 3)
})

test('persistent picture-in-picture motion does not erase an unrelated menu change', () => {
  const scenes = Array.from({ length: 18 }, (_, i) => {
    const webcam: Box = [8, 68, 42, 32, i % 2 ? 0xfec84d : 0xb30333]
    return i >= 6 && i < 12 ? image(undefined, webcam, [110, 18, 20, 12, 0x0f0d0a]) : image(undefined, webcam)
  })
  const result = selectScenes(timeline(scenes), 'balanced', 24)
  assert.equal(result.length, 3)
  assert.ok(result[1].hint && result[1].hint.x > 0.55)
})

test('small hue changes remain detectable in More, and Few rejects short stops', () => {
  const base = image(0xff0000)
  const toggle = image(0xff0000, [70, 40, 6, 4, 0x008200])
  const frames = timeline([...hold(base), ...hold(toggle, 2), ...hold(base)])
  assert.equal(selectScenes(frames, 'more', 24).length, 3)
  assert.equal(selectScenes(frames, 'few', 24).length, 1)
})

test('full motion yields just the endpoints, and a capped selection covers the whole clip', () => {
  const moving = timeline([idle, menu, done, image(0x222222), image(0xceaa66)])
  assert.deepEqual(
    selectScenes(moving, 'balanced', 24).map((scene) => scene.time),
    [moving[0].time, moving.at(-1)!.time],
  )
  const frames = timeline([idle, done, menu, idle, done, menu, idle].flatMap((sample) => hold(sample)))
  const all = selectScenes(frames, 'balanced', 24)
  const capped = selectScenes(frames, 'balanced', 3)
  assert.equal(all.length, 7)
  // The exact midpoint repeats the starting screen. The previous menu is more useful.
  assert.deepEqual(
    capped.map((s) => s.time),
    [all[0].time, all[2].time, all[6].time],
  )
  assert.deepEqual(
    selectScenes(frames, 'balanced', 2).map((s) => s.time),
    [all[0].time, all[5].time],
  )
  assert.equal(selectScenes(frames, 'balanced', 1).length, 1)
  assert.deepEqual(selectScenes([idle], 'balanced', 24), [{ time: 0 }])
  assert.deepEqual(selectScenes([], 'balanced', 24), [])
})
