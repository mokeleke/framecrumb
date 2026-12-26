import { imageOf } from '../images'
import { MAX_STEPS, type Frame, type Step } from '../types'
import { align, type Match } from './align'
import { compare, describe, GRID_H, GRID_W, type Evidence, type Signature } from './visual'

export type { Match } from './align'

/** Suggest correspondences only. A match never attests to the safety or
 * position of any sensitive content in a new capture. */
export async function matchFrames(
  oldSteps: readonly Step[],
  incoming: readonly Frame[],
  options: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
): Promise<Match[]> {
  const { signal, onProgress } = options
  const progress = (value: number) => {
    signal?.throwIfAborted()
    onProgress?.(value)
    signal?.throwIfAborted()
  }
  progress(0)
  if (oldSteps.length > MAX_STEPS || incoming.length > MAX_STEPS) {
    throw new RangeError(`Compare at most ${MAX_STEPS} steps per guide.`)
  }
  if (!oldSteps.length || !incoming.length) {
    progress(1)
    return align(oldSteps.map(() => []))
  }
  const canvas = document.createElement('canvas')
  canvas.width = GRID_W
  canvas.height = GRID_H
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw new Error('This browser could not create a canvas.')
  ctx.imageSmoothingQuality = 'high'
  const before: Signature[] = [],
    after: Signature[] = []
  const pairs: Evidence[][] = []
  let lastYield = performance.now()
  const checkpoint = async (value: number) => {
    progress(value)
    if (performance.now() - lastYield >= 16) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      signal?.throwIfAborted()
      lastYield = performance.now()
    }
  }
  try {
    // Decode serially. Do not retain full-sized images or create new URLs.
    for (const [group, output] of [
      [oldSteps, before],
      [incoming, after],
    ] as const) {
      for (const [index, frame] of group.entries()) {
        const img = await imageOf(frame.src)
        signal?.throwIfAborted()
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, GRID_W, GRID_H)
        ctx.drawImage(img, 0, 0, GRID_W, GRID_H)
        const pixels = ctx.getImageData(0, 0, GRID_W, GRID_H).data
        const step = output === before ? oldSteps[index] : undefined
        const masks = step ? [...step.marks.filter((m) => m.kind === 'mask'), ...(step.burned ?? [])] : []
        output.push(describe(pixels, img.naturalWidth / img.naturalHeight, masks))
        await checkpoint((0.7 * (before.length + after.length)) / (oldSteps.length + incoming.length))
      }
    }
    for (const step of before) {
      pairs.push(after.map((next) => compare(step, next)))
      await checkpoint(0.7 + (0.29 * pairs.length) / before.length)
    }
    const matches = align(pairs)
    progress(1)
    return matches
  } finally {
    canvas.width = 1
  }
}
