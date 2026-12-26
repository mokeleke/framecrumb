import type { Locale } from '../types'
import { parseCaptions, separator, type Cue } from './parse'

export type CaptionResult = {
  notes: string[]
  cues: number
  unmatched: number
  truncated: number
}

const NOTE_LIMIT = 2000
const EDGE_MS = 12_000
const GAP_MS = 30_000
const ROLL_MS = 250

type Anchor = { time: number; index: number }

function closest(cue: Cue, anchors: Anchor[]) {
  if (!anchors.length || cue.start < anchors[0].time - EDGE_MS || cue.end > anchors.at(-1)!.time + EDGE_MS)
    return
  const midpoint = (cue.start + cue.end) / 2
  let lo = 0,
    hi = anchors.length
  while (lo < hi) {
    const middle = Math.floor((lo + hi) / 2)
    if (anchors[middle].time < midpoint) lo = middle + 1
    else hi = middle
  }
  const left = anchors[lo - 1],
    right = anchors[lo]
  const winner = left && (!right || midpoint - left.time <= right.time - midpoint) ? left : right
  if (Math.abs(winner.time - midpoint) <= GAP_MS) return winner.index
}

const word = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Number}_]/u
function boundary(value: string, i: number) {
  return i <= 0 || i >= value.length || !word.test(value[i - 1]) || !word.test(value[i])
}

// Longest suffix of the old display repeated at the start of a new roll-up
// caption. A prefix table keeps repeated characters linear in the cue size.
function newWords(previous: string, next: string) {
  const n = Math.min(previous.length, next.length)
  if (!n) return next
  const prefix = new Uint32Array(n)
  for (let i = 1, k = 0; i < n; ++i) {
    while (k > 0 && next[k] !== next[i]) k = prefix[k - 1]
    if (next[k] === next[i]) ++k
    prefix[i] = k
  }
  let k = 0
  for (let i = previous.length - n; i < previous.length; ++i) {
    while (k > 0 && next[k] !== previous[i]) k = prefix[k - 1]
    if (next[k] === previous[i]) ++k
  }
  while (k > 0 && (!boundary(previous, previous.length - k) || !boundary(next, k))) k = prefix[k - 1]
  if (k && /[\p{L}\p{N}]/u.test(next.slice(0, k))) return next.slice(k).trimStart()
  return next
}

function clip(text: string) {
  let cut = NOTE_LIMIT - 1
  if (typeof Intl.Segmenter === 'function') {
    cut = new Intl.Segmenter().segment(text).containing(cut)?.index ?? cut
  } else if (/[\ud800-\udbff]/.test(text[cut - 1])) {
    --cut
  }
  return text.slice(0, cut).trimEnd() + '…'
}

/** Return plain-text suggestions aligned with the supplied video timestamps in seconds. */
export function mapCaptions(text: string, times: readonly number[], locale: Locale = 'en'): CaptionResult {
  const anchors: Anchor[] = []
  let previousTime = -1
  for (const [index, time] of times.entries()) {
    const ms = Math.round(time * 1000)
    if (!Number.isFinite(time) || !Number.isSafeInteger(ms) || time < 0 || time < previousTime) {
      throw new RangeError(
        locale === 'zh'
          ? '步骤时间必须为按升序排列的非负秒数。'
          : 'Step times must be non-negative seconds in ascending order.',
      )
    }
    if (anchors.at(-1)?.time !== ms) anchors.push({ time: ms, index })
    previousTime = time
  }
  const cues = parseCaptions(text, locale)
  const notes = Array<string>(times.length).fill('')
  const ended = Array<number>(times.length).fill(0)
  const clipped = new Set<number>()
  const seen = new Map<string, number>()
  let previous: Cue | undefined
  let previousIndex = 0
  let unmatched = 0

  for (const cue of cues) {
    let index = closest(cue, anchors)
    if (index === undefined) {
      ++unmatched
      continue
    }
    const seenUntil = seen.get(cue.text) ?? -Infinity
    seen.set(cue.text, Math.max(cue.end, seenUntil))
    const rolling = previous && cue.start <= previous.end + ROLL_MS
    const value =
      cue.start <= seenUntil + ROLL_MS
        ? ''
        : rolling && previous
          ? newWords(previous.text, cue.text)
          : cue.text
    previous = cue
    if (!value) continue
    // A final punctuation-only update belongs with the phrase it completes.
    if (rolling && /^\p{P}+$/u.test(value)) index = previousIndex
    previousIndex = index
    if (clipped.has(index)) continue
    const next = notes[index] + separator(notes[index], value, cue.start - ended[index] > 1250) + value
    ended[index] = Math.max(ended[index], cue.end)
    if (next.length > NOTE_LIMIT) {
      notes[index] = clip(next)
      clipped.add(index)
    } else {
      notes[index] = next
    }
  }
  return { notes, cues: cues.length, unmatched, truncated: clipped.size }
}
