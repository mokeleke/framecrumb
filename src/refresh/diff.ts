import { canvasOf, drawMark, imageOf } from '../images'
import { maskAreas, validMark } from '../model'
import type { Rect, Step } from '../types'

export type ChangeStatus = 'ready' | 'size' | 'error' | 'unchanged'
export type ChangeMap = { status: ChangeStatus; regions: Rect[]; masks: Rect[] }

const SIDE = 512
const CELL = 6

export function comparable(a: Pick<Step, 'width' | 'height'>, b: Pick<Step, 'width' | 'height'>) {
  // Allow at most half a pixel of rounding on the shorter edge after resize.
  const d = Math.abs(a.width * b.height - b.width * a.height)
  return (
    d <= 0.5 * Math.max(a.width, a.height, b.width, b.height) &&
    d <= 0.002 * Math.min(a.width * b.height, b.width * a.height)
  )
}

/** Reduce the comparison to coarse geometry. No per-pixel values or source
 * images are returned to the overlay, including for unmasked regions. */
export function changedRegions(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  w: number,
  h: number,
  masks: readonly Rect[],
  resized = false,
): Rect[] {
  const blocked = new Uint8Array(w * h)
  for (const { x, y, w: width, h: height } of masks) {
    // Ignore the resampling footprint around the already flattened masks.
    const x0 = Math.max(0, Math.floor(x * w) - 2),
      x1 = Math.min(w, Math.ceil((x + width) * w) + 2)
    const y0 = Math.max(0, Math.floor(y * h) - 2),
      y1 = Math.min(h, Math.ceil((y + height) * h) + 2)
    for (let row = y0; row < y1; ++row) blocked.fill(1, row * w + x0, row * w + x1)
  }
  // Smooth signed differences before taking their magnitude. Adjacent
  // bright/dark codec fringes cancel while an edited control stays visible.
  // Separable [1, 2, 1] filter, with no contribution from excluded samples.
  const horizontal = new Int16Array(a.length)
  for (let i = 0; i < blocked.length; ++i) {
    if (blocked[i]) continue
    const left = i % w ? -4 : 0,
      right = i % w < w - 1 ? 4 : 0
    for (let j = i * 4; j < i * 4 + 3; ++j) {
      const delta = a[j] - b[j]
      horizontal[j] += 2 * delta
      horizontal[j + left] += delta
      horizontal[j + right] += delta
    }
  }
  // Resampling text at different pixel densities adds extra edge noise.
  const floor = resized ? 36 : 16
  const cols = Math.ceil(w / CELL),
    rows = Math.ceil(h / CELL)
  const cells = new Float32Array(cols * rows)
  for (let y = 0; y < h; ++y) {
    for (let x = 0; x < w; ++x) {
      const index = y * w + x
      if (blocked[index]) continue
      const i = index * 4
      const up = y ? i - w * 4 : i,
        down = y + 1 < h ? i + w * 4 : i
      const r = (horizontal[up] + horizontal[down] + 2 * horizontal[i]) / 16
      const g = (horizontal[up + 1] + horizontal[down + 1] + 2 * horizontal[i + 1]) / 16
      const blue = (horizontal[up + 2] + horizontal[down + 2] + 2 * horizontal[i + 2]) / 16
      // Preserve hue-only edits but give less weight to chroma noise from
      // JPEG and video. An isolated bright pixel contributes at most one.
      const light = Math.abs(0.21 * r + 0.72 * g + 0.07 * blue)
      const colour = Math.max(Math.abs(r), Math.abs(g), Math.abs(blue))
      const delta = 0.65 * light + 0.35 * colour
      if (delta > floor)
        cells[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] += Math.min(1, (delta - floor) / 42)
    }
  }

  // Join neighbouring tiles, including small gaps between words. A locally
  // significant change can be tiny compared with the full screenshot.
  const regions: { area: Rect; weight: number }[] = []
  const queue: number[] = []
  for (let seed = 0; seed < cells.length; ++seed) {
    if (cells[seed] < 1.2) continue
    let left = cols,
      top = rows,
      right = 0,
      bottom = 0
    let weight = 0
    queue.push(seed)
    while (queue.length) {
      const i = queue.pop()!
      if (!cells[i]) continue
      const x = i % cols,
        y = Math.floor(i / cols)
      weight += cells[i]
      cells[i] = 0
      left = Math.min(x, left)
      top = Math.min(y, top)
      right = Math.max(x + 1, right)
      bottom = Math.max(y + 1, bottom)
      for (let yy = Math.max(0, y - 1); yy <= Math.min(y + 1, rows - 1); ++yy) {
        for (let xx = Math.max(0, x - 2); xx <= Math.min(x + 2, cols - 1); ++xx) {
          const n = yy * cols + xx
          if (cells[n] >= 1.2) queue.push(n)
        }
      }
    }
    if (weight < (resized ? 5.5 : 3.5)) continue
    const x = Math.max(0, left * CELL - 3),
      y = Math.max(0, top * CELL - 3)
    const width = Math.min(w, right * CELL + 3) - x
    const height = Math.min(h, bottom * CELL + 3) - y
    regions.push({ area: { x: x / w, y: y / h, w: width / w, h: height / h }, weight })
  }
  return regions
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 64)
    .map((r) => r.area)
}

async function thumbnail(step: Step, w: number, h: number, masks: Rect[], signal?: AbortSignal) {
  const img = await imageOf(step.src)
  signal?.throwIfAborted()
  if (img.naturalWidth !== step.width || img.naturalHeight !== step.height)
    throw new Error('Invalid capture dimensions')
  const small = canvasOf(w, h)
  const source = masks.length ? canvasOf(step.width, step.height) : null
  try {
    // Always flatten the union on BOTH sources before filtering. Otherwise a
    // resize can move private detail into an unmasked neighbouring sample.
    if (source) {
      source.fillStyle = '#fff'
      source.fillRect(0, 0, step.width, step.height)
      source.drawImage(img, 0, 0)
      for (const mask of masks) drawMark(source, { ...mask, kind: 'mask' })
    }
    small.fillStyle = '#fff'
    small.fillRect(0, 0, w, h)
    small.imageSmoothingQuality = 'high'
    small.drawImage(source?.canvas ?? img, 0, 0, w, h)
    return small.getImageData(0, 0, w, h).data
  } finally {
    if (source) source.canvas.width = 1
    small.canvas.width = 1
  }
}

export async function compareChanges(
  before: Step,
  after: Step,
  signal?: AbortSignal,
  locate: typeof changedRegions = changedRegions,
): Promise<ChangeMap> {
  signal?.throwIfAborted()
  const empty = (status: ChangeStatus): ChangeMap => ({ status, regions: [], masks: [] })
  for (const { width, height } of [before, after]) {
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width * height > 16e6 ||
      Math.max(width, height) > 8192
    )
      return empty('error')
  }
  if (!comparable(before, after)) return empty('size')
  const masks = [...maskAreas(before), ...maskAreas(after)]
  if (masks.some((m) => !validMark({ ...m, kind: 'mask' }))) return empty('error')
  const scale = Math.min(
    1,
    SIDE / Math.max(before.width, before.height),
    after.width / before.width,
    after.height / before.height,
  )
  const w = Math.max(1, Math.round(before.width * scale)),
    h = Math.max(1, Math.round(before.height * scale))
  try {
    const a = await thumbnail(before, w, h, masks, signal)
    const b = await thumbnail(after, w, h, masks, signal)
    signal?.throwIfAborted()
    const regions = locate(a, b, w, h, masks, before.width !== after.width || before.height !== after.height)
    return regions.length ? { status: 'ready', regions, masks } : empty('unchanged')
  } catch {
    signal?.throwIfAborted()
    return empty('error')
  }
}
