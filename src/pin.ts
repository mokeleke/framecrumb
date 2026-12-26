import type { Point } from './types'

/** Place the badge in a quiet patch near the target. Read only the small
 * neighbourhood of the already-redacted output, never the source image. */
export function pinLayout(ctx: CanvasRenderingContext2D, pin: Point) {
  const { width, height } = ctx.canvas
  const size = Math.min(width, height)
  const radius = Math.min(Math.max(14, size * 0.033), size * 0.135)
  const ring = Math.min(radius * 1.32, Math.max(18.5, radius * 0.94))
  const x = pin.x * width
  const y = pin.y * height
  const reach = Math.ceil(6 * radius)
  const pixels = ctx.getImageData(Math.floor(x) - reach, Math.floor(y) - reach, 2 * reach + 1, 2 * reach + 1)
  // Work in badge radii. Edges in text and controls matter more than a
  // gradual change of tone, or a faint seam between two empty panels.
  const index = (a: number, b: number) =>
    4 * ((reach + Math.round(b * radius)) * pixels.width + reach + Math.round(a * radius))
  const delta = Math.max(1, Math.round(radius / 12)) * 4
  function edge(a: number, b: number) {
    const i = index(a, b)
    const p = pixels.data
    for (let c = i; c < i + 3; c++) {
      if (
        Math.abs(p[c - delta] - p[c + delta]) > 38 ||
        Math.abs(p[c - delta * pixels.width] - p[c + delta * pixels.width]) > 38
      )
        return 1
    }
    return 0
  }

  // Open the sides of the ring where it would cross a line of text.
  const ringScale = ring / radius
  const cutsText = [-1, 1].some((sign) => {
    for (let i = -6; i <= 6; i++) {
      const u = sign * Math.cos(i / 10),
        v = Math.sin(i / 10)
      for (const r of [ringScale - 0.12, ringScale, ringScale + 0.12]) {
        if (edge(u * r, v * r)) return true
      }
    }
    return false
  })
  const clipped = Math.min(x, y, width - x, height - y) < ring
  const gap = !clipped && cutsText ? Math.PI * 0.22 : 0

  let best = Infinity
  let badge = { x, y }
  const margin = radius * 1.17
  for (let i = 0; i < 8; i++) {
    if (gap && i % 4 === 0) continue
    const u = Math.cos((i * Math.PI) / 4)
    const v = Math.sin((i * Math.PI) / 4)
    for (const distance of [2.75, 3.5, 4.5]) {
      const bx = x + u * distance * radius
      const by = y + v * distance * radius
      const inset = Math.min(bx, by, width - bx, height - by)
      if (inset < margin) continue
      // Prefer a short leader pointing out towards the closest margin.
      let score = distance + inset / size
      for (let j = -9; j <= 9; j++) {
        for (let k = -9; k <= 9; k++) {
          if (j * j + k * k <= 81) score += edge(u * distance + k / 8, v * distance + j / 8)
        }
      }
      for (let s = ringScale; s < distance - 1; s += 0.1) score += edge(u * s, v * s)
      if (score < best) {
        best = score
        badge = { x: bx, y: by }
      }
    }
  }
  return { x, y, radius, ring, gap, badge }
}
