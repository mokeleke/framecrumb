import { bake, canvasOf, imageOf, readData } from '../images'
import { bilingual, maskAreas, stepTitle, validMark } from '../model'
import { checkRaster } from '../raster'
import { matchFrames } from '../refresh'
import { compareChanges } from '../refresh/diff'
import { MAX_STEPS, type Guide, type Locale, type Rect, type Step } from '../types'
import type { ReviewItem, ReviewReason, ReviewReport, ReviewShot } from './types'

export type ReviewOptions = {
  locale: Locale
  credit: boolean
  // The editor preserves original IDs across a refresh, including insertions.
  // Independent imports (CLI) can never assume this correspondence.
  byStepId?: boolean
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
}

type Side = { step: Step; index: number }
type Pair = { before?: Side; after?: Side }

function union(steps: Step[]) {
  const unique = new Map<string, Rect>()
  for (const step of steps) {
    for (const mask of maskAreas(step)) {
      if (!validMark({ ...mask, kind: 'mask' })) throw new Error('Invalid screenshot mask.')
      unique.set(JSON.stringify(mask), mask)
    }
  }
  return Array.from(unique.values())
}

function annotations(step: Step) {
  const shapes = step.marks
    .filter((m) => m.kind !== 'mask')
    .map((m) => (m.kind === 'arrow' ? [m.kind, m.x, m.y, m.end.x, m.end.y] : [m.kind, m.x, m.y, m.w, m.h]))
  return JSON.stringify([step.pin && [step.pin.x, step.pin.y], shapes, maskAreas(step)])
}

// Flatten redactions at original resolution, before any resizing, compression,
// or label placement. A report never carries a reference to the source raster.
async function flatten({ step, index }: Side, masks: Rect[]): Promise<Step> {
  const covered: Step = {
    ...step,
    burned: masks,
    marks: [
      ...masks.map((area) => ({ ...area, kind: 'mask' as const })),
      ...step.marks.filter((m) => m.kind !== 'mask'),
    ],
  }
  const src = await bake(covered, index, 'numbered', true)
  return { ...covered, src, pin: undefined, marks: [] }
}

async function picture(step: Step, index: number, budget: number): Promise<ReviewShot> {
  const image = await imageOf(step.src)
  const edge = Math.max(step.width, step.height)
  let scale = Math.min(1, 1600 / edge)
  // Bound the combined data URLs even for dozens of high-entropy captures.
  for (let i = 0; i < 10; ++i) {
    const ctx = canvasOf(step.width * scale, step.height * scale)
    try {
      const { width, height } = ctx.canvas
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, width, height)
      const src = ctx.canvas.toDataURL('image/webp', 0.96)
      if (!/^data:image\/(webp|png);base64,/.test(src)) throw new Error('Could not render a review image.')
      if (src.length <= budget) return { src, width, height, index }
      scale *= Math.min(0.85, Math.sqrt(budget / src.length) * 0.95)
    } finally {
      ctx.canvas.width = 1
    }
  }
  throw new Error('Too much image data for a single review. Compare fewer steps.')
}

function titleFor(guide: Guide, locale: Locale) {
  const t = bilingual(locale)
  return !guide.title.trim() || guide.title === t('Untitled guide', '未命名指南')
    ? t('Screenshot changes', '截图变更')
    : guide.title
}

async function reviewPair(
  { before, after }: Pair,
  options: ReviewOptions,
  budget: number,
  checkedFile = false,
  sharedMasks?: Rect[],
): Promise<ReviewItem | undefined> {
  const { signal, locale } = options
  const a = before?.step,
    b = after?.step
  if (!before && !after) throw new Error('A review pair needs at least one screenshot.')
  const heading = stepTitle({ title: b?.title ?? '' }, (after?.index ?? before!.index) - 1, locale)
  const masks = sharedMasks ?? union([...(a ? [a] : []), ...(b ? [b] : [])])
  const reasons: ReviewReason[] = []
  let regions: Rect[] = []
  if (!a) reasons.push('added')
  else if (!b) reasons.push('removed')
  else {
    if (a.width !== b.width || a.height !== b.height) reasons.push('size')
    if (!checkedFile) {
      if (a.title !== b.title || a.note !== b.note) reasons.push('instructions')
      if (annotations(a) !== annotations(b)) reasons.push('annotations')
    }
  }
  signal?.throwIfAborted()
  // Compare unnumbered pixels for two source guides. A new step may move a
  // numbered pin without changing the UI. A checked Markdown PNG, however,
  // already contains its annotations, so use the published layers on both.
  const printed = checkedFile && after ? await flatten(after, masks) : undefined
  const next = printed ?? b
  if (a && next && a.src !== next.src) {
    const result = await compareChanges(
      { ...a, marks: [], burned: masks },
      { ...next, marks: [], burned: [] },
      signal,
    )
    if (result.status === 'error') throw new Error('Could not compare a review screenshot.')
    if (result.status === 'ready') {
      regions = result.regions
      reasons.unshift('visual')
    }
  }
  if (!reasons.length && checkedFile) reasons.push('bytes')
  if (!reasons.length) return
  signal?.throwIfAborted()
  const left = before && (await flatten(before, masks))
  signal?.throwIfAborted()
  const right = printed ?? (after && (await flatten(after, masks)))
  signal?.throwIfAborted()
  return {
    title: heading,
    reasons,
    regions,
    masked: masks.length > 0,
    before: left && (await picture(left, before!.index, budget)),
    after: right && (await picture(right, after!.index, budget)),
  }
}

// Anchor unequal sequences on unambiguous matches. Fill the gaps in order so
// that a redesigned screen still appears next to its predecessor.
export function pairOrder(before: number, after: number, anchors: [number, number][]) {
  let a = 0,
    b = 0
  const order: [number | undefined, number | undefined][] = []
  for (const [left, right] of [...anchors, [before, after]]) {
    if (left < a || right < b || left > before || right > after) throw new Error('Invalid review order.')
    while (a < left || b < right) order.push([a < left ? a++ : undefined, b < right ? b++ : undefined])
    if (a < before && b < after) order.push([a++, b++])
  }
  return order
}

function base(beforeCount: number, after: Guide, documentChanged: boolean, opt: ReviewOptions): ReviewReport {
  if (beforeCount > MAX_STEPS || !after.steps.length || after.steps.length > MAX_STEPS)
    throw new Error('Compare up to ' + MAX_STEPS + ' steps on each side.')
  return {
    title: titleFor(after, opt.locale),
    locale: opt.locale,
    credit: opt.credit,
    beforeCount,
    afterCount: after.steps.length,
    unchangedCount: 0,
    items: [],
    documentChanged,
  }
}

export async function compareGuides(before: Guide, after: Guide, opt: ReviewOptions): Promise<ReviewReport> {
  const left = before.steps,
    right = after.steps
  const report = base(left.length, after, before.title !== after.title, opt)
  const anchors: [number, number][] = []
  opt.signal?.throwIfAborted()
  // When the sequence length changes, a missing partner can also mean that a
  // mask no longer has an obvious partner. Cover every marked location on all
  // sides in that case. Do not let hidden pixels influence automatic matches.
  const masks = !opt.byStepId && left.length !== right.length ? union([...left, ...right]) : undefined
  if (masks?.length) report.sharedMasks = true
  if (opt.byStepId) {
    const positions = new Map(right.map((s, i) => [s.id, i]))
    for (const [i, step] of left.entries()) {
      const j = positions.get(step.id)
      if (j === undefined || positions.size !== right.length) throw new Error('Missing refresh step.')
      anchors.push([i, j])
    }
  } else if (masks && !masks.length) {
    const matches = await matchFrames(left, right, { signal: opt.signal })
    for (const match of matches)
      if (match.next !== null && match.confidence === 'high') anchors.push([match.previous, match.next])
  }
  const order = pairOrder(left.length, right.length, anchors)
  const budget = Math.floor((32 * 1024 * 1024) / (left.length + right.length))
  for (const [i, [a, b]] of order.entries()) {
    const pair = {
      before: a === undefined ? undefined : { step: left[a], index: a + 1 },
      after: b === undefined ? undefined : { step: right[b], index: b + 1 },
    }
    const item = await reviewPair(pair, opt, budget, false, masks)
    if (item) report.items.push(item)
    else report.unchangedCount++
    opt.onProgress?.((i + 1) / order.length)
    opt.signal?.throwIfAborted()
  }
  return report
}

export type AssetState = 'same' | 'changed' | 'missing'

// Only the local PNGs expected by this invocation can become old screenshots.
// Markdown, stale siblings and file metadata never become report content.
async function priorImage(file: File): Promise<Step> {
  if (!file || file.size > 32 * 1024 * 1024) throw new Error('Expected a baseline PNG smaller than 32 MiB.')
  const { width, height, type } = checkRaster(new Uint8Array(await file.slice(0, 33).arrayBuffer()))
  if (type !== 'image/png' || width * height > 16e6 || Math.max(width, height) > 8192)
    throw new Error('Expected a bounded PNG screenshot from the previous guide.')
  const src = await readData(file.slice(0, file.size, type))
  return { width, height, src, id: '', time: null, title: '', note: '', marks: [] }
}

export async function compareAssets(
  after: Guide,
  states: AssetState[],
  files: File[],
  documentChanged: boolean,
  opt: ReviewOptions,
): Promise<ReviewReport> {
  if (states.length !== after.steps.length || states.filter((s) => s === 'changed').length !== files.length)
    throw new Error('The baseline screenshots do not match the checked guide.')
  const report = base(states.filter((s) => s !== 'missing').length, after, documentChanged, opt)
  report.unchangedCount = states.filter((s) => s === 'same').length
  const budget = Math.floor((32 * 1024 * 1024) / Math.max(1, 2 * (states.length - report.unchangedCount)))
  let next = 0
  for (const [i, state] of states.entries()) {
    if (state === 'same') continue
    opt.signal?.throwIfAborted()
    const item = await reviewPair(
      {
        before: state === 'changed' ? { step: await priorImage(files[next++]), index: i + 1 } : undefined,
        after: { step: after.steps[i], index: i + 1 },
      },
      opt,
      budget,
      true,
    )
    if (item) report.items.push(item)
  }
  return report
}
