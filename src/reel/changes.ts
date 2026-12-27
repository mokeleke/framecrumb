import { frameChange, outlines } from './gutters'
import { clamp } from '../model'
import { detailArea, returningRegions } from '../moment/timeline'
import { changedRegions, compareChanges } from '../refresh/diff'
import type { Rect, Step } from '../types'

// Work on the same small, jointly redacted pictures as the comparison view.
// A cursor moving over a flat background leaves two small, opposite changes.
// Sum signed RGB as well as brightness-independent contrast to distinguish it
// from a checkbox that changed color. Keep only geometry after this pass.
export const visibleChanges: typeof changedRegions = (a, b, w, h, masks, resized) => {
  const regions = changedRegions(a, b, w, h, masks, resized)
  const candidates = regions.map((area) => {
    let red = 0,
      green = 0,
      blue = 0,
      strength = 0
    let left = w,
      right = -1,
      top = h,
      bottom = -1
    const endX = Math.round((area.x + area.w) * w)
    const endY = Math.round((area.y + area.h) * h)
    for (let y = Math.round(area.y * h); y < endY; y++) {
      for (let x = Math.round(area.x * w); x < endX; x++) {
        const offset = 4 * (y * w + x)
        const r = a[offset] - b[offset]
        const g = a[offset + 1] - b[offset + 1]
        const v = a[offset + 2] - b[offset + 2]
        const contrast = Math.max(Math.abs(r), Math.abs(g), Math.abs(v))
        if (contrast < 40) continue
        red += r
        green += g
        blue += v
        strength += contrast
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
    }
    const width = right - left + 1,
      height = bottom - top + 1
    const small = Math.max(width, height) <= 28
    const faint = strength < 12 * 255 || Math.min(width, height) < 3
    return { area, small, faint, strength, red, green, blue }
  })
  type Candidate = (typeof candidates)[number]
  const balance = (a: Candidate, b?: Candidate) =>
    Math.max(
      Math.abs(a.red + (b?.red ?? 0)),
      Math.abs(a.green + (b?.green ?? 0)),
      Math.abs(a.blue + (b?.blue ?? 0)),
    ) /
    (a.strength + (b?.strength ?? 0))
  return candidates
    .filter((c) => {
      if (c.faint) return false
      if (!c.small) return true
      if (balance(c) < 0.14) return false
      return !candidates.some(
        (other) =>
          other !== c &&
          !other.faint &&
          other.small &&
          Math.abs(c.strength - other.strength) <= 0.2 * Math.max(c.strength, other.strength) &&
          balance(c, other) < 0.12,
      )
    })
    .map((c) => c.area)
}

// A crop has the same aspect ratio as the original. Keep context around
// small labels and stay wide for scattered edits and page transitions.
function closeup(regions: Rect[]): Rect | undefined {
  const area = detailArea(regions, 1, 1)
  if (!area) return
  const span = Math.max(0.4, area.w)
  const start = (p: number) => clamp(p + (area.w - span) / 2, 0, 1 - span)
  return { x: start(area.x), y: start(area.y), w: span, h: span }
}

export type Crops = (Rect | undefined)[]

// Entry i is shared by the last frame of step i and the first of i+1.
// Merge close consecutive edits into a single hold, including small shifts
// caused by antialiasing or the appearance of a longer label.
export function sharedCrops(edges: Rect[][]): Crops {
  const result: Crops = []
  let previous: Rect[] = []
  let start = 0
  edges.forEach((regions, index) => {
    let crop = closeup(regions)
    if (crop && previous.length) {
      const both = closeup([...previous, ...regions])
      if (both && both.w <= 1.12 * Math.min(crop.w, result[index - 1]!.w)) {
        crop = both
        previous.push(...regions)
        result.fill(both, start)
        result.push(both)
        return
      }
    }
    start = index
    previous = crop ? [...regions] : []
    result.push(crop)
  })
  return result
}

export async function changeCrops(
  steps: Step[],
  signal?: AbortSignal,
  progress?: (value: number) => void,
): Promise<Crops> {
  const edges: Rect[][] = []
  const maps: Uint8Array[] = []
  for (let i = 1; i < steps.length; ++i) {
    const result = await compareChanges(steps[i - 1], steps[i], signal, (a, b, w, h, masks, resized) => {
      const regions = visibleChanges(a, b, w, h, masks, resized)
      if (regions.length) maps[i - 1] = outlines(a, b, w, h)
      return regions
    })
    edges.push(result.regions)
    progress?.(i / (steps.length - 1))
  }
  // A status may flash at the same time a new message appears elsewhere.
  // For a three-shot report, identify what changed and changed back.
  if (edges.length === 2 && edges.every((e) => e.length) && !closeup(edges.flat())) {
    const outside = await compareChanges(steps[0], steps[2], signal, visibleChanges)
    if (outside.status === 'ready' || outside.status === 'unchanged') {
      const local = returningRegions(edges[0], edges[1], outside.regions)
      if (closeup(local)) edges[0] = edges[1] = local
    }
  }
  const crops = sharedCrops(edges)
  for (let i = 0; i < crops.length;) {
    const crop = crops[i]
    if (!crop) {
      i++
      continue
    }
    let end = i + 1
    while (crops[end] === crop) end++
    const aligned = frameChange(crop, edges.slice(i, end).flat(), maps.slice(i, end))
    crops.fill(aligned, i, end)
    i = end
  }
  return crops
}
