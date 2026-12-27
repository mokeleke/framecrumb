import { GIFEncoder, quantize } from 'gifenc'
import { paletteIndex } from './palette.ts'

/**
 * Preserve unchanged pixels across small edits. Disposal 1 keeps the
 * previous image underneath the transparent parts of a delta. Redraw a
 * scene change using a single palette to avoid seams between slides.
 */
export function encoder(delayMs?: number) {
  const gif = GIFEncoder()
  const delay = delayMs && Number.isFinite(delayMs) ? Math.max(100, Math.min(60000, delayMs)) : 2200
  let previous: Uint32Array | undefined
  return {
    add({ data, width, height }: ImageData) {
      const current = new Uint32Array(data.buffer)
      const last = previous
      let changed = current.length
      if (last) {
        for (let i = 0; i < current.length; i++) if (last[i] === current[i]) changed--
      }
      const sparse = last && changed < current.length / 2
      let rgba: Uint8ClampedArray | Uint8Array = data
      if (sparse) {
        const delta = new Uint32Array(changed)
        for (let i = 0, j = 0; i < current.length; i++) {
          if (last[i] !== current[i]) delta[j++] = current[i]
        }
        rgba = new Uint8Array(delta.buffer)
      }

      // Pairwise quantization is quadratic in occupied bins. rgb444 bounds
      // it at 4096 bins even for photographs. Reserve the UI inks separately.
      const palette = changed ? quantize(rgba, 248, { format: 'rgb444' }) : []
      palette.push(
        [243, 77, 47],
        [32, 34, 34],
        [251, 249, 245],
        [207, 57, 30],
        [89, 93, 92],
        [255, 255, 255],
        [0, 0, 0],
      )
      const color = paletteIndex(palette)
      const index = new Uint8Array(current.length)
      const transparentIndex = palette.length
      if (sparse) palette.push([0, 0, 0])
      for (let i = 0, j = 0; i < current.length; i++, j += 4) {
        index[i] =
          sparse && last[i] === current[i] ? transparentIndex : color(data[j], data[j + 1], data[j + 2])
      }
      gif.writeFrame(index, width, height, {
        palette,
        delay,
        repeat: 0,
        dispose: 1,
        transparent: !!sparse,
        transparentIndex,
      })
      previous = current
    },
    finish() {
      gif.finish()
      previous = undefined
      return new Blob([gif.bytesView()], { type: 'image/gif' })
    },
  }
}
