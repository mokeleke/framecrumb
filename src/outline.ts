import { MAX_STEPS, type Guide } from './types'

export const NOTE_LIMIT = 2000

// Strip at most one list prefix. Require whitespace after a dot or dash
// so version numbers, filenames and negative values survive a paste.
const marker =
  /^(?:[-+*]\s+|[•●▪]\s*|[0-9０-９]{1,3}[.．]\s+|[0-9０-９一二三四五六七八九十]{1,3}[、）)]\s*|[（(][0-9０-９一二三四五六七八九十]{1,3}[）)]\s*)/u
const checkbox = /^\[[ xX]\]\s+/

export function emptyInstructions(guide: Guide) {
  return new Set(guide.steps.filter((s) => !s.note.trim()).map((s) => s.id))
}

/** Map in guide order, including untimed screenshots. Unchecked rows consume no lines. */
export function planInstructions(guide: Guide, text: string, selected: ReadonlySet<string>, clean = true) {
  const lines: string[] = []
  for (const [raw] of text.matchAll(/[^\r\n\u2028\u2029]+/gu)) {
    const line = raw.trim()
    if (!line) continue
    const stripped = line.replace(marker, '').replace(checkbox, '') || line
    lines.push(clean ? stripped : line)
    // One extra line is enough to flag a paste larger than any guide.
    if (lines.length > MAX_STEPS) break
  }

  const tooLong = lines.findIndex((s) => s.length > NOTE_LIMIT) + 1
  let used = 0,
    changed = 0,
    replaced = 0
  const notes = guide.steps.map((step) =>
    selected.has(step.id) && used < lines.length ? lines[used++] : undefined,
  )
  const steps = guide.steps.map((step, i) => {
    const note = notes[i]
    if (note === undefined || note === step.note) return step
    if (step.note.trim()) replaced++
    changed++
    return { ...step, note }
  })
  const extra = lines.length - used
  return {
    count: lines.length,
    notes,
    tooLong,
    extra,
    changed,
    replaced,
    next: changed && !extra && !tooLong ? { ...guide, steps } : undefined,
  }
}

// A CLI build has no checkboxes or preview. Require a full match and
// fail before rendering if two sources disagree on any instruction.
export function withInstructions(guide: Guide, text: string): Guide {
  const plan = planInstructions(guide, text, new Set(guide.steps.map((s) => s.id)))
  if (plan.count !== guide.steps.length) {
    const count = plan.count > MAX_STEPS ? 'more than ' + MAX_STEPS : String(plan.count)
    throw new Error(
      `--instructions needs one nonblank line per step. Found ${count} for ${guide.steps.length} steps.`,
    )
  }
  if (plan.tooLong) throw new Error(`--instructions item ${plan.tooLong} exceeds ${NOTE_LIMIT} characters.`)
  const conflict = guide.steps.findIndex((s, i) => s.note.trim() && s.note !== plan.notes[i])
  if (conflict !== -1)
    throw new Error(
      `Step ${conflict + 1} already has different instructions. Clear its note or omit --instructions.`,
    )
  return plan.next ?? guide
}
