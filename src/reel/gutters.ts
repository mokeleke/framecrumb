import type { Rect } from '../types'

// A coarse outline of both already-masked thumbnails costs 16 KiB per
// transition. Prefer crops whose edges pass through gaps between controls.
const SIDE = 128
export function outlines(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number) {
  const cells = new Uint8Array(SIDE * SIDE)
  for (const data of [a, b]) {
    for (let y = 1; y < h; y++) {
      const row = Math.floor((y * SIDE) / h) * SIDE
      for (let x = 1; x < w; x++) {
        const i = (y * w + x) * 4
        for (let j = i; j < i + 3; j++) {
          if (Math.abs(data[j] - data[j - 4]) > 38 || Math.abs(data[j] - data[j - 4 * w]) > 38) {
            cells[row + Math.floor((x * SIDE) / w)] = 1
            break
          }
        }
      }
    }
  }
  return cells
}

function summedArea(maps: Uint8Array[]) {
  const stride = SIDE + 1
  const sums = new Uint16Array(stride * stride)
  const cells = new Uint8Array(SIDE * SIDE)
  for (const map of maps) for (let i = 0; i < map.length; ++i) cells[i] |= map[i]
  for (let y = 0; y < SIDE; y++) {
    let row = 0
    for (let x = 0; x < SIDE; x++) {
      row += cells[y * SIDE + x]
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row
    }
  }
  return (x: number, y: number, r: number, b: number) =>
    sums[b * stride + r] - sums[b * stride + x] - sums[y * stride + r] + sums[y * stride + x]
}

// Search a small neighborhood of the proposed view. Keep every changed
// rectangle inside the crop, even at a corner. At a busy edge a slightly
// wider shot often keeps the end of a line or the next switch intact.
export function frameChange(crop: Rect, regions: Rect[], maps: Uint8Array[]): Rect {
  if (!maps.length || !regions.length) return crop
  const count = summedArea(maps)
  const left = Math.max(0, Math.floor(Math.min(...regions.map((r) => r.x)) * SIDE) - 3)
  const top = Math.max(0, Math.floor(Math.min(...regions.map((r) => r.y)) * SIDE) - 3)
  const right = Math.min(SIDE, Math.ceil(Math.max(...regions.map((r) => r.x + r.w)) * SIDE) + 3)
  const bottom = Math.min(SIDE, Math.ceil(Math.max(...regions.map((r) => r.y + r.h)) * SIDE) + 3)
  const target = crop.w * SIDE
  let best = crop,
    cost = Infinity
  for (
    let size = Math.max(37, Math.ceil(target) - 14, right - left, bottom - top);
    size <= Math.min(82, target + 16);
    size++
  ) {
    const cx = Math.min(SIDE - size, Math.max(0, (crop.x + crop.w / 2) * SIDE - size / 2))
    const cy = Math.min(SIDE - size, Math.max(0, (crop.y + crop.h / 2) * SIDE - size / 2))
    const reach = Math.round(size * 0.25)
    const xMin = Math.max(0, right - size, Math.ceil(cx - reach))
    const xMax = Math.min(SIDE - size, left, Math.floor(cx + reach))
    const yMin = Math.max(0, bottom - size, Math.ceil(cy - reach))
    const yMax = Math.min(SIDE - size, top, Math.floor(cy + reach))
    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        const r = x + size,
          b = y + size
        const cut =
          (x ? count(x - 1, y, x + 2, b) : 0) +
          (r < SIDE ? count(r - 2, y, r + 1, b) : 0) +
          (y ? count(x, y - 1, r, y + 2) : 0) +
          (b < SIDE ? count(x, b - 2, r, b + 1) : 0)
        const score =
          (cut * 50) / size + 0.055 * ((x - cx) ** 2 + (y - cy) ** 2) + 0.06 * (target - size) ** 2
        if (score < cost) {
          cost = score
          best = { x: x / SIDE, y: y / SIDE, w: size / SIDE, h: size / SIDE }
        }
      }
    }
  }
  return best
}
