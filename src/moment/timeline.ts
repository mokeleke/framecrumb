import { clamp } from '../model'
import type { Rect } from '../types'

export function stamp(time: number) {
  const ms = Math.round(time * 1000)
  return (
    [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map((v) => String(v).padStart(2, '0')).join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}

/** Use the same detail rectangle for the entire sequence, in normalized units. */
export function detailArea(regions: Rect[], sourceAspect: number, outputAspect: number): Rect | undefined {
  if (!regions.length) return
  const left = Math.min(...regions.map((r) => r.x))
  const top = Math.min(...regions.map((r) => r.y))
  const right = Math.max(...regions.map((r) => r.x + r.w))
  const bottom = Math.max(...regions.map((r) => r.y + r.h))
  const ratio = outputAspect / sourceAspect
  const w = Math.max(0.28, (right - left) * 1.3, (bottom - top) * 1.3 * ratio)
  const h = w / ratio
  // A near-full-screen crop adds little information. Do not enlarge it.
  if (!Number.isFinite(w + h) || w > 0.64 || h > 0.65 || w <= 0 || h <= 0) return
  return { x: clamp((right + left - w) / 2, 0, 1 - w), y: clamp((top + bottom - h) / 2, 0, 1 - h), w, h }
}
