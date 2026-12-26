// gifenc 1.0.3 omits its TypeScript declarations from the npm tarball.
declare module 'gifenc' {
  type Pixels = Uint8Array | Uint8ClampedArray
  type Palette = number[][]
  export function quantize(pixels: Pixels, colors: number, options: { format: 'rgb444' }): Palette
  export function applyPalette(pixels: Pixels, palette: Palette): Uint8Array
  export function GIFEncoder(): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: {
        palette: Palette
        delay: number
        repeat: number
        dispose: number
        transparent: boolean
        transparentIndex: number
      },
    ): void
    finish(): void
    bytesView(): Uint8Array<ArrayBuffer>
  }
}
