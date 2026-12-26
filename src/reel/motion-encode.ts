import { GIFEncoder, quantize } from 'gifenc'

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
  const transparentIndex = palette.length
  palette.push([0, 0, 0])
  const cache = new Uint16Array(65536 + 256)
  function index(r: number, g: number, b: number) {
    // Keep small compression variations on white, neutral UI surfaces from
    // turning into large tinted blocks during a pan.
    const gray = Math.max(r, g, b) - Math.min(r, g, b) <= 3
    const key = gray ? 65536 + ((r + g + g + b + 2) >> 2) : ((r & 248) << 8) | ((g & 252) << 3) | (b >> 3)
    if (cache[key]) return cache[key] - 1
    if (gray) {
      r = g = b = key - 65536
    } else {
      r = (r & 248) + 4
      g = (g & 252) + 2
      b = (b & 248) + 4
    }
    let best = Infinity,
      chosen = 0
    for (let i = 0; i < transparentIndex; i++) {
      const c = palette[i]
      const dr = c[0] - r,
        dg = c[1] - g,
        db = c[2] - b
      const distance = dr * dr + dg * dg + db * db
      if (distance < best) {
        best = distance
        chosen = i
      }
    }
    cache[key] = chosen + 1
    return chosen
  }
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
