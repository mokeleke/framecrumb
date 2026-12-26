import type { Rect } from '../types'

// Normalize geometry across small changes in recording size. Keep aspect
// separately so a reflow from desktop to mobile cannot look identical.
export const GRID_W = 96
export const GRID_H = 64
const COUNT = GRID_W * GRID_H
const TILE = 8
const tiles = Uint8Array.from(
  { length: COUNT },
  (_, i) => Math.floor(i / (GRID_W * TILE)) * (GRID_W / TILE) + Math.floor((i % GRID_W) / TILE),
)

export type Signature = {
  pixels: Uint8ClampedArray
  visible: number
  aspect: number
  // -1 means the sample is inside a mask. The remaining values describe
  // contrast relative to the most common visible background colour.
  contrast: Int16Array
}

function exclude(contrast: Int16Array, rect: Rect) {
  // Exclude the footprint of the resampling filter and adjacent edge taps.
  const x0 = Math.max(0, Math.floor(rect.x * GRID_W) - 2)
  const y0 = Math.max(0, Math.floor(rect.y * GRID_H) - 2)
  const x1 = Math.min(GRID_W, Math.ceil((rect.x + rect.w) * GRID_W) + 2)
  const y1 = Math.min(GRID_H, Math.ceil((rect.y + rect.h) * GRID_H) + 2)
  for (let y = y0; y < y1; ++y) contrast.fill(-1, y * GRID_W + x0, y * GRID_W + x1)
}

/** Takes ownership of a fresh, opaque thumbnail's RGBA buffer. */
export function describe(pixels: Uint8ClampedArray, aspect: number, masks: readonly Rect[] = []): Signature {
  const contrast = new Int16Array(COUNT)
  for (const mask of masks) exclude(contrast, mask)
  const counts = new Uint16Array(4096)
  const luma = new Uint8Array(COUNT)
  let visible = 0,
    bg = 0,
    mode = 0
  for (let i = 0, j = 0; i < COUNT; ++i, j += 4) {
    const r = pixels[j],
      g = pixels[j + 1],
      b = pixels[j + 2]
    luma[i] = (r * 54 + g * 183 + b * 19) >> 8
    if (contrast[i] < 0) continue
    ++visible
    const bucket = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    if (++counts[bucket] > mode) {
      mode = counts[bucket]
      bg = j
    }
  }
  for (let i = 0, j = 0; i < COUNT; ++i, j += 4) {
    if (contrast[i] < 0) continue
    const delta =
      Math.abs(pixels[j] - pixels[bg]) +
      Math.abs(pixels[j + 1] - pixels[bg + 1]) +
      Math.abs(pixels[j + 2] - pixels[bg + 2])
    contrast[i] = Math.min(255, Math.max(0, delta - 15))
    // Store edge strength in the spare alpha channel.
    pixels[j + 3] = Math.max(
      i % GRID_W ? Math.abs(luma[i] - luma[i - 1]) : 0,
      i >= GRID_W ? Math.abs(luma[i] - luma[i - GRID_W]) : 0,
    )
  }
  return { pixels, contrast, visible, aspect }
}

export type Evidence = { score: number; clear: boolean }

/** Estimate a small translation on a sparse, fixed interior sample. This
 * rescues e.g. an extra toolbar but cannot authorize moving a redaction. */
function translation(old: Signature, next: Signature) {
  const a = old.pixels,
    b = next.pixels
  let bestCost = Infinity,
    dx = 0,
    dy = 0
  for (let y = -4; y <= 4; ++y) {
    for (let x = -3; x <= 3; ++x) {
      const offset = y * GRID_W + x
      let cost = 0,
        samples = 0
      for (let row = 4; row < GRID_H - 4; row += 4) {
        for (let i = row * GRID_W + 4; i < (row + 1) * GRID_W - 4; i += 4) {
          if (old.contrast[i] < 0 || old.contrast[i + offset] < 0) continue
          const j = i * 4,
            k = (i + offset) * 4
          cost +=
            Math.abs(a[j] - b[k]) +
            Math.abs(a[j + 1] - b[k + 1]) +
            Math.abs(a[j + 2] - b[k + 2]) +
            Math.abs(a[j + 3] - b[k + 3])
          ++samples
        }
      }
      const mean = cost / samples + 0.4 * (Math.abs(x) + Math.abs(y))
      if (samples >= 80 && mean < bestCost) {
        bestCost = mean
        dx = x
        dy = y
      }
    }
  }
  return { dx, dy }
}

/** Compare only the old step's visible samples, on both sides of the pair. */
function evidence(old: Signature, next: Signature, dx = 0, dy = 0): Evidence {
  const offset = dy * GRID_W + dx
  const a = old.pixels,
    b = next.pixels
  const changes = new Uint16Array(COUNT / (TILE * TILE))
  let colour = 0,
    foreground = 0,
    edges = 0,
    movedEdges = 0,
    peak = 0,
    used = 0
  for (let i = 0, j = 0; i < COUNT; ++i, j += 4) {
    const weight = old.contrast[i]
    if (weight < 0) continue
    if (
      offset &&
      (i + offset < 0 ||
        i + offset >= COUNT ||
        (i % GRID_W) + dx < 0 ||
        (i % GRID_W) + dx >= GRID_W ||
        old.contrast[i + offset] < 0)
    )
      continue
    const k = j + offset * 4
    ++used
    // Ignore mild codec noise and cap outliers so one red error banner
    // cannot outweigh all of the common content on a page.
    const delta = Math.min(
      255,
      Math.max(0, Math.abs(a[j] - b[k]) + Math.abs(a[j + 1] - b[k + 1]) + Math.abs(a[j + 2] - b[k + 2]) - 9),
    )
    colour += delta
    foreground += Math.max(weight, delta)
    peak = Math.max(peak, (changes[tiles[i]] += delta))
    edges += Math.max(0, Math.max(a[j + 3], b[k + 3]) - 4)
    movedEdges += Math.max(0, Math.abs(a[j + 3] - b[k + 3]) - 4)
  }
  if (used < old.visible * 0.75) return { score: 0, clear: false }
  const area = used * 255
  const shape = Math.abs(Math.log(old.aspect / next.aspect))
  // Scalar similarity, not a probability. Comparing foreground and edges
  // separately prevents blank margins from swamping small UI changes.
  const distance =
    (0.36 * colour) / area +
    (0.25 * colour) / (foreground + 0.025 * area) +
    (0.21 * movedEdges) / (edges + 0.01 * area) +
    (0.18 * peak) / (TILE * TILE * 255) +
    Math.min(0.3, 0.3 * shape)
  const clear =
    old.visible >= COUNT * 0.6 && shape < 0.05 && foreground >= area * 0.025 && edges >= area * 0.003
  return { score: Math.max(0, 1 - distance), clear }
}

export function compare(old: Signature, next: Signature): Evidence {
  if (old.visible < COUNT * 0.15) return { score: 0, clear: false }
  const base = evidence(old, next)
  if (base.score < 0.28 || base.score >= 0.82) return base
  const { dx, dy } = translation(old, next)
  if (!dx && !dy) return base
  const shifted = evidence(old, next, dx, dy)
  if (shifted.score < 0.67 || shifted.score < base.score + 0.1) return base
  return { score: shifted.score - 0.06, clear: false }
}
