import { encoder } from './encode.ts'
import { motionEncoder } from './motion-encode.ts'
import { fitGif } from './fit.ts'
import { zoomViews } from './zoom.ts'
import { checkFrames, gifLayout, sheetLayout, validSize, type ReelFrame, type ReelOptions } from './layout.ts'
import { noteLines, paintCell, paintGif, paintHeader } from './paint.ts'

export type { ReelFrame, ReelOptions } from './layout.ts'

function decode(frame: ReelFrame, opt: ReelOptions, index: number) {
  opt.signal?.throwIfAborted()
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    const cleanup = () => {
      image.onload = image.onerror = null
      opt.signal?.removeEventListener('abort', abort)
    }
    const abort = () => {
      cleanup()
      image.removeAttribute('src')
      reject(opt.signal?.reason)
    }
    const fail = () => {
      cleanup()
      reject(
        new Error(
          opt.locale === 'zh'
            ? `无法读取第 ${index + 1} 步的图片。`
            : `Could not read the image for step ${index + 1}.`,
        ),
      )
    }
    image.onload = () => {
      if (!validSize(image.naturalWidth, image.naturalHeight)) return fail()
      cleanup()
      resolve(image)
    }
    image.onerror = fail
    image.decoding = 'async'
    opt.signal?.addEventListener('abort', abort, { once: true })
    image.src = frame.src
  })
}

function png(canvas: HTMLCanvasElement, opt: ReelOptions) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else
        reject(
          new Error(
            opt.locale === 'zh' ? 'PNG 导出失败，请减少步骤后重试。' : 'PNG export failed. Try fewer steps.',
          ),
        )
    }, 'image/png')
  })
}

async function render(frames: readonly ReelFrame[], opt: ReelOptions, asGif: boolean, samples?: number) {
  opt.signal?.throwIfAborted()
  checkFrames(frames, opt.locale)
  opt.onProgress?.(0)
  const canvas = document.createElement('canvas')
  try {
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: asGif })
    if (!ctx)
      throw new Error(opt.locale === 'zh' ? '浏览器无法创建画布。' : 'Could not create an export canvas.')
    const measure = noteLines.bind(null, ctx)
    const moves = asGif && opt.zoom ? frames.filter((f) => f.pin).length : 0
    const layout = asGif
      ? gifLayout(frames, opt.width, measure, moves)
      : sheetLayout(frames, opt.width, measure)
    const { width, height, scale } = layout
    canvas.width = width
    canvas.height = height
    ctx.scale(scale, scale)
    ctx.imageSmoothingQuality = 'high'
    const gif = asGif ? (opt.zoom ? motionEncoder(opt.delayMs) : encoder(opt.delayMs)) : null
    if (gif && opt.zoom && !moves)
      throw new Error(
        opt.locale === 'zh' ? '请先在至少一个步骤添加点击点。' : 'Add at least one hotspot for a zoom GIF.',
      )
    const views = moves
      ? zoomViews(opt.delayMs ?? 2200, width * height, moves, frames.length, samples)
      : undefined
    if (!gif) paintHeader(ctx, layout.w, layout.h, opt, frames.length)
    for (const [i, frame] of frames.entries()) {
      const image = await decode(frame, opt, i)
      try {
        opt.signal?.throwIfAborted()
        if ('screen' in layout) {
          if (views && frame.pin) {
            for (const [j, view] of views.entries()) {
              opt.signal?.throwIfAborted()
              paintGif(ctx, layout, opt, image, frame, i, frames.length, view.amount)
              gif!.add(ctx.getImageData(0, 0, width, height), view.ms, j === 0)
              opt.onProgress?.((i + (j + 1) / views.length) / (frames.length + 1))
              // Let cancel clicks and the progress display run during long moves.
              if (j % 2 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
            }
          } else {
            paintGif(ctx, layout, opt, image, frame, i, frames.length)
            gif!.add(ctx.getImageData(0, 0, width, height))
          }
        } else {
          paintCell(ctx, layout.cells[i], opt, image, frame, i)
        }
      } finally {
        // The caller owns the object URL and can still use it in the editor.
        image.removeAttribute('src')
      }
      opt.onProgress?.((i + 1) / (frames.length + 1))
      // Leave time for the cancel button and the progress display.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      opt.signal?.throwIfAborted()
    }
    const result = gif ? gif.finish() : await png(canvas, opt)
    opt.signal?.throwIfAborted()
    opt.onProgress?.(1)
    return { file: result, width, samples: views ? (views.length - 1) / 2 : 0 }
  } finally {
    canvas.width = canvas.height = 0
  }
}

/** Supply already flattened frames. This exporter never loads the source video. */
export async function makeGif(frames: readonly ReelFrame[], options: ReelOptions): Promise<Blob> {
  const { maxGifBytes } = options
  if (maxGifBytes === undefined) return (await render(frames, options, true)).file
  const moves = options.zoom ? frames.filter((f) => f.pin).length : 0
  return fitGif({ ...options, maxGifBytes }, frames.length, moves, ({ width, samples }, onProgress) =>
    render(frames, { ...options, width, onProgress }, true, samples),
  )
}

export async function makeSheet(frames: readonly ReelFrame[], options: ReelOptions): Promise<Blob> {
  return (await render(frames, options, false)).file
}
