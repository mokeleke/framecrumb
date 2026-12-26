import type { Point } from '../types.ts'
import type { Box } from './layout.ts'

export type View = { amount: number; ms: number }

// Reserve a full view per step and at least four samples per direction.
// Limit the total work even if every one of 48 steps has a hotspot.
const SAMPLE_PIXELS = 96_000_000
export const MIN_SAMPLES = 4
export function zoomArea(steps: number, moves: number) {
  return SAMPLE_PIXELS / (steps + 2 * MIN_SAMPLES * moves)
}

// Round once for the GIF's centisecond clock, then divide the time between
// wide view, two moves, and a longer hold on the control.
export function zoomViews(
  delayMs: number,
  area: number,
  moves: number,
  count = moves,
  maxSamples = 9,
): View[] {
  const ticks = Math.round(delayMs / 10)
  if (!Number.isFinite(delayMs) || delayMs < 1000 || delayMs > 60000)
    throw new RangeError('Invalid GIF step duration.')
  // A long guide should not multiply the default render cost by 20. Always
  // preserve both holds and both endpoints when we reduce the sampling rate.
  const budget = Math.floor((SAMPLE_PIXELS / area - count) / (2 * moves))
  const frames = Math.max(MIN_SAMPLES, Math.min(maxSamples, budget, Math.floor(ticks / 14)))
  const motion = Math.min(40, Math.round(ticks * 0.2))
  const beat = Math.round(motion / frames)
  const wide = Math.round(ticks * 0.2)
  const end = Math.round(ticks * 0.1)
  const close = ticks - wide - end - beat * 2 * (frames - 1)
  const steps: View[] = []
  for (let i = 1; i < frames; i++) {
    const t = i / frames
    steps.push({ amount: t * t * (3 - 2 * t), ms: beat * 10 })
  }
  return [
    { amount: 0, ms: wide * 10 },
    ...steps,
    { amount: 1, ms: close * 10 },
    ...steps.reverse(),
    { amount: 0, ms: end * 10 },
  ]
}

// Keep the camera inside the image, even at a corner. Keep the ring on the
// recorded point instead of moving it to the center of a clamped crop.
export function camera(box: Box, pin: Point, amount: number) {
  const scale = 1 + 0.76 * amount
  const left = Math.min(1, Math.max(0, (pin.x * 1.76 - 0.5) / 0.76))
  const top = Math.min(1, Math.max(0, (pin.y * 1.76 - 0.5) / 0.76))
  const w = box.w * scale,
    h = box.h * scale
  const x = box.x - (w - box.w) * left,
    y = box.y - (h - box.h) * top
  return { x, y, w, h, center: { x: x + pin.x * w, y: y + pin.y * h } }
}

export function zoomPicture(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  box: Box,
  pin: Point,
  amount: number,
) {
  const { x, y, w, h, center } = camera(box, pin, amount)
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x, box.y, box.w, box.h)
  ctx.clip()
  ctx.drawImage(image, x, y, w, h)
  ctx.translate(center.x, center.y)
  // Leave the sides open. A label next to a checkbox can start within
  // a few pixels of the control, especially on downscaled screencasts.
  const radius = Math.max(14, Math.min(18, (15 * box.w) / image.naturalWidth)) * (1 + 0.76 * amount)
  const gap = 0.55
  ctx.beginPath()
  ctx.lineCap = 'round'
  for (const offset of [0, Math.PI]) {
    const a = offset + gap
    ctx.moveTo(radius * Math.cos(a), radius * Math.sin(a))
    ctx.arc(0, 0, radius, a, offset + Math.PI - gap)
  }
  ctx.lineWidth = 7
  ctx.strokeStyle = '#fff'
  ctx.shadowColor = 'rgba(38,19,13,0.28)'
  ctx.shadowBlur = 5
  ctx.shadowOffsetY = 1.5
  ctx.stroke()
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = 3.5
  ctx.strokeStyle = '#ef4824'
  ctx.stroke()
  ctx.restore()
}
