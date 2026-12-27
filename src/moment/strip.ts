import { fit } from '../canvasText'
import { bake, canvasOf, imageOf } from '../images'
import { bilingual, clamp, maskAreas, validMark } from '../model'
import { compareChanges } from '../refresh/diff'
import type { Guide, Locale, Rect, Step } from '../types'
import { detailArea, returningRegions, stamp } from './timeline'

type Options = { locale: Locale; credit: boolean; signal?: AbortSignal }
type Context = CanvasRenderingContext2D
const width = 1664,
  pad = 40,
  gap = 24
const paper = '#f4f5f1',
  ink = '#1c292a',
  muted = '#52615f',
  accent = '#c94327'

function font(ctx: Context, size: number, weight: number, color = ink) {
  ctx.fillStyle = color
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`
}
function box(ctx: Context, color: string, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.fillStyle = color
  ctx.fill()
}

async function focus(steps: Step[], ratio: number, signal?: AbortSignal) {
  const transitions: Rect[][] = []
  for (let i = 1; i < steps.length; ++i) {
    const result = await compareChanges(steps[i - 1], steps[i], signal)
    if (result.status === 'error') throw new Error('Could not read a frame for the detail view.')
    if (result.status === 'size') return
    transitions.push(result.regions)
  }
  const sourceRatio = steps[0].width / steps[0].height
  const all = detailArea(transitions.flat(), sourceRatio, ratio)
  if (all || steps.length !== 3 || transitions.some((regions) => !regions.length)) return all
  const outside = await compareChanges(steps[0], steps[2], signal)
  if (outside.status === 'error') throw new Error('Could not read a frame for the detail view.')
  if (outside.status === 'size') return
  return detailArea(returningRegions(transitions[0], transitions[1], outside.regions), sourceRatio, ratio)
}

/** A reviewable PNG for an issue or chat. Never preserve the source file, private notes or metadata. */
export async function makeStrip(guide: Guide, { locale, credit, signal }: Options) {
  const t = bilingual(locale)
  const n = guide.steps.length
  if (n < 1 || n > 6)
    throw new Error(t('Choose 1 to 6 frames for a strip.', '请为连拍图选择 1 到 6 个画面。'))
  signal?.throwIfAborted()
  const masks = guide.steps.flatMap(maskAreas).map((m) => ({ ...m, kind: 'mask' as const }))
  if (masks.some((m) => !validMark(m))) throw new Error('Invalid screenshot mask.')
  // Protect a position in every frame before detection, resizing or zooming.
  const steps = guide.steps.map((step) => ({
    ...step,
    burned: undefined,
    marks: [...masks, ...step.marks.filter((m) => m.kind !== 'mask')],
  }))
  const columns = n === 1 ? 1 : n === 2 || n === 4 ? 2 : 3
  const tile = (width - 2 * pad - (columns - 1) * gap) / columns
  const picture = tile - 24
  const fullHeight = Math.round(
    clamp(Math.max(...steps.map((s) => (s.height * picture) / s.width)), 210, 900),
  )
  const detailHeight = columns === 3 ? 170 : columns === 2 ? 218 : 0
  const crop = detailHeight ? await focus(steps, picture / detailHeight, signal) : undefined
  const titles = steps.some((s) => s.title.trim())
  const row = fullHeight + 88 + (crop ? detailHeight + 18 : 0) + (titles ? 46 : 0)
  const rows = Math.ceil(n / columns)
  const height = 116 + rows * row + (rows - 1) * gap + pad
  const ctx = canvasOf(width, height)
  try {
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, width, height)
    font(ctx, 38, 700)
    ctx.fillText(
      fit(
        ctx,
        guide.title.trim() || t('Screen sequence', '画面变化记录'),
        width - pad * 2 - (credit ? 270 : 0),
      ),
      pad,
      58,
    )
    if (credit) {
      ctx.textAlign = 'right'
      font(ctx, 24, 650, muted)
      ctx.fillText('Framecrumb', width - pad, 57)
      ctx.textAlign = 'left'
    }
    font(ctx, 22, 500, muted)
    const number = t(n === 1 ? '1 frame' : `${n} frames`, `${n} 个画面`)
    ctx.fillText(
      number + (crop ? t('  ·  Outlined area enlarged below', '  ·  下方为方框内的放大细节') : ''),
      pad,
      92,
    )
    for (const [i, step] of steps.entries()) {
      signal?.throwIfAborted()
      const x = pad + (i % columns) * (tile + gap)
      const y = 116 + Math.floor(i / columns) * (row + gap)
      box(ctx, '#fff', x, y, tile, row, 18)
      box(ctx, ink, x + 16, y + 14, 44, 40, 10)
      font(ctx, 23, 700, '#fff')
      ctx.textAlign = 'center'
      ctx.fillText(String(i + 1), x + 38, y + 43)
      ctx.textAlign = 'left'
      if (step.time !== null) {
        font(ctx, 28, 650)
        ctx.fillText(stamp(step.time), x + 76, y + 44)
        const prev = steps[i - 1]?.time
        if (prev != null && prev < step.time) {
          const ms = Math.round(step.time * 1000) - Math.round(prev * 1000)
          const delta = ms < 10000 ? '+' + ms + ' ms' : '+' + (ms / 1000).toFixed(1) + ' s'
          font(ctx, 21, 550, muted)
          if (ctx.measureText(delta).width < tile - 310) {
            ctx.textAlign = 'right'
            ctx.fillText(delta, x + tile - 20, y + 43)
            ctx.textAlign = 'left'
          }
        }
      }
      const image = await imageOf(await bake(step, i + 1, 'numbered', true))
      signal?.throwIfAborted()
      const scale = Math.min(picture / step.width, fullHeight / step.height)
      const w = step.width * scale,
        h = step.height * scale
      const dx = x + (tile - w) / 2,
        dy = y + 68 + (fullHeight - h) / 2
      box(ctx, '#f2f3f2', x + 12, y + 68, picture, fullHeight, 6)
      ctx.drawImage(image, dx, dy, w, h)
      if (crop) {
        ctx.strokeStyle = accent
        ctx.lineWidth = 3
        ctx.strokeRect(dx + crop.x * w, dy + crop.y * h, crop.w * w, crop.h * h)
        const top = y + 68 + fullHeight + 18
        ctx.drawImage(
          image,
          crop.x * step.width,
          crop.y * step.height,
          crop.w * step.width,
          crop.h * step.height,
          x + 12,
          top,
          picture,
          detailHeight,
        )
        ctx.strokeStyle = '#d7dfda'
        ctx.lineWidth = 2
        ctx.strokeRect(x + 12, top, picture, detailHeight)
      }
      if (titles) {
        font(ctx, 23, 600)
        ctx.fillText(fit(ctx, step.title, tile - 40), x + 20, y + row - 21)
      }
    }
    const blob = await new Promise<Blob | null>((done) => ctx.canvas.toBlob(done, 'image/png'))
    signal?.throwIfAborted()
    if (!blob) throw new Error(t('Could not render the frame strip.', '连拍图生成失败。'))
    return blob
  } finally {
    ctx.canvas.width = 1
  }
}
