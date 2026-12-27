export type Locale = 'en' | 'zh'
export type Point = { x: number; y: number }
export type Rect = Point & { w: number; h: number }
export type Frame = {
  src: string
  width: number
  height: number
  /** Seconds from the start, or null for a still image. */
  time: number | null
  hint?: Point
  caption?: string
}

export type Mark =
  (Rect & { kind: 'mask' }) | (Rect & { kind: 'box' }) | (Point & { kind: 'arrow'; end: Point })

export type Step = Frame & {
  id: string
  title: string
  note: string
  pin?: Point
  marks: Mark[]
  /** Coordinates only. The corresponding pixels have already been removed. */
  burned?: Rect[]
  videoId?: string
  /** In-memory provenance for a reusable CLI config. Never a locator or trace payload. */
  trace?: { id: string; position: number; length: number; action: string; locale: Locale }
}

export type Guide = {
  title: string
  steps: Step[]
}

export type Detail = 'few' | 'balanced' | 'more'
export type Tool = 'select' | 'pin' | 'box' | 'arrow' | 'mask'
export const MAX_STEPS = 48
export const REPOSITORY = 'https://github.com/mokeleke/framecrumb'
export const VERSION = '1.10.0'
