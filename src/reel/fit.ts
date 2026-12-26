import type { Locale } from '../types.ts'
import { MIN_SAMPLES } from './zoom.ts'

type Attempt = { width?: number; samples?: number }
type Result = { file: Blob; width: number; samples: number }
type FitOptions = {
  locale: Locale
  width?: number
  maxGifBytes: number
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
}
export class GifSizeError extends RangeError {}

// The GIF size depends on the picture, timing and palette. Measure real
// encodes instead of claiming that a width or frame count guarantees a fit.
function smaller(
  { file, width, samples }: Result,
  limit: number,
  steps: number,
  moves: number,
  last: boolean,
): Attempt {
  const minimum = Math.min(width, 320)
  const target = limit / file.size
  const next = samples
    ? last
      ? MIN_SAMPLES
      : Math.max(MIN_SAMPLES, Math.round(samples * target ** 0.35))
    : 0
  // Keep the final close-up and both wide holds. Fewer intermediate frames
  // help preserve legible text when a zoom sequence is far over budget.
  const density = (steps + 2 * moves * next) / (steps + 2 * moves * samples)
  const factor = Math.min(1, 0.97 * (target / density) ** 0.62)
  if (last || width <= minimum) return { width: minimum, samples: samples ? MIN_SAMPLES : 0 }
  return {
    width: Math.max(minimum, Math.floor(width * factor)),
    samples: next,
  }
}

export async function fitGif(
  opt: FitOptions,
  steps: number,
  moves: number,
  encode: (request: Attempt, progress: (value: number) => void) => Promise<Result>,
): Promise<Blob> {
  const { maxGifBytes: limit, signal, onProgress } = opt
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid GIF size limit.')
  const progress = [0, 0.55, 0.8, 0.94, 1]
  let request: Attempt = { width: opt.width }
  let smallest = Infinity
  for (let i = 0; i < progress.length - 1; i++) {
    signal?.throwIfAborted()
    const result = await encode(request, (f) =>
      onProgress?.(progress[i] + (progress[i + 1] - progress[i]) * f),
    )
    signal?.throwIfAborted()
    const bytes = result.file.size
    if (bytes <= limit) {
      onProgress?.(1)
      return result.file
    }
    smallest = Math.min(smallest, bytes)
    if (result.width <= 320 && result.samples <= MIN_SAMPLES) break
    request = smaller(result, limit, steps, moves, i === progress.length - 3)
  }
  const bytes = (n: number) => n.toLocaleString(opt.locale)
  throw new GifSizeError(
    opt.locale === 'zh'
      ? `动图超过 ${bytes(limit)} 字节的上限。最小的版本为 ${bytes(smallest)} 字节。请提高上限或减少步骤。`
      : `Could not fit the GIF within ${bytes(limit)} bytes. The smallest version was ${bytes(smallest)} bytes. Raise the limit or use fewer steps.`,
  )
}
