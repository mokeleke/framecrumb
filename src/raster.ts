export type RasterSize = { width: number; height: number; type: 'image/png' | 'image/jpeg' | 'image/webp' }

/** Parse only enough of the raster header to bound decoder allocations. Browsers
 * still verify and decode the data, including any declared EXIF orientation. */
export function rasterSize(bytes: Uint8Array): RasterSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const length = bytes.byteLength
  if (
    length >= 33 &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(8) === 13 &&
    view.getUint32(12) === 0x49484452
  ) {
    return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) }
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let i = 2
    while (i + 8 < length && bytes[i] === 255) {
      while (bytes[i] === 255) i++
      const marker = bytes[i++]
      if (i + 7 > length || marker === 0xda || marker === 0xd9) break
      if ((marker >= 0xd0 && marker <= 0xd7) || marker === 1) continue
      const size = view.getUint16(i)
      if (size < 2 || i + size > length) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && size >= 8)
        return { type: 'image/jpeg', width: view.getUint16(i + 5), height: view.getUint16(i + 3) }
      i += size
    }
    return
  }
  if (length >= 25 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    const chunk = view.getUint32(12)
    if (chunk === 0x5650384c && bytes[20] === 0x2f) {
      const dimensions = view.getUint32(21, true)
      return {
        type: 'image/webp',
        width: 1 + (dimensions & 0x3fff),
        height: 1 + ((dimensions >>> 14) & 0x3fff),
      }
    }
    if (length < 30) return
    if (chunk === 0x56503858) {
      const read24 = (offset: number) => view.getUint16(offset, true) + (bytes[offset + 2] << 16)
      return { type: 'image/webp', width: 1 + read24(24), height: 1 + read24(27) }
    }
    if (chunk === 0x56503820 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a)
      return {
        type: 'image/webp',
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      }
  }
}

export function checkRaster(bytes: Uint8Array) {
  const info = rasterSize(bytes)
  if (!info) throw new Error('Please choose a PNG, JPG or WebP image.')
  const { width: w, height: h } = info
  if (!w || !h || w * h > 64e6 || Math.max(w, h) > 32000 || Math.max(w / h, h / w) > 30)
    throw new Error('This image is too large or too long. Try cropping it first.')
  return info
}
