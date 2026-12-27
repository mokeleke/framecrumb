import type { Rect } from '../types'

export const MAX_DETAILS = 6
const MIN_SPAN = 0.25
const TARGET_FILL = 0.7
const MAX_GROUP = 0.47
const GAP = 0.07

function bounds(r: Rect) {
  if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) return
  const x = Math.max(0, r.x),
    y = Math.max(0, r.y)
  const right = Math.min(1, r.x + r.w),
    bottom = Math.min(1, r.y + r.h)
  if (x >= right || y >= bottom) return
  return { x, y, right, bottom }
}
type Bounds = NonNullable<ReturnType<typeof bounds>>
function extent(b: Bounds) {
  return Math.max(b.right - b.x, b.bottom - b.y)
}
function nearby(a: Bounds, b: Bounds) {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  const right = Math.max(a.right, b.right),
    bottom = Math.max(a.bottom, b.bottom)
  const joined = { x, y, right, bottom }
  if (extent(joined) > MAX_GROUP) return
  if (Math.max(a.x, b.x) - Math.min(a.right, b.right) > GAP) return
  if (Math.max(a.y, b.y) - Math.min(a.bottom, b.bottom) > GAP) return
  return joined
}

// compareChanges orders the candidate regions by visual weight. Keep that
// priority when limiting the number of stops. Merge nearby edits so that a
// label and its button stay in context. A large change already fills the view.
export function focusWindows(regions: readonly Rect[]): Rect[] {
  const groups: Bounds[] = []
  for (const rect of regions) {
    const b = bounds(rect)
    if (!b || extent(b) > MAX_GROUP) continue
    const merged = groups.some((group, i) => {
      const union = nearby(group, b)
      if (!union) return false
      groups[i] = union
      return true
    })
    if (!merged && groups.length < MAX_DETAILS) groups.push(b)
  }
  return groups
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((b) => {
      // A square in normalized coordinates has the source's aspect ratio.
      // Translate at an edge to keep both screens filled and the whole edit visible.
      const span = Math.max(MIN_SPAN, extent(b) / TARGET_FILL)
      const start = (lo: number, hi: number) => Math.max(0, Math.min(1 - span, (lo + hi - span) / 2))
      return { x: start(b.x, b.right), y: start(b.y, b.bottom), w: span, h: span }
    })
}

// The images and outlines share one positioned parent. Express its four
// margins relative to the viewport so a resize needs no script or new pixels.
export function windowInsets({ x, y, w, h }: Rect) {
  const percent = (n: number) => Number((-100 * Math.max(0, n)).toFixed(5)) + '%'
  return [y / h, (1 - x - w) / w, (1 - y - h) / h, x / w].map(percent).join(' ')
}
