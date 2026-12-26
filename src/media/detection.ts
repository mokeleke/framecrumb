import type { Detail, Point } from '../types'

// A fixed analysis grid also keeps the normalized coordinates valid for portrait video.
export const SCAN_WIDTH = 192
export const SCAN_HEIGHT = 108
const PIXELS = SCAN_WIDTH * SCAN_HEIGHT
const CELL = 6
const COLS = SCAN_WIDTH / CELL
const ROWS = SCAN_HEIGHT / CELL
const CELLS = COLS * ROWS

// Distances are in high-contrast pixels on the analysis grid.
const settings = {
  few: { period: 0.36, limit: 360, moving: 30, distinct: 52, dwell: 0.78 },
  balanced: { period: 0.23, limit: 540, moving: 12, distinct: 15, dwell: 0.38 },
  more: { period: 0.15, limit: 780, moving: 10, distinct: 12, dwell: 0.22 },
}

export type Sample = { time: number; pixels: Uint16Array }
export type Scene = { time: number; hint?: Point }
type Candidate = { sample: Sample; duration: number }

export function sampleTimes(duration: number, detail: Detail): number[] {
  const { period, limit } = settings[detail]
  // Short clips benefit from finer sampling. Never generate duplicate seeks at t=duration.
  const count = Math.min(
    limit,
    Math.max(Math.ceil(duration / period), Math.min(12, Math.ceil(duration * 12))),
  )
  const inset = Math.min(0.15, duration / (2 * count))
  return Array.from({ length: count }, (_, i) =>
    count === 1 ? duration / 2 : inset + (i * (duration - 2 * inset)) / (count - 1),
  )
}

/** Quantize to RGB565. Even the most detailed scan retains under 31 MiB of thumbnails. */
export function thumbnail(rgba: Uint8ClampedArray, time: number): Sample {
  const pixels = new Uint16Array(PIXELS)
  for (let i = 0, j = 0; i < PIXELS; ++i, j += 4) {
    pixels[i] = ((rgba[j] & 248) << 8) | ((rgba[j + 1] & 252) << 3) | (rgba[j + 2] >> 3)
  }
  return { time, pixels }
}

const cells = Uint16Array.from(
  { length: PIXELS },
  (_, i) => Math.floor(i / (SCAN_WIDTH * CELL)) * COLS + Math.floor((i % SCAN_WIDTH) / CELL),
)

function heatmap(a: Sample, b: Sample): Float32Array {
  const heat = new Float32Array(CELLS)
  const x = a.pixels
  const y = b.pixels
  let mass = 0,
    netR = 0,
    netG = 0,
    netB = 0
  for (let i = 0; i < PIXELS; ++i) {
    const u = x[i],
      v = y[i]
    if (u === v) continue
    const r = ((u >>> 11) - (v >>> 11)) * 8
    const g = (((u >>> 5) & 63) - ((v >>> 5) & 63)) * 4
    const blue = ((u & 31) - (v & 31)) * 8
    // Keep hue-only changes, but reject codec noise and soften barely visible differences.
    const peak = Math.max(Math.abs(r), Math.abs(g), Math.abs(blue))
    const delta = (3 * peak + Math.abs(r) + Math.abs(g) + Math.abs(blue)) / 6
    if (delta <= 16) continue
    const weight = Math.min(1, (delta - 16) / 36)
    heat[cells[i]] += weight
    mass += weight
    if (mass < 42) {
      netR += (r * weight) / peak
      netG += (g * weight) / peak
      netB += (blue * weight) / peak
    }
  }
  // A small pointer moving over paper adds roughly as much ink as it removes.
  // Opening a white menu on white paper adds a few labels in just one direction.
  if (mass < 42 && Math.max(Math.abs(netR), Math.abs(netG), Math.abs(netB)) < mass * 0.3) heat.fill(0)
  return heat
}

// A repeatedly animating webcam tile or clock shouldn't hide changes elsewhere.
// Never mask out an entire moving scene such as a fast scroll.
function persistentMotion(edges: Float32Array[]): Uint8Array {
  const mask = new Uint8Array(CELLS)
  if (edges.length < 8) return mask
  let covered = 0
  for (let cell = 0; cell < CELLS; ++cell) {
    let active = 0
    for (const edge of edges) if (edge[cell] >= 2) ++active
    if (active >= edges.length * 0.55) {
      mask[cell] = 1
      ++covered
    }
  }
  if (covered > 0.18 * CELLS) mask.fill(0)
  return mask
}

// Summarize connected change, so a cursor disappearing and reappearing at two
// distant points doesn't get the same weight as one contiguous menu.
function change(heat: Float32Array, mask: Uint8Array): { score: number; hint?: Point } {
  let total = 0
  let largest = 0
  let hint: Point | undefined
  for (let i = 0; i < CELLS; ++i) {
    if (mask[i] || heat[i] < 0.8) heat[i] = 0
    total += heat[i]
  }
  if (total < 10 || total > PIXELS * 0.15) return { score: total }

  const pending: number[] = []
  for (let i = 0; i < CELLS; ++i) {
    if (heat[i] <= 0) continue
    let mass = 0,
      sx = 0,
      sy = 0
    let x0 = COLS,
      x1 = 0,
      y0 = ROWS,
      y1 = 0
    pending.push(i)
    while (pending.length) {
      const id = pending.pop()!
      const value = heat[id]
      if (!value) continue
      heat[id] = 0
      const x = id % COLS
      const y = Math.floor(id / COLS)
      mass += value
      sx += (x + 0.5) * value
      sy += (y + 0.5) * value
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
      for (let j = Math.max(0, y - 1); j <= Math.min(ROWS - 1, y + 1); ++j) {
        for (let k = Math.max(0, x - 1); k <= Math.min(COLS - 1, x + 1); ++k) {
          if (heat[j * COLS + k] > 0) pending.push(j * COLS + k)
        }
      }
    }
    if (mass > largest) {
      largest = mass
      if (mass >= total * 0.6 && x1 - x0 < COLS * 0.55 && y1 - y0 < ROWS * 0.65) {
        hint = { x: sx / mass / COLS, y: sy / mass / ROWS }
      } else {
        hint = undefined
      }
    }
  }
  return { score: Math.max(largest, total * 0.45), hint }
}

// Preserve both ends and distribute the remaining slots across the recording.
// Within a gap, prefer the longer pause when two candidates are similarly placed.
function spread(
  candidates: Candidate[],
  limit: number,
  similar: (a: Sample, b: Sample) => boolean,
): Candidate[] {
  if (candidates.length <= limit) return candidates
  if (limit === 1) return [candidates[0]]
  const chosen = new Set([0, candidates.length - 1])
  while (chosen.size < limit) {
    let best = 0,
      bestValue = -1
    candidates.forEach(({ sample, duration }, i) => {
      if (chosen.has(i)) return
      let gap = Infinity
      for (const j of chosen) gap = Math.min(gap, Math.abs(sample.time - candidates[j].sample.time))
      const value = gap * (1 + Math.min(2, duration) / 5)
      if (value > bestValue) {
        best = i
        bestValue = value
      }
    })
    chosen.add(best)
  }
  // Capping A → B → A at two steps must not yield A → A. If an intervening
  // state was dropped, retain the most recent different state in that gap.
  const selected = [candidates[0]]
  let previous = 0
  for (let index of [...chosen].sort((a, b) => a - b).slice(1)) {
    while (index > previous && similar(candidates[previous].sample, candidates[index].sample)) --index
    if (index > previous) {
      selected.push(candidates[index])
      previous = index
    }
  }
  return selected
}

const allCells = new Uint8Array(CELLS)
export function visualDistance(a: Sample, b: Sample) {
  return change(heatmap(a, b), allCells).score
}

export function selectScenes(samples: Sample[], detail: Detail, maxSteps: number): Scene[] {
  if (!samples.length) return []
  if (samples.length === 1) return [{ time: samples[0].time }]
  const mode = settings[detail]
  const edges = samples.slice(1).map((sample, i) => heatmap(samples[i], sample))
  const mask = persistentMotion(edges)
  const compare = (a: Sample, b: Sample) => change(heatmap(a, b), mask)
  const interval = (samples.at(-1)!.time - samples[0].time) / edges.length
  const hold = Math.min(mode.dwell, interval * samples.length * 0.22)
  const candidates: Candidate[] = []

  function finish(start: number, end: number) {
    const count = end - start
    // Playback callbacks can land close together on opposite sides of a
    // sampling boundary. Count the observed span plus one frame of coverage.
    const duration = samples[end - 1].time - samples[start].time + interval
    if (count < 2 || duration < hold) return
    // Prefer a settled image, but keep the completed value when small edits
    // such as typing accumulated over the course of an otherwise stable run.
    const last = samples[end - 1]
    const middle = samples[start + Math.round(0.62 * (count - 1))]
    const sample = compare(samples[start], last).score >= mode.moving ? last : middle
    const previous = candidates.at(-1)
    if (previous && compare(previous.sample, sample).score < mode.distinct) {
      if (duration > previous.duration) previous.sample = sample
      previous.duration += duration
    } else {
      candidates.push({ sample, duration })
    }
  }

  let start = 0
  for (let i = 1; i < samples.length; ++i) {
    // The additional comparison to the start of a run catches gradual drift.
    if (
      change(edges[i - 1], mask).score >= mode.moving ||
      (i > start + 1 && compare(samples[start], samples[i]).score >= mode.distinct * 3)
    ) {
      finish(start, i)
      start = i
    }
  }
  finish(start, samples.length)

  // Nothing came to rest. Give the editor endpoints instead of dozens of motion frames.
  if (!candidates.length) {
    const first = samples[0],
      last = samples.at(-1)!
    candidates.push({ sample: first, duration: 0 })
    if (compare(first, last).score >= mode.distinct) candidates.push({ sample: last, duration: 0 })
  }
  const result = spread(candidates, maxSteps, (a, b) => compare(a, b).score < mode.distinct)
  return result.map(({ sample }, i) => {
    const hint = i ? compare(result[i - 1].sample, sample).hint : undefined
    return hint ? { time: sample.time, hint } : { time: sample.time }
  })
}
