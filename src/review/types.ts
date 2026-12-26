import type { Locale, Rect } from '../types'

// A report never includes original inputs. Both sides are flattened, bounded
// raster copies. The same redactions apply on each side of a pair.
export type ReviewShot = {
  index: number // one-based position in the corresponding version
  width: number
  height: number
  src: string // a generated data:image/webp;base64 or data:image/png;base64 URL
}

export type ReviewReason =
  | 'visual' // coarse change regions were found
  | 'size' // dimensions changed
  | 'instructions' // changed title or note
  | 'annotations' // changed pin, marks or redactions
  | 'bytes' // --check found different bytes without a clear visual change
  | 'added'
  | 'removed'

export type ReviewItem = {
  title: string // current step title or generic localized step label
  before?: ReviewShot
  after?: ReviewShot
  reasons: ReviewReason[]
  regions: Rect[] // normalized boxes on the after image, may be empty
  masked: boolean
}

export type ReviewReport = {
  title: string
  locale: Locale
  credit: boolean
  beforeCount: number
  afterCount: number
  unchangedCount: number
  items: ReviewItem[] // only steps worth reviewing
  documentChanged: boolean // title or Markdown changed outside the image diff
  extraFiles?: number // stale siblings deliberately excluded from a Markdown check
  sharedMasks?: boolean // unequal sequences without a trusted step mapping
}
