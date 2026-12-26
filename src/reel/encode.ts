import { applyPalette, GIFEncoder, quantize } from 'gifenc'

/**
 * Preserve exact, unchanged pixels between slides. In particular, a static
 * screenshot doesn't get re-quantized with slightly different colours each
 * time the caption changes. Disposal 1 keeps the previous image underneath.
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
      const sparse = last && changed < current.length * 0.7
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
      const mapped = applyPalette(rgba, palette)
      const index = sparse ? new Uint8Array(current.length) : mapped
      const transparentIndex = palette.length
      if (last) {
        palette.push([0, 0, 0])
        for (let i = 0, j = 0; i < current.length; i++) {
          if (last[i] === current[i]) index[i] = transparentIndex
          else if (sparse) index[i] = mapped[j++]
        }
      }
      gif.writeFrame(index, width, height, {
        palette,
        delay,
        repeat: 0,
        dispose: 1,
        transparent: !!last,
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
