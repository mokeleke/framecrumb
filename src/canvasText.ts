// Bound measurements even for a pasted log. Truncate at a grapheme boundary
// so emoji, combining marks and the adjacent change labels remain intact.
export function fit(ctx: CanvasRenderingContext2D, raw: string, width: number) {
  const text = raw.slice(0, 1024).replace(/\s+/g, ' ').trim()
  if (ctx.measureText(text).width <= width) return text
  const parts =
    typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)
      : Array.from(text)
  let lo = 0,
    hi = parts.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(parts.slice(0, mid).join('') + '…').width <= width) lo = mid
    else hi = mid - 1
  }
  return parts.slice(0, lo).join('').trimEnd() + '…'
}
