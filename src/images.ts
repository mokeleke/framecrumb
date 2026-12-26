import type { Frame, Guide, Mark, Point, Rect, Step } from './types'
import { MAX_STEPS } from './types'
import { maskAreas, pointInside, uid, validMark } from './model'
import { checkRaster, rasterSize } from './raster'
import { pinLayout } from './pin'

export const MASK_COLOR = '#171a21'
export const ACCENT = '#f34d2f'

export function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('This browser could not create a canvas.')
  return ctx
}

export async function imageOf(src: string): Promise<HTMLImageElement> {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(src) && !src.startsWith('blob:')) {
    throw new Error('Expected a local still image.')
  }
  const image = new Image()
  image.src = src
  await image.decode()
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('The image is empty.')
  return image
}

export function readData(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Import pixels, not file metadata, external references or hidden animation frames. */
export async function still(file: Blob, burned?: Rect[]): Promise<Frame> {
  if (file.size > 32 * 1024 * 1024) throw new Error('Please use images smaller than 32 MB.')
  // File extensions and drag/paste MIME types can be missing or inaccurate.
  const head = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer())
  const info = checkRaster(
    head[0] === 255 && head[1] === 216 && file.size > head.length && !rasterSize(head)
      ? new Uint8Array(await file.arrayBuffer())
      : head,
  )
  const url = URL.createObjectURL(file.slice(0, file.size, info.type))
  try {
    const img = await imageOf(url)
    const w = img.naturalWidth,
      h = img.naturalHeight
    if (w * h > 64e6 || Math.max(w, h) > 32000 || Math.max(w / h, h / w) > 30)
      throw new Error('This image is too large or too long. Try cropping it first.')
    const scale = Math.min(1, 2200 / Math.max(w, h))
    const ctx = canvasOf(w * scale, h * scale)
    const { width, height } = ctx.canvas
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, width, height)
    // A project is an untrusted document. Do not assume the mask list and the
    // actual pixels agree, even if it claims those masks were already applied.
    for (const area of burned ?? []) drawMark(ctx, { kind: 'mask', ...area })
    const src = ctx.canvas.toDataURL('image/webp', burned ? 1 : 0.96)
    ctx.canvas.width = 1
    if (src === 'data:,') throw new Error('The browser ran out of memory.')
    return { src, width, height, time: null }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function drawMark(ctx: CanvasRenderingContext2D, mark: Mark) {
  const { width: w, height: h } = ctx.canvas
  const px = Math.max(2, Math.min(w, h) * 0.006)
  const x = mark.x * w,
    y = mark.y * h
  ctx.save()
  if (mark.kind === 'mask') {
    ctx.fillStyle = MASK_COLOR
    // Round outwards on all sides. Never resample the original underneath a mask.
    ctx.fillRect(
      Math.floor(x),
      Math.floor(y),
      Math.ceil(x + mark.w * w) - Math.floor(x),
      Math.ceil(y + mark.h * h) - Math.floor(y),
    )
  } else if (mark.kind === 'box') {
    ctx.beginPath()
    ctx.roundRect(x, y, mark.w * w, mark.h * h, px * 2)
    ctx.lineWidth = px * 1.65
    ctx.strokeStyle = 'white'
    ctx.stroke()
    ctx.lineWidth = px
    ctx.strokeStyle = ACCENT
    ctx.stroke()
  } else {
    const dx = mark.end.x * w - x,
      dy = mark.end.y * h - y
    const len = Math.hypot(dx, dy)
    const head = Math.min(len * 0.6, px * 4.8)
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(dy, dx))
    ctx.lineJoin = 'round'
    ctx.lineWidth = px * 0.55
    ctx.fillStyle = ACCENT
    ctx.strokeStyle = 'white'
    ctx.beginPath()
    ctx.moveTo(0, -px / 2)
    ctx.lineTo(len - head, -px * 0.64)
    ctx.lineTo(len - head * 1.14, -head * 0.53)
    ctx.lineTo(len, 0)
    ctx.lineTo(len - head * 1.14, head * 0.53)
    ctx.lineTo(len - head, px * 0.64)
    ctx.lineTo(0, px / 2)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
  }
  ctx.restore()
}

export function drawPin(ctx: CanvasRenderingContext2D, pin: Point, order: number) {
  const { x, y, radius, ring, gap, badge } = pinLayout(ctx, pin)
  const angle = Math.atan2(badge.y - y, badge.x - x)
  const ink = '#d63b20'
  ctx.save()
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x + Math.cos(angle) * ring, y + Math.sin(angle) * ring)
  ctx.lineTo(badge.x, badge.y)
  for (const start of [0, Math.PI]) {
    ctx.moveTo(x + Math.cos(start + gap) * ring, y + Math.sin(start + gap) * ring)
    ctx.arc(x, y, ring, start + gap, start + Math.PI - gap)
  }
  ctx.strokeStyle = 'white'
  ctx.lineWidth = radius * 0.31
  ctx.stroke()
  ctx.strokeStyle = ink
  ctx.lineWidth = radius * 0.155
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(badge.x, badge.y, radius, 0, Math.PI * 2)
  ctx.fillStyle = ink
  ctx.fill()
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.fillStyle = 'white'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `bold ${radius * (order > 9 ? 1.02 : 1.22)}px Arial, sans-serif`
  ctx.fillText(String(order), badge.x, badge.y + radius * 0.065)
  ctx.restore()
}

export type Layer = 'clean' | 'annotated' | 'numbered'

/** All outward paths, including editable project files, pass through this function. */
export async function bake(
  step: Step,
  order: number,
  mode: Layer,
  png = false,
  layout?: (value: ReturnType<typeof pinLayout>) => void,
): Promise<string> {
  const img = await imageOf(step.src)
  const ctx = canvasOf(step.width, step.height)
  ctx.drawImage(img, 0, 0, step.width, step.height)
  for (const mark of step.marks) if (mark.kind === 'mask') drawMark(ctx, mark)
  if (mode !== 'clean') for (const mark of step.marks) if (mark.kind !== 'mask') drawMark(ctx, mark)
  if (mode === 'annotated' && step.pin && layout) layout(pinLayout(ctx, step.pin))
  if (mode === 'numbered' && step.pin) drawPin(ctx, step.pin, order)
  const out = png ? ctx.canvas.toDataURL('image/png') : ctx.canvas.toDataURL('image/webp', 0.96)
  ctx.canvas.width = 1
  if (out === 'data:,') throw new Error('Could not render this step. Try a smaller image.')
  return out
}

export function fromData(src: string) {
  const data = atob(src.slice(src.indexOf(',') + 1))
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i)
  return bytes
}

export function downloadFile(file: Blob, name: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(file)
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function saveProject(guide: Guide, signal?: AbortSignal) {
  const frames = []
  // Keep clips separate for caption alignment without recording paths, file names or media.
  const clips = new Map<string, number>()
  for (const [i, step] of guide.steps.entries()) {
    signal?.throwIfAborted()
    const { title, note, pin, time } = step
    const burned = maskAreas(step)
    if (burned.length + step.marks.filter((m) => m.kind !== 'mask').length > 128)
      throw new Error('A step has more than 128 marks. Remove a mark before saving.')
    if (step.videoId && !clips.has(step.videoId)) clips.set(step.videoId, clips.size)
    const clip = step.videoId ? clips.get(step.videoId) : undefined
    frames.push({
      title,
      note,
      pin,
      time,
      clip,
      src: await bake(step, i + 1, 'clean'),
      marks: step.marks.filter((m) => m.kind !== 'mask'),
      burned,
    })
  }
  const file = new Blob([JSON.stringify({ format: 'framecrumb', version: 1, title: guide.title, frames })], {
    type: 'application/json',
  })
  if (file.size > 128 * 1024 * 1024)
    throw new Error('This project is over 128 MB. Split it into smaller guides to save.')
  return file
}

export async function openProject(file: Blob, signal?: AbortSignal): Promise<Guide> {
  const invalid = new Error('This is not a valid Framecrumb project.')
  if (file.size > 128 * 1024 * 1024) throw invalid
  let project
  try {
    project = JSON.parse(await file.text())
  } catch {
    throw invalid
  }
  if (
    project?.format !== 'framecrumb' ||
    project?.version !== 1 ||
    typeof project.title !== 'string' ||
    !Array.isArray(project.frames) ||
    project.frames.length < 1 ||
    project.frames.length > MAX_STEPS
  )
    throw invalid
  const steps: Step[] = []
  const clips = new Map<number, string>()
  for (const frame of project.frames) {
    signal?.throwIfAborted()
    if (
      !frame ||
      typeof frame.src !== 'string' ||
      !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(frame.src) ||
      typeof frame.title !== 'string' ||
      typeof frame.note !== 'string' ||
      (frame.pin !== undefined && !pointInside(frame.pin)) ||
      !Array.isArray(frame.marks) ||
      frame.marks.length > 128 ||
      !frame.marks.every(validMark) ||
      !(frame.time === null || (Number.isFinite(frame.time) && frame.time >= 0 && frame.time < 1e8))
    )
      throw invalid
    const areas = frame.burned ?? []
    if (
      !Array.isArray(areas) ||
      areas.length + frame.marks.length > 128 ||
      !areas.every((area) => validMark({ ...area, kind: 'mask' }))
    )
      throw invalid
    const burned = areas.map(({ x, y, w, h }) => ({ x, y, w, h }))
    const original = await still(
      new Blob([fromData(frame.src)], { type: frame.src.split(';')[0].slice(5) }),
      burned,
    )
    const pin = frame.pin ? { x: frame.pin.x, y: frame.pin.y } : undefined
    const marks: Mark[] = frame.marks.map((m: Mark) =>
      m.kind === 'arrow'
        ? { kind: 'arrow', x: m.x, y: m.y, end: { x: m.end.x, y: m.end.y } }
        : { kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h },
    )
    if (frame.clip !== undefined) {
      if (!Number.isInteger(frame.clip) || frame.clip < 0 || frame.clip >= MAX_STEPS) throw invalid
      if (!clips.has(frame.clip)) clips.set(frame.clip, uid())
    }
    const videoId = clips.get(frame.clip)
    steps.push({
      ...original,
      time: frame.time,
      id: uid(),
      title: frame.title.slice(0, 140),
      note: frame.note.slice(0, 2000),
      pin,
      marks,
      burned,
      videoId,
    })
  }
  return { title: project.title.slice(0, 140), steps }
}
