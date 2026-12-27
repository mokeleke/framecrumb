import type { Rect } from '../types'
import type { Crops } from './changes'

export type CropView = { crop?: Rect; ms: number }

// Each run of the same crop has exactly one move in and one move out.
// Count runs to reuse the GIF pixel and file size budgets for hotspot zoom.
export function changeMoves(crops: Crops) {
  return crops.filter((crop, i) => crop && crop !== crops[i - 1]).length
}

function move(crop: Rect, samples: number, beat: number) {
  return Array.from({ length: samples - 1 }, (_, i) => {
    const t = (i + 1) / samples
    const amount = t * t * (3 - 2 * t)
    const span = 1 - (1 - crop.w) * amount
    return { crop: { x: crop.x * amount, y: crop.y * amount, w: span, h: span }, ms: beat * 10 }
  })
}

// A shot can hold a crop, zoom in, zoom out, or pull back to establish
// context before a distant edit. Preserve the exact per-step GIF clock.
export function changeViews(
  start: Rect | undefined,
  end: Rect | undefined,
  delayMs: number,
  samples: number,
): CropView[] {
  const ticks = Math.round(delayMs / 10)
  if (start === end) return [{ crop: start, ms: ticks * 10 }]
  const beat = Math.round(Math.min(42, ticks * 0.24) / samples)
  const legs = Number(!!start) + Number(!!end)
  const still = ticks - legs * (samples - 1) * beat
  const close = Math.round(still * (legs === 2 ? 0.4 : 0.36))
  const views: CropView[] = []
  if (start) views.push({ crop: start, ms: close * 10 }, ...move(start, samples, beat).reverse())
  views.push({ ms: (still - close * legs) * 10 })
  if (end) views.push(...move(end, samples, beat), { crop: end, ms: close * 10 })
  return views
}
