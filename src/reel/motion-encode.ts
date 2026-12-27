import { GIFEncoder, quantize } from 'gifenc'
import { paletteIndex } from './palette.ts'

// Use one palette for the duration of a camera move. The same shade must
// always map to the same entry, no matter which pixel changed first.
function colors(data: Uint8ClampedArray) {
  const palette = quantize(data, 245, { format: 'rgb444' })
  palette.push(
    [243, 77, 47],
    [239, 72, 36],
    [32, 34, 34],
    [251, 249, 245],
    [207, 57, 30],
    [89, 93, 92],
    [255, 255, 255],
    [0, 0, 0],
    [23, 26, 33],
    [240, 240, 240],
  )
  const index = paletteIndex(palette)
  const transparentIndex = palette.length
  palette.push([0, 0, 0])
  // Skip subvisible fluctuations within a move. Compare with the last
  // displayed color, so many small changes cannot accumulate into a trail.
  const alike = new Uint8Array(256 * 256)
  for (let i = 0; i < transparentIndex; i++)
    for (let j = 0; j < transparentIndex; j++) {
      const a = palette[i],
        b = palette[j]
      if (Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) <= 4)
        alike[(i << 8) | j] = 1
    }
  return { palette, transparentIndex, index, alike }
}

export function motionEncoder(delayMs = 2200) {
  const gif = GIFEncoder()
  let scene: ReturnType<typeof colors> | undefined
  let previous: Uint8Array | undefined
  return {
    add({ data, width, height }: ImageData, hold = delayMs, first = true) {
      if (first || !scene) scene = colors(data)
      const { palette, transparentIndex, index, alike } = scene
      const bytes = new Uint8Array(width * height)
      const last = first ? undefined : previous
      const current = last ?? new Uint8Array(bytes.length)
      for (let i = 0, j = 0; i < bytes.length; i++, j += 4) {
        const pixel = index(data[j], data[j + 1], data[j + 2])
        if (last && alike[(last[i] << 8) | pixel]) bytes[i] = transparentIndex
        else bytes[i] = current[i] = pixel
      }
      gif.writeFrame(bytes, width, height, {
        palette,
        delay: hold,
        repeat: 0,
        dispose: 1,
        transparent: !!last,
        transparentIndex,
      })
      previous = current
    },
    finish() {
      gif.finish()
      scene = undefined
      previous = undefined
      return new Blob([gif.bytesView()], { type: 'image/gif' })
    },
  }
}
