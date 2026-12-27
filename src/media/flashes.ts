import type { Point } from '../types'
import { SCAN_HEIGHT, SCAN_WIDTH, type Sample } from './detection'

// Look for a brief change followed by a return at the SAME screen position.
// The three times are sampled pictures, not the start and end of a UI event.
export type Flash = { before: number; at: number; after: number; spot: Point }
const PIXELS = SCAN_WIDTH * SCAN_HEIGHT
// Bound working storage independently of recording length. A 750-frame
// batch and the two-second overlap use under 32 MiB of RGB565 pixels.
const BATCH = 750
const OVERLAP = 50
const STEP = 0.04
const WINDOW = 1
const MIN_PIXELS = 8
// Moving a pointer both removes and adds ink on each edge. Roughly half
// the changed pixels come back at the same spot as it moves on.
const MIN_AGREEMENT = 0.62

export function flashPlan(duration: number) {
  const end = duration - Math.min(0.001, duration / 2)
  const intervals = Math.ceil(end / STEP)
  const sampled = intervals + 1
  if (!Number.isSafeInteger(sampled) || intervals < 1) throw new RangeError('Invalid recording duration.')
  const size = Math.ceil(sampled / Math.ceil(sampled / BATCH))
  function* batches() {
    for (let start = 0; start < sampled; start += size) {
      const length = Math.min(size, sampled - start)
      yield Array.from({ length }, (_, i) => (end * (start + i)) / intervals)
    }
  }
  return { sampled, interval: end / intervals, batches }
}

// RGB565. Ignore small changes due to quantization or codec noise.
function distance(a: number, b: number) {
  return Math.max(
    Math.abs((a >>> 11) - (b >>> 11)) * 8,
    Math.abs(((a >>> 5) & 63) - ((b >>> 5) & 63)) * 4,
    Math.abs((a & 31) - (b & 31)) * 8,
  )
}

// The surrounding region should also return. A cursor moving across a
// label or text scrolling past a fixed point can uncover the same pixels
// without restoring their neighborhood. Ignore simultaneous distant edits.
function settled(left: Uint16Array, right: Uint16Array, x: number, y: number, count: number) {
  const radius = Math.max(12, Math.ceil(Math.sqrt(count)))
  const x0 = Math.max(0, Math.round(x) - radius)
  const x1 = Math.min(SCAN_WIDTH - 1, Math.round(x) + radius)
  const y0 = Math.max(0, Math.round(y) - radius)
  const y1 = Math.min(SCAN_HEIGHT - 1, Math.round(y) + radius)
  let residual = 0
  const tolerance = Math.max(5, 0.18 * count)
  for (let row = y0; row <= y1; row++) {
    for (let column = x0; column <= x1; column++) {
      const p = row * SCAN_WIDTH + column
      if (distance(left[p], right[p]) >= 36 && ++residual > tolerance) return false
    }
  }
  return true
}

// When something else changes simultaneously, such as a progress bar
// moving while a status label flashes, count the two edges locally.
// Only relax the global test for a compact group of returning pixels.
function localAgreement(
  samples: Sample[],
  start: number,
  end: number,
  count: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  // A moving pointer also uncovers a compact patch. Reserve this
  // second pass for a horizontal strip of text, not a pointer-sized dot.
  if (w < 2 * h || w * h > count * 5 || w > SCAN_WIDTH / 3 || h < 2) return 0
  const before = samples[start - 1].pixels
  const first = samples[start].pixels
  const last = samples[end - 1].pixels
  const after = samples[end].pixels
  let entering = 0,
    leaving = 0
  for (let y = Math.max(0, y0 - 10); y <= Math.min(SCAN_HEIGHT - 1, y1 + 10); y++) {
    for (let x = Math.max(0, x0 - 10); x <= Math.min(SCAN_WIDTH - 1, x1 + 10); x++) {
      const p = y * SCAN_WIDTH + x
      if (distance(before[p], first[p]) >= 36) entering++
      if (distance(last[p], after[p]) >= 36) leaving++
    }
  }
  return count / Math.sqrt(entering * leaving)
}

type Match = Flash & { score: number }
function matchingEdges(samples: Sample[], signal?: AbortSignal): Match[] {
  if (samples.length < 3) return []
  const lastChange = new Int32Array(PIXELS)
  const moved = new Int32Array(samples.length)
  const votes = new Int32Array(samples.length)
  const sumX = new Int32Array(samples.length)
  const sumY = new Int32Array(samples.length)
  const minX = new Int32Array(samples.length)
  const maxX = new Int32Array(samples.length)
  const minY = new Int32Array(samples.length)
  const maxY = new Int32Array(samples.length)
  const matches: Match[] = []
  for (let i = 1; i < samples.length; i++) {
    signal?.throwIfAborted()
    const { pixels: right, time } = samples[i]
    const prev = samples[i - 1].pixels
    const next = samples[i + 1]?.pixels ?? right
    const starts: number[] = []
    for (let p = 0; p < PIXELS; p++) {
      const u = prev[p],
        v = right[p]
      if (u === v || distance(u, v) < 36) continue
      moved[i]++
      const first = lastChange[p]
      lastChange[p] = i
      if (!first || time - samples[first].time > WINDOW + 0.001) continue
      // A changing pixel votes for just its previous edge. This is linear
      // in the number of samples, even on a long, rapidly scrolling page.
      const left = samples[first - 1].pixels[p]
      if (distance(left, v) > 24 || distance(samples[first].pixels[p], u) > 28) continue
      if (distance(v, next[p]) > 28) continue
      // The first painted frame after a scene cut can be the only view of
      // the initial state. In that case require two samples of the change
      // and a second sample of the return, instead of looking into the cut.
      if (first > 1 && distance(left, samples[first - 2].pixels[p]) > 28) {
        if (moved[first - 1] < PIXELS / 8 || i - first < 2 || i + 1 === samples.length) continue
      }
      const center = (first + i - 1) >> 1
      if (distance(samples[center].pixels[p], u) > 28) continue
      const x = p % SCAN_WIDTH
      const y = Math.floor(p / SCAN_WIDTH)
      if (!votes[first]++) {
        starts.push(first)
        sumX[first] = 0
        sumY[first] = 0
        minX[first] = maxX[first] = x
        minY[first] = maxY[first] = y
      }
      minX[first] = Math.min(minX[first], x)
      maxX[first] = Math.max(maxX[first], x)
      minY[first] = Math.min(minY[first], y)
      maxY[first] = Math.max(maxY[first], y)
      sumX[first] += x
      sumY[first] += y
    }
    for (const start of starts) {
      const count = votes[start]
      votes[start] = 0
      if (count < MIN_PIXELS) continue
      let agreement = count / Math.sqrt(moved[start] * moved[i])
      // A short label can be only two rows of ink in the thumbnail.
      // For tiny changes require close agreement on both edges and
      // enough horizontal extent to rule out a blinking insertion caret.
      if (count < 12 && (agreement < 0.9 || maxX[start] - minX[start] < 2)) continue
      // A lasting change (a new message, for example) can be present
      // on just one edge of a flash elsewhere on the screen.
      const smaller = Math.min(moved[start], moved[i])
      const coverage = count / smaller
      const isolated = coverage >= 0.86 && Math.max(moved[start], moved[i]) >= 2 * smaller
      if (agreement < MIN_AGREEMENT && !isolated) {
        agreement = localAgreement(
          samples,
          start,
          i,
          count,
          minX[start],
          minY[start],
          maxX[start],
          maxY[start],
        )
        if (agreement < MIN_AGREEMENT) continue
      }
      if (!settled(samples[start - 1].pixels, right, sumX[start] / count, sumY[start] / count, count))
        continue
      const before = samples[start - 1].time
      const at = samples[(start + i - 1) >> 1].time
      if (before < at && at < time) {
        const spot = {
          x: (sumX[start] / count + 0.5) / SCAN_WIDTH,
          y: (sumY[start] / count + 0.5) / SCAN_HEIGHT,
        }
        matches.push({
          before,
          at,
          after: time,
          spot,
          // Prefer a complete return on one edge over a coincidental
          // patch of text that overlaps two much larger repaints.
          score: Math.max(0.5, agreement) * Math.sqrt(coverage) * Math.log2(count + 1),
        })
      }
    }
  }
  return matches
}

function detectReturns(samples: Sample[], signal?: AbortSignal) {
  const matches = matchingEdges(samples, signal)
  // A CSS fade can span several recorded pictures. Compare on a wider
  // interval as well, rotating its origin so a short plateau isn't skipped.
  if (samples.length > 6) {
    // Use the mean, since a video callback may be closer than one step
    // to the previous picture, particularly at the start of a recording.
    const step = (samples.at(-1)!.time - samples[0].time) / (samples.length - 1)
    const stride = Math.min(6, Math.round(0.2 / step))
    for (let phase = 0; phase < stride; phase++) {
      const sparse = samples.filter((_, i) => i % stride === phase)
      for (const match of matchingEdges(sparse, signal)) {
        matches.push({ ...match, score: match.score * 0.8 })
      }
    }
  }

  return matches
}

function ranked(matches: Match[]) {
  // A single repaint can take several frames. Show the strongest match in
  // each overlapping interval, keeping earlier timestamps for equal scores.
  const selected: Match[] = []
  for (const match of matches.sort((a, b) => b.score - a.score || a.at - b.at)) {
    if (selected.some((m) => match.before < m.after && match.after > m.before)) continue
    selected.push(match)
    if (selected.length === 6) break
  }
  return selected
}

export class FlashSearch {
  private tail: Sample[] = []
  private best: Match[] = []

  add(batch: Sample[], last: boolean, signal?: AbortSignal) {
    signal?.throwIfAborted()
    // Keep changes that start in one batch and reverse in the next,
    // including the neighboring frames used to reject motion.
    const samples = this.tail.concat(batch)
    // Leave six samples pending until the next batch supplies a real
    // neighbor even for the coarsest pass. A one-frame reset at the cut
    // must not look like a stable return if motion continues right away.
    const from = this.tail.at(-7)?.time ?? -1
    const to = last ? Infinity : (samples.at(-7)?.time ?? -1)
    const candidates = detectReturns(samples, signal).filter((m) => m.after > from && m.after <= to)
    this.best = ranked(this.best.concat(candidates))
    this.tail = samples.slice(-OVERLAP)
  }

  results(): Flash[] {
    return this.best.map(({ before, at, after, spot }) => ({ before, at, after, spot }))
  }
}
