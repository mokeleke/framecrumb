import type { Frame, Point } from '../types'
import { rasterSize } from '../raster'
import { checkAbort, TraceProblem } from './archive'
import type { Shot } from './events'

type Raster = Pick<Frame, 'src' | 'width' | 'height'> & {
  originalWidth: number
  originalHeight: number
  blank: boolean
  visibleNear: (hint?: Point) => boolean
}

// A trace can start with an all-white navigation frame. Never annotate it as
// though it showed a control. Only keep a tiny copy for judging late paints.
function preview(bitmap: ImageBitmap) {
  const canvas = document.createElement('canvas')
  const w = (canvas.width = 96),
    h = (canvas.height = 64)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new TraceProblem('image')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)
  canvas.width = canvas.height = 0
  const blank = data.every((channel) => channel >= 249)
  function visibleNear(hint?: Point) {
    if (!hint) return false
    const cx = Math.min(w - 1, Math.floor(hint.x * w))
    const cy = Math.min(h - 1, Math.floor(hint.y * h))
    const middle = (cy * w + cx) * 4
    for (let y = Math.max(0, cy - 6); y <= Math.min(h - 1, cy + 6); y++) {
      for (let x = Math.max(0, cx - 9); x <= Math.min(w - 1, cx + 9); x++) {
        const at = (y * w + x) * 4
        for (let c = 0; c < 3; c++) if (Math.abs(data[at + c] - data[middle + c]) > 30) return true
      }
    }
    return false
  }
  return { blank, visibleNear }
}

// Check dimensions before asking the browser to allocate a pixel buffer.
// The Playwright recorder writes a JPEG filmstrip and optional PNG action shots.
export async function renderImage(bytes: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<Raster> {
  const info = rasterSize(bytes)
  if (!info || info.type === 'image/webp') throw new TraceProblem('image')
  if (
    !info.width ||
    !info.height ||
    info.width > 8192 ||
    info.height > 8192 ||
    info.width * info.height > 12 * 1024 * 1024
  )
    throw new TraceProblem('limit')
  checkAbort(signal)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: info.type })).catch(() => {
    throw new TraceProblem('image')
  })
  const canvas = document.createElement('canvas')
  try {
    checkAbort(signal)
    if (bitmap.width !== info.width || bitmap.height !== info.height) throw new TraceProblem('image')
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    const width = (canvas.width = Math.max(1, Math.round(bitmap.width * scale)))
    const height = (canvas.height = Math.max(1, Math.round(bitmap.height * scale)))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new TraceProblem('image')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    // Re-encode pixels so comments, EXIF data and appended bytes cannot leak.
    const src = canvas.toDataURL(info.type, 0.94)
    if (!src.startsWith('data:image/')) throw new TraceProblem('image')
    return { src, width, height, originalWidth: info.width, originalHeight: info.height, ...preview(bitmap) }
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}

export function normalized(
  point: Point | undefined,
  shot: Shot,
  image: Pick<Raster, 'originalWidth' | 'originalHeight'>,
) {
  if (!point) return
  // Coordinates refer to CSS pixels. Filmstrip JPEGs can be much smaller.
  const x = point.x / (shot.width ?? image.originalWidth)
  const y = point.y / (shot.height ?? image.originalHeight)
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return { x, y }
}
