import {
  HEADER,
  INSET,
  timecode,
  two,
  type Box,
  type ReelFrame,
  type ReelOptions,
  type gifLayout,
} from './layout.ts'

import { zoomPicture } from './zoom.ts'
import type { Point, Rect } from '../types.ts'

type Context = CanvasRenderingContext2D
const ink = '#202222'
const muted = '#595d5c'
const paper = '#fbf9f5'
const accent = '#f34d2f'
const rule = '#dcd9d3'
const sans = 'Inter, "Inter Variable", system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
const mono = 'ui-monospace, "SFMono-Regular", Consolas, monospace'
const graphemes =
  typeof Intl.Segmenter !== 'undefined' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

function fill(ctx: Context, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

function style(ctx: Context, size: number, weight: number, color: string, family = sans) {
  ctx.font = `${weight} ${size}px ${family}`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
}

// Keep emoji and combining marks together. Avoid measuring megabytes of text
// when the input was a pasted log, or even an entire document.
function lines(ctx: Context, raw: string, width: number, count: number) {
  let text = raw.slice(0, 2048).replace(/\s+/g, ' ').trim()
  if (!text || width < ctx.measureText('…').width) return []
  const result: string[] = []
  while (text && result.length < count) {
    if (ctx.measureText(text).width <= width) {
      result.push(text)
      break
    }
    const last = result.length === count - 1
    const dots = last ? '…' : ''
    const parts = graphemes ? Array.from(graphemes.segment(text), (g) => g.segment) : Array.from(text)
    let lo = 0,
      hi = parts.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (ctx.measureText(parts.slice(0, mid).join('') + dots).width > width) hi = mid - 1
      else lo = mid
    }
    let part = parts.slice(0, lo).join('')
    const space = part.lastIndexOf(' ')
    if (!last && space > part.length * 0.62 && parts[lo] !== ' ') part = part.slice(0, space)
    if (!part.length) {
      result.push('…')
      break
    }
    result.push(part.trimEnd() + dots)
    text = text.slice(part.length).trimStart()
  }
  return result
}

function label(ctx: Context, raw: string, x: number, y: number, width: number, lineHeight = 0) {
  lines(ctx, raw, width, lineHeight ? 2 : 1).forEach((line, i) => ctx.fillText(line, x, y + i * lineHeight))
}

export function noteLines(ctx: Context, text: string, width: number, size: number) {
  style(ctx, size, 450, muted)
  return lines(ctx, text, width, 2).length
}

function credit(ctx: Context, right: number, y: number, size: number, color: string) {
  style(ctx, size, 650, color)
  const left = right - ctx.measureText('Framecrumb').width
  ctx.fillText('Framecrumb', left, y)
  const side = Math.round(size * 1.35)
  const x = left - side - 7
  ctx.save()
  ctx.translate(x, y - side / 2)
  ctx.scale(side / 40, side / 40)
  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.roundRect(0, 0, 40, 40, 10)
  ctx.fill()
  ctx.fillStyle = 'white'
  ctx.fill(new Path2D('M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z'))
  ctx.restore()
  return x
}

// SVG's moving layer and the canvas exporter must clip to the same pixels.
export function imageBox(image: HTMLImageElement, { x, y, w, h }: Box): Box {
  const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight)
  const dw = Math.max(1, Math.round(image.naturalWidth * scale))
  const dh = Math.max(1, Math.round(image.naturalHeight * scale))
  return { x: x + Math.floor((w - dw) / 2), y: y + Math.floor((h - dh) / 2), w: dw, h: dh }
}

function picture(
  ctx: Context,
  image: HTMLImageElement,
  { x, y, w, h }: Box,
  pin?: Point,
  amount?: number,
  crop?: Rect,
) {
  // Show the full image even on mixed-aspect guides. A moving shot may crop
  // the middle of the sequence, but must return to this exact rectangle.
  fill(ctx, '#eae8e3', x, y, w, h)
  const { x: bx, y: by, w: dw, h: dh } = imageBox(image, { x, y, w, h })
  if (crop) {
    const { naturalWidth: sw, naturalHeight: sh } = image
    ctx.drawImage(image, crop.x * sw, crop.y * sh, crop.w * sw, crop.h * sh, bx, by, dw, dh)
  } else if (pin && amount !== undefined) zoomPicture(ctx, image, { x: bx, y: by, w: dw, h: dh }, pin, amount)
  else ctx.drawImage(image, bx, by, dw, dh)
}

function guideName(opt: ReelOptions) {
  return opt.title.trim() || (opt.locale === 'zh' ? '操作指南' : 'Walkthrough')
}

function stepName(opt: ReelOptions, frame: ReelFrame, index: number) {
  return frame.title.trim() || (opt.locale === 'zh' ? `第 ${index + 1} 步` : `Step ${index + 1}`)
}

export function paintGif(
  ctx: Context,
  layout: ReturnType<typeof gifLayout>,
  opt: ReelOptions,
  image: HTMLImageElement,
  frame: ReelFrame,
  i: number,
  count: number,
  amount?: number,
  crop?: Rect,
) {
  const { w, screen, notes } = layout
  const top = screen.y + screen.h
  const pad = 23
  // Clear fractional seams when output scaling is nonintegral.
  fill(ctx, paper, 0, 0, w, layout.h)
  fill(ctx, ink, 0, 0, w, screen.y)
  const right = opt.credit ? credit(ctx, w - pad, 29, 16, '#e9e8e4') - 24 : w - pad
  style(ctx, 21, 650, paper)
  label(ctx, guideName(opt), pad, 29, right - pad)
  picture(ctx, image, screen, frame.pin, amount, crop)
  fill(ctx, paper, 0, top, w, layout.h - top)
  fill(ctx, rule, 0, top, w, 5)
  fill(ctx, accent, 0, top, Math.round((w * (i + 1)) / count), 5)

  const titleY = top + (notes && frame.note.trim() ? 36 : (layout.h - top + 5) / 2)
  style(ctx, 30, 750, '#cf391e')
  ctx.fillText(two(i + 1), pad, titleY)
  style(ctx, 17, 600, muted, mono)
  ctx.fillText('/' + two(count), pad + 43, titleY + 3)

  const time = timecode(frame.time, !!opt.crops)
  const clock = ctx.measureText(time).width
  if (time) ctx.fillText(time, w - pad - clock, titleY + 1)
  const start = pad + 92
  style(ctx, 25, 700, ink)
  label(ctx, stepName(opt, frame, i), start, titleY, w - start - pad - (time ? clock + 20 : 0))
  if (frame.note.trim()) {
    style(ctx, 19, 450, muted)
    label(ctx, frame.note, start, top + 72, w - start - pad, 26)
  }
}

export function paintHeader(ctx: Context, w: number, h: number, opt: ReelOptions, count: number) {
  fill(ctx, paper, 0, 0, w, h)
  fill(ctx, ink, 0, 0, w, HEADER)
  const mid = HEADER / 2
  const small = w < 780
  const right = opt.credit ? credit(ctx, w - INSET, small ? 71 : mid, small ? 16 : 20, '#e9e8e4') : w - INSET
  const total = opt.locale === 'zh' ? `${count} 个步骤` : count === 1 ? '1 step' : `${count} steps`
  style(ctx, small ? 17 : 21, 550, '#deded8')
  const left = small ? INSET : right - ctx.measureText(total).width - (opt.credit ? 35 : 0)
  ctx.fillText(total, left, small ? 71 : mid)
  if (opt.credit && !small) fill(ctx, '#606361', right - 18, mid - 12, 1, 24)
  style(ctx, small ? 26 : 35, 700, paper)
  label(ctx, guideName(opt), INSET, small ? 32 : mid, (small ? w - INSET : left - 30) - INSET)
}

export function paintCell(
  ctx: Context,
  box: Box,
  opt: ReelOptions,
  image: HTMLImageElement,
  frame: ReelFrame,
  i: number,
) {
  const { x, y, w, h } = box
  const mid = y + h + 32
  const narrow = w < 490
  const time = timecode(frame.time)
  fill(ctx, rule, x - 1, y - 1, w + 2, h + 2)
  picture(ctx, image, box)
  // The number stays outside the screenshot, even when the user hides in-image pins.
  style(ctx, narrow ? 21 : 25, 750, '#c9371e')
  ctx.fillText(two(i + 1), x, mid)
  style(ctx, narrow ? 15 : 19, 600, muted, mono)
  const clock = Math.min(w * 0.4, ctx.measureText(time).width)
  if (time) label(ctx, time, x + w - clock, mid + 1, clock)
  const offset = narrow ? 36 : 46
  style(ctx, narrow ? 19 : 24, 700, ink)
  label(ctx, stepName(opt, frame, i), x + offset, mid, w - offset - (time ? clock + 16 : 0))
  if (frame.note.trim()) {
    style(ctx, narrow ? 17 : 19, 450, muted)
    label(ctx, frame.note, x, mid + 33, w, 25)
  }
}
