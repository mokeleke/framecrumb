import { MAX_STEPS, type Frame, type Locale, type Step } from '../types.ts'
import type { Crops } from './changes.ts'
import { zoomArea } from './zoom.ts'

export type ReelFrame = Pick<Frame, 'src' | 'width' | 'height' | 'time'> &
  Pick<Step, 'title' | 'note' | 'pin'>
export type ReelOptions = {
  title: string
  locale: Locale
  credit: boolean
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  delayMs?: number
  zoom?: boolean
  crops?: Crops
  maxGifBytes?: number
  width?: number
}

export type Box = { x: number; y: number; w: number; h: number }
export type CountLines = (text: string, width: number, size: number) => number
const singleLine: CountLines = (text) => (text.trim() ? 1 : 0)

// Keep a sheet under the 16 MP canvas limit on memory-constrained browsers.
// A GIF needs two RGBA frames (for deltas), one canvas, and the output buffer.
const MAX_SHEET_AREA = 14_000_000
const MAX_GIF_AREA = 1_550_000
const MAX_REEL_AREA = 24_000_000
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high))

export function checkFrames(frames: readonly ReelFrame[], locale: Locale) {
  const zh = locale === 'zh'
  if (!frames.length || frames.length > MAX_STEPS) {
    throw new RangeError(zh ? `请选择 1 到 ${MAX_STEPS} 个步骤。` : `Choose 1–${MAX_STEPS} steps.`)
  }
  frames.forEach(({ width, height, src }, i) => {
    if (!validSize(width, height)) {
      throw new RangeError(
        zh ? `第 ${i + 1} 步的图片尺寸无效或过大。` : `Invalid or oversized image at step ${i + 1}.`,
      )
    }
    // Exports only accept locally prepared pixels, never remote or active content.
    if (!/^(?:blob:|data:image\/(?:png|jpe?g|webp);base64,)/i.test(src)) {
      throw new TypeError(zh ? `第 ${i + 1} 步需要本地图片。` : `Step ${i + 1} needs a local image.`)
    }
  })
}

export function validSize(w: number, h: number): boolean {
  return (
    Number.isSafeInteger(w) &&
    Number.isSafeInteger(h) &&
    w > 0 &&
    h > 0 &&
    w <= 32768 &&
    h <= 32768 &&
    w * h <= 64_000_000
  )
}

function outputSize(
  w: number,
  h: number,
  requested: number | undefined,
  min: number,
  max: number,
  area: number,
) {
  const target = requested !== undefined && Number.isFinite(requested) ? requested : w
  const width = Math.floor(Math.min(clamp(target, min, max), (max * w) / h, Math.sqrt((area * w) / h)))
  return { width, height: Math.floor((width * h) / w), scale: width / w }
}

export function gifLayout(
  frames: readonly ReelFrame[],
  width?: number,
  countLines: CountLines = singleLine,
  moves = 0,
) {
  // A geometric mean splits letterboxing equally between landscape and portrait.
  const ratio = Math.exp(
    frames.reduce((sum, f) => sum + Math.log(clamp(f.width / f.height, 0.43, 2.8)), 0) / frames.length,
  )
  const w = ratio < 0.85 ? 620 : ratio < 1.25 ? 780 : 960
  const screen = { x: 0, y: 58, w, h: Math.round(w / ratio) }
  const notes = Math.max(...frames.map((f) => countLines(f.note, w - 138, 19)))
  const h = screen.y + screen.h + (notes ? 76 + notes * 26 : 78)
  return {
    w,
    h,
    screen,
    notes,
    ...outputSize(
      w,
      h,
      width,
      320,
      1800,
      Math.min(MAX_GIF_AREA, MAX_REEL_AREA / frames.length, zoomArea(frames.length, moves)),
    ),
  }
}

export const INSET = 36
export const HEADER = 98
const GAP = 24
const THUMB_HEIGHT = 500

// Find balanced rows in reading order. Each row has a shared image height, so a
// phone and a desktop can sit together without huge gutters or cropped content.
function packRows(widths: number[], target: number) {
  const n = widths.length
  const cost = Array<number>(n + 1).fill(Infinity)
  const next = Array<number>(n)
  cost[n] = 0
  for (let i = n - 1; i >= 0; i--) {
    let sum = 0
    for (let end = i; end < n; end++) {
      sum += widths[end]
      const count = end - i + 1
      const scale = (target - GAP * (count - 1)) / sum
      if (scale <= 0) break
      const penalty = count * Math.log(scale) ** 2 + cost[end + 1]
      if (penalty < cost[i]) {
        cost[i] = penalty
        next[i] = end + 1
      }
    }
  }
  const rows: number[][] = []
  for (let i = 0; i < n; i = next[i]) rows.push(widths.slice(i, next[i]))
  return rows
}

export function sheetLayout(
  frames: readonly ReelFrame[],
  width?: number,
  countLines: CountLines = singleLine,
) {
  const widths = frames.map((f) => THUMB_HEIGHT * clamp(f.width / f.height, 0.55, 2.6))
  const total = widths.reduce((sum, w) => sum + w + GAP, 0)
  const target = Math.max(...widths, Math.sqrt(total * (THUMB_HEIGHT + 92) * 1.05))
  const rows = packRows(widths, target)
  const inner = Math.max(330, Math.round(total / rows.length - GAP))
  const w = inner + INSET * 2
  const cells: Box[] = []
  let y = HEADER + INSET
  for (const row of rows) {
    const scale = (inner - GAP * (row.length - 1)) / row.reduce((sum, item) => sum + item, 0)
    const h = Math.round(THUMB_HEIGHT * scale)
    let x = INSET,
      notes = 0
    row.forEach((size, i) => {
      const right = i + 1 === row.length ? w - INSET : Math.round(x + size * scale)
      notes = Math.max(notes, countLines(frames[cells.length].note, right - x, right - x < 490 ? 17 : 19))
      cells.push({ x, y, w: right - x, h })
      x = right + GAP
    })
    y += h + 62 + notes * 25 + GAP
  }
  const h = y - GAP + INSET / 2
  const preferred = width ?? Math.min(4600, Math.max(900, w * 1.55))
  return { w, h, cells, ...outputSize(w, h, preferred, 640, 6400, MAX_SHEET_AREA) }
}

export function timecode(seconds: number | null, precise = false) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return ''
  const ms = Math.round(seconds * 1000)
  const t = precise ? Math.floor(ms / 100) : Math.round(seconds * 10)
  if (!Number.isSafeInteger(t) || (precise && !Number.isSafeInteger(ms))) return ''
  const hours = Math.floor(t / 36000)
  const mm = Math.floor(t / 600) % 60
  const ss = Math.floor(t / 10) % 60
  const fraction = precise ? String(ms % 1000).padStart(3, '0') : String(t % 10)
  return (hours ? `${hours}:` : '') + `${two(mm)}:${two(ss)}.${fraction}`
}

export function two(n: number) {
  return String(n).padStart(2, '0')
}
