// A cache keyed only by RGB565 can let the first tinted pixel decide the
// color of every white pixel in that bin. Use fixed representatives and a
// separate grayscale ramp so a later GIF delta leaves no tinted outline.
export function paletteIndex(palette: number[][]) {
  const count = palette.length
  const cache = new Uint16Array(65536 + 256)
  return function index(r: number, g: number, b: number) {
    // Keep small compression variations on white, neutral UI surfaces from
    // turning into large tinted blocks across a transition.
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
    for (let i = 0; i < count; i++) {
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
}
