import { MAX_STEPS } from './types'
import type { Frame, Guide, Locale, Mark, Point, Rect, Step } from './types'

export function bilingual(locale: Locale) {
  return (en: string, zh: string) => (locale === 'zh' ? zh : en)
}

export function clamp(n: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, n))
}

export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

export function clock(seconds: number, tenths = true): string {
  const ticks = Math.max(0, Math.round(seconds * (tenths ? 10 : 1)))
  const s = tenths ? Math.floor(ticks / 10) : ticks
  return (
    [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':') +
    (tenths ? '.' + (ticks % 10) : '')
  )
}

export function formatSize(bytes: number) {
  return bytes > 1024 ** 2
    ? (bytes / 1024 ** 2).toFixed(1) + ' MB'
    : Math.max(1, Math.ceil(bytes / 1024)) + ' KB'
}

export function slug(title: string) {
  const value = title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
  return value && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(value) ? value : 'framecrumb'
}

export function cleanTitle(title: string, locale: Locale) {
  return title.trim() || bilingual(locale)('Untitled guide', '未命名指南')
}

export function stepTitle(step: Pick<Step, 'title'>, i: number, locale: Locale) {
  return step.title.trim() || bilingual(locale)(`Step ${i + 1}`, `第 ${i + 1} 步`)
}

let seq = 0
export function uid() {
  return 'fc_' + (++seq).toString(36)
}

export function createSteps(frames: Frame[], videoId?: string, pins = false): Step[] {
  return frames.slice(0, MAX_STEPS).map(({ caption, ...frame }) => ({
    ...frame,
    id: uid(),
    title: caption || '',
    note: '',
    marks: [],
    pin: pins ? frame.hint : undefined,
    videoId,
  }))
}

export function moveStep(guide: Guide, from: number, to: number): Guide {
  if (from === to || from < 0 || to < 0 || from >= guide.steps.length || to >= guide.steps.length)
    return guide
  const steps = [...guide.steps]
  steps.splice(to, 0, ...steps.splice(from, 1))
  return { ...guide, steps }
}

export function updateStep(guide: Guide, id: string, patch: Partial<Step>) {
  return { ...guide, steps: guide.steps.map((step) => (step.id === id ? { ...step, ...patch } : step)) }
}

export function maskUnion(steps: readonly Step[]) {
  const unique = new Map<string, Rect>()
  for (const step of steps) {
    for (const mask of maskAreas(step)) {
      if (!validMark({ ...mask, kind: 'mask' })) throw new Error('Invalid screenshot mask.')
      unique.set(JSON.stringify(mask), mask)
    }
  }
  return Array.from(unique.values())
}

// Match normalized redactions across a visual comparison. Repaint burned
// masks from saved projects before either the diff or output is resized.
export function coverSequence(steps: Step[]): Step[] {
  const masks = maskUnion(steps).map((r) => ({ ...r, kind: 'mask' as const }))
  if (!masks.length) return steps
  return steps.map((step) => ({
    ...step,
    burned: undefined,
    marks: [...masks, ...step.marks.filter((m) => m.kind !== 'mask')],
  }))
}

export function maskAreas(step: Step): Rect[] {
  return [...(step.burned ?? []), ...step.marks.filter((m) => m.kind === 'mask')].map(({ x, y, w, h }) => ({
    x,
    y,
    w,
    h,
  }))
}

/** Reapply the old mask positions to replacement pixels, including those from a saved project. */
export function replacement(step: Step, frame: Frame, videoId?: string): Partial<Step> {
  const { src, width, height, time, hint } = frame
  const inherited = (step.burned ?? []).map((rect) => ({ ...rect, kind: 'mask' as const }))
  const marks = [...inherited, ...step.marks]
  return { src, width, height, time, hint, videoId, marks, burned: undefined, trace: undefined }
}

export function pointInside(value: unknown): value is Point {
  if (!value || typeof value !== 'object') return false
  const p = value as Point
  return Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
}

export function validMark(value: unknown): value is Mark {
  if (!pointInside(value)) return false
  const m = value as Mark
  if (m.kind === 'arrow') return pointInside(m.end)
  return (
    (m.kind === 'box' || m.kind === 'mask') &&
    Number.isFinite(m.w) &&
    Number.isFinite(m.h) &&
    m.w > 0 &&
    m.h > 0 &&
    m.x + m.w <= 1.000001 &&
    m.y + m.h <= 1.000001
  )
}

export function hitMark(m: Mark, p: Point, aspect: number, tolerance: number) {
  if (m.kind !== 'arrow') return p.x >= m.x && p.y >= m.y && p.x <= m.x + m.w && p.y <= m.y + m.h
  const dx = m.end.x - m.x,
    dy = (m.end.y - m.y) / aspect
  const x = p.x - m.x,
    y = (p.y - m.y) / aspect
  const t = clamp((x * dx + y * dy) / (dx * dx + dy * dy || 1))
  return Math.hypot(x - t * dx, y - t * dy) <= tolerance
}

export function shiftMark(m: Mark, delta: Point): Mark {
  const x2 = m.kind === 'arrow' ? m.end.x : m.x + m.w
  const y2 = m.kind === 'arrow' ? m.end.y : m.y + m.h
  const x = clamp(delta.x, -Math.min(m.x, x2), 1 - Math.max(m.x, x2))
  const y = clamp(delta.y, -Math.min(m.y, y2), 1 - Math.max(m.y, y2))
  return m.kind === 'arrow'
    ? { kind: 'arrow', x: m.x + x, y: m.y + y, end: { x: x2 + x, y: y2 + y } }
    : { ...m, x: m.x + x, y: m.y + y }
}
