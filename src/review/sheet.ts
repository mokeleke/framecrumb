import { canvasOf, imageOf } from '../images'
import { bilingual, clamp } from '../model'
import { rasterSize } from '../raster'
import type { Rect } from '../types'
import type { ReviewItem, ReviewReason, ReviewReport, ReviewShot } from './types'

// Keep text large enough for an inline PR preview. Limit rows instead of
// shrinking the whole sheet to fit a long recording (at most 7.36 MP).
const WIDTH = 1600
const LIMIT = 4600
const MAX_ROWS = 6
const PAD = 44
const GUTTER = 28
const COLUMN = (WIDTH - 2 * PAD - GUTTER) / 2
const HEADER = 156
const FOOTER = 80
const ink = '#202222'
const paper = '#fbf9f5'
const muted = '#595d5c'
const accent = '#c9371e'
const rule = '#dcd9d3'
const font = 'system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
type Context = CanvasRenderingContext2D
type Translate = ReturnType<typeof bilingual>

function priority(item: ReviewItem) {
  if (item.regions.length || item.reasons.includes('visual')) return 0
  if (!item.before || !item.after || item.reasons.includes('size')) return 1
  if (item.reasons.includes('annotations')) return 2
  return item.reasons.includes('instructions') ? 3 : 4
}

function plan(items: ReviewItem[]) {
  const rows = []
  let y = HEADER
  const sorted = items.slice().sort((a, b) => priority(a) - priority(b))
  for (const item of sorted) {
    // A pair of identical-looking screenshots adds no information for a
    // change to text or file bytes. Keep those rows compact.
    // Keep an invalid 0/0 ratio from swallowing the row. The decoder below
    // will then reject that shot against its real raster dimensions.
    const height = (shot?: ReviewShot) => (shot ? (COLUMN * shot.height) / shot.width || 0 : 0)
    const picture =
      priority(item) <= 2 && (item.before || item.after)
        ? Math.round(clamp(Math.max(height(item.before), height(item.after)), 220, 780))
        : 0
    const rowHeight = picture ? picture + 172 : 98
    if (rows.length >= MAX_ROWS || y + rowHeight + FOOTER > LIMIT) break
    rows.push({ item, y, picture })
    y += rowHeight
  }
  const omitted = items.length - rows.length
  return { rows, omitted, height: y + (omitted ? FOOTER : rows.length ? 0 : 196) }
}

function style(ctx: Context, size: number, weight: number, color: string) {
  ctx.font = `${weight} ${size}px ${font}`
  ctx.fillStyle = color
}

// Bound measurements even for a pasted log. Truncate at a grapheme boundary
// so emoji, combining marks and the adjacent change labels remain intact.
function fit(ctx: Context, raw: string, width: number) {
  const text = raw.slice(0, 1024).replace(/\s+/g, ' ').trim()
  if (ctx.measureText(text).width <= width) return text
  const parts =
    typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)
      : Array.from(text)
  let lo = 0,
    hi = parts.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(parts.slice(0, mid).join('') + '…').width <= width) lo = mid
    else hi = mid - 1
  }
  return parts.slice(0, lo).join('').trimEnd() + '…'
}

function heading(ctx: Context, report: ReviewReport, t: Translate) {
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, WIDTH, HEADER)
  let right = WIDTH - PAD
  if (report.credit) {
    style(ctx, 26, 650, '#e9e8e4')
    right -= ctx.measureText('Framecrumb').width
    ctx.fillText('Framecrumb', right, 56)
    right -= PAD
  }
  style(ctx, 44, 720, paper)
  ctx.fillText(fit(ctx, report.title, right - PAD) || t('Guide changes', '指南变更'), PAD, 55)
  const count = (n: number) => t(n === 1 ? '1 step' : n + ' steps', n + ' 步')
  const n = report.items.length
  const summary = [
    report.beforeCount === report.afterCount
      ? count(report.afterCount)
      : count(report.beforeCount) + '  →  ' + count(report.afterCount),
  ]
  if (n === 1 && report.beforeCount === 1 && report.afterCount === 1 && report.items[0].regions.length)
    summary.push(t('Changes outlined on the right', '右图已标出变化区域'))
  else if (n) summary.push(t(`${n} to review`, `${n} 项待核对`))
  if (report.unchangedCount && n)
    summary.push(t(`${report.unchangedCount} unchanged`, `${report.unchangedCount} 步未变`))
  if (report.documentChanged && n) summary.push(t('Document changed', '文档有变更'))
  if (report.extraFiles)
    summary.push(t(`${report.extraFiles} extra images excluded`, `未比较 ${report.extraFiles} 张额外配图`))
  if (report.sharedMasks) summary.push(t('All masks on every screen', '各图共用全部遮挡'))
  style(ctx, 26, 500, '#deded8')
  ctx.fillText(fit(ctx, summary.join('  ·  '), WIDTH - PAD * 2), PAD, 112)
}

function rowTitle(ctx: Context, item: ReviewItem, y: number, t: Translate) {
  const labels: Record<ReviewReason, string> = {
    visual: t('UI changed', '界面变化'),
    size: t('Resized', '尺寸变化'),
    instructions: t('Text changed', '文字变化'),
    annotations: t('Marks changed', '标记变化'),
    bytes: t('File bytes differ', '文件字节变化'),
    added: t('Added', '新增步骤'),
    removed: t('Removed', '删除步骤'),
  }
  const reasons = [...new Set(item.reasons)].map((reason) => labels[reason])
  if (item.masked) reasons.push(t('Check redactions', '复核遮挡'))
  const reason = reasons.join('  ·  ')
  style(ctx, 24, 600, muted)
  const right = WIDTH - PAD - ctx.measureText(reason).width
  ctx.fillText(reason, right, y)
  const number = (shot: ReviewShot) => String(shot.index).padStart(2, '0')
  const { before, after } = item
  const primary = after ?? before
  const index =
    before && after && before.index !== after.index
      ? number(before) + ' → ' + number(after)
      : primary
        ? number(primary)
        : '–'
  style(ctx, 32, 750, accent)
  if (
    primary &&
    item.title === t(`Step ${primary.index}`, `第 ${primary.index} 步`) &&
    (!before || !after || before.index === after.index)
  ) {
    ctx.fillText(item.title, PAD, y)
    return
  }
  ctx.fillText(index, PAD, y)
  const start = PAD + ctx.measureText(index).width + 22
  style(ctx, 33, 700, ink)
  ctx.fillText(fit(ctx, item.title, right - start - 30) || t('Untitled step', '未命名步骤'), start, y)
}

// The entire stroke sits outside the reported change, including when the
// region touches an image edge. Leave a gutter around both columns for it.
function outline(ctx: Context, regions: Rect[], x: number, y: number, w: number, h: number) {
  ctx.beginPath()
  for (const box of regions) {
    const left = x + clamp(box.x) * w,
      top = y + clamp(box.y) * h
    const right = x + clamp(box.x + box.w) * w,
      bottom = y + clamp(box.y + box.h) * h
    if (right > left && bottom > top)
      ctx.roundRect(left - 6, top - 6, right - left + 12, bottom - top + 12, 6)
  }
  ctx.lineWidth = 8
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.lineWidth = 4
  ctx.strokeStyle = '#ed4829'
  ctx.stroke()
}

async function picture(
  ctx: Context,
  shot: ReviewShot | undefined,
  x: number,
  y: number,
  height: number,
  after: boolean,
  regions: Rect[],
  t: Translate,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const label = after ? t('After', '变更后') : t('Before', '变更前')
  style(ctx, 25, 650, after && shot ? accent : muted)
  ctx.fillText(label, x, y - 32)
  ctx.fillStyle = rule
  ctx.fillRect(x - 1, y - 1, COLUMN + 2, height + 2)
  ctx.fillStyle = '#eeece7'
  ctx.fillRect(x, y, COLUMN, height)
  if (!shot) {
    const absent = after ? t('Step removed', '此步骤已删除') : t('No previous step', '旧版无此步骤')
    style(ctx, 28, 550, muted)
    ctx.fillText(absent, x + (COLUMN - ctx.measureText(absent).width) / 2, y + height / 2)
    return
  }
  const fail = () =>
    new Error(t(`Invalid review image for step ${shot.index}.`, `第 ${shot.index} 步的对照图无效。`))
  const prefix = /^data:(image\/(?:webp|png));base64,/.exec(shot.src)
  if (!prefix || shot.src.length > 32 * 1024 * 1024) throw fail()
  const body = shot.src.slice(prefix[0].length)
  if (body.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(body)) throw fail()
  // Confirm the actual dimensions before handing any data to the decoder.
  const header = Uint8Array.from(atob(body.slice(0, 48)), (c) => c.charCodeAt(0))
  const info = rasterSize(header)
  if (
    !info ||
    info.width !== shot.width ||
    info.height !== shot.height ||
    info.type !== prefix[1] ||
    Math.max(info.width, info.height) > 8192 ||
    info.width * info.height > 16_000_000 ||
    !info.width ||
    !info.height
  )
    throw fail()
  const image = await imageOf(shot.src)
  try {
    signal?.throwIfAborted()
    if (image.naturalWidth !== shot.width || image.naturalHeight !== shot.height) throw fail()
    const scale = Math.min(COLUMN / shot.width, height / shot.height)
    const w = Math.max(1, Math.round(shot.width * scale))
    const h = Math.max(1, Math.round(shot.height * scale))
    const left = x + Math.floor((COLUMN - w) / 2)
    const top = y + Math.floor((height - h) / 2)
    ctx.drawImage(image, left, top, w, h)
    if (after && regions.length) outline(ctx, regions, left, top, w, h)
  } finally {
    image.removeAttribute('src')
  }
}

export async function reviewSheet(report: ReviewReport, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted()
  const t = bilingual(report.locale)
  const { rows, height, omitted } = plan(report.items)
  const ctx = canvasOf(WIDTH, height)
  try {
    ctx.textBaseline = 'middle'
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, WIDTH, height)
    heading(ctx, report, t)
    if (!rows.length) {
      style(ctx, 36, 700, ink)
      ctx.fillText(
        report.documentChanged ? t('Document changed', '文档有变更') : t('No changes found', '未发现变更'),
        PAD,
        HEADER + 72,
      )
      style(ctx, 27, 500, muted)
      ctx.fillText(
        report.documentChanged
          ? t(
              'Check the guide title and Markdown text. No screenshots changed.',
              '请检查指南标题和 Markdown 正文。截图没有变化。',
            )
          : t('No visible differences stood out in the compared steps.', '参与对比的步骤中未发现明显变化。'),
        PAD,
        HEADER + 128,
      )
    }
    for (const { item, y, picture: h } of rows) {
      signal?.throwIfAborted()
      if (y > HEADER) {
        ctx.fillStyle = rule
        ctx.fillRect(PAD, y, WIDTH - 2 * PAD, 2)
      }
      rowTitle(ctx, item, y + 49, t)
      if (h) {
        await picture(ctx, item.before, PAD, y + 132, h, false, [], t, signal)
        await picture(ctx, item.after, PAD + COLUMN + GUTTER, y + 132, h, true, item.regions, t, signal)
      }
    }
    if (omitted) {
      ctx.fillStyle = rule
      ctx.fillRect(PAD, height - FOOTER, WIDTH - PAD * 2, 2)
      style(ctx, 26, 600, muted)
      ctx.fillText(
        t(
          `Showing ${rows.length} of ${report.items.length} changes    ·    ${omitted} omitted`,
          `共 ${report.items.length} 项变更，已展示 ${rows.length} 项，省略 ${omitted} 项`,
        ),
        PAD,
        height - FOOTER / 2,
      )
    }
    const blob = await new Promise<Blob | null>((resolve) => ctx.canvas.toBlob(resolve, 'image/png'))
    signal?.throwIfAborted()
    if (!blob) throw new Error(t('Could not export the comparison PNG.', '无法导出对照图。'))
    return blob
  } finally {
    ctx.canvas.width = ctx.canvas.height = 0
  }
}
