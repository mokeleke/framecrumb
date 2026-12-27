import { clamp } from '../model'
import type { Locale, Point, Rect } from '../types'

export function areaName({ x, y }: Point, locale: Locale) {
  const row = Math.floor(y * 3),
    column = Math.floor(x * 3)
  const grid =
    locale === 'zh'
      ? ['左上', '上方', '右上', '左侧', '中央', '右侧', '左下', '下方', '右下']
      : ['top left', 'top', 'top right', 'left', 'center', 'right', 'bottom left', 'bottom', 'bottom right']
  return grid[row * 3 + column]
}

export function stamp(time: number) {
  const ms = Math.round(time * 1000)
  return (
    [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map((v) => String(v).padStart(2, '0')).join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}

// A lasting change can be far from a short-lived one. If all the changes
// won't fit, focus on areas that changed on both edges of the middle frame
// and that no longer differ when comparing the two outside pictures.
export function returningRegions(first: Rect[], last: Rect[], lasting: Rect[]): Rect[] {
  const result: Rect[] = []
  const overlap = (a: Rect, b: Rect) => {
    const x = Math.max(a.x, b.x)
    const y = Math.max(a.y, b.y)
    const w = Math.min(a.x + a.w, b.x + b.w) - x
    const h = Math.min(a.y + a.h, b.y + b.h) - y
    if (w > 0 && h > 0) return { x, y, w, h }
  }
  for (const a of first) {
    for (const b of last) {
      const common = overlap(a, b)
      if (!common || common.w * common.h < 0.6 * Math.min(a.w * a.h, b.w * b.h)) continue
      if (!lasting.some((r) => overlap(r, common))) result.push(common)
    }
  }
  return result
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
