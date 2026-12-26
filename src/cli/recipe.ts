import { pointInside, validMark } from '../model'
import { MAX_STEPS, type Guide, type Locale, type Mark, type Point } from '../types'

export type InputKind = 'trace' | 'video' | 'images' | 'project'
type StepCopy = {
  from?: number
  at?: number
  expect?: string
  title?: string
  note?: string
  pin?: Point | null
  marks?: Mark[]
}
export type Recipe = {
  version?: 1
  title?: string
  marks?: Mark[]
  steps?: StepCopy[]
  trace?: { length: number; locale: Locale }
}

function record(value: unknown, fields: string[], path: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(path + ' must be an object.')
  if (Object.keys(value).some((key) => !fields.includes(key)))
    throw new Error('Unknown field in ' + path + '. Allowed fields are ' + fields.join(', ') + '.')
}

function text(value: unknown, max: number, path: string) {
  if (value !== undefined && (typeof value !== 'string' || value.length > max))
    throw new Error(path + ' must be a string of at most ' + max + ' characters.')
}

function marks(value: unknown, path: string) {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length > 128)
    throw new Error(path + ' must be an array of up to 128 marks.')
  for (const [index, item] of value.entries()) {
    const field = path + '[' + index + ']'
    if (!validMark(item))
      throw new Error(field + ' needs a valid mask, box or arrow with coordinates in [0,1].')
    if (item.kind === 'arrow') {
      record(item, ['kind', 'x', 'y', 'end'], field)
      record(item.end, ['x', 'y'], field + '.end')
    } else record(item, ['kind', 'x', 'y', 'w', 'h'], field)
  }
}

export function validateRecipe(value: unknown, kind: InputKind, maxSteps: number): Recipe {
  record(value, ['version', 'title', 'marks', 'steps', 'trace'], 'config')
  if (value.version !== undefined && value.version !== 1)
    throw new Error('Unsupported config version. Expected 1.')
  text(value.title, 140, 'title')
  marks(value.marks, 'marks')
  let count = 0
  if (value.trace !== undefined) {
    if (kind !== 'trace') throw new Error('This config requires a Playwright trace.')
    record(value.trace, ['length', 'locale'], 'trace')
    const { length, locale } = value.trace
    if (
      typeof length !== 'number' ||
      !Number.isInteger(length) ||
      length < 1 ||
      length > maxSteps ||
      !Array.isArray(value.steps)
    )
      throw new Error('A trace config needs steps and a valid original trace length.')
    if (locale !== 'en' && locale !== 'zh') throw new Error('trace.locale must be en or zh.')
    count = length
  }
  if (value.steps === undefined) return value as Recipe
  if (
    !Array.isArray(value.steps) ||
    !value.steps.length ||
    value.steps.length > Math.min(MAX_STEPS, maxSteps)
  )
    throw new Error('config.steps must contain between 1 and ' + maxSteps + ' steps.')
  const timed = value.steps.some((step) => step?.at !== undefined)
  if (timed && kind !== 'video') throw new Error('Only a video can use explicit "at" timestamps.')
  let last = -1
  for (const [index, step] of value.steps.entries()) {
    const path = 'steps[' + index + ']'
    record(step, ['at', 'from', 'expect', 'title', 'note', 'pin', 'marks'], path)
    if (count || step.from !== undefined) {
      if (
        !count ||
        typeof step.from !== 'number' ||
        !Number.isInteger(step.from) ||
        step.from < 1 ||
        step.from > count
      )
        throw new Error(path + '.from must identify a step in the original trace, starting at 1.')
    }
    if (timed) {
      if (typeof step.at !== 'number' || !Number.isFinite(step.at) || step.at < 0 || step.at <= last)
        throw new Error('Give every video step an increasing, non-negative "at" time in seconds.')
      last = step.at
    }
    text(step.expect, 140, path + '.expect')
    text(step.title, 140, path + '.title')
    text(step.note, 2000, path + '.note')
    if (step.pin !== undefined && step.pin !== null) {
      record(step.pin, ['x', 'y'], path + '.pin')
      if (!pointInside(step.pin)) throw new Error(path + '.pin must use coordinates in [0,1].')
    }
    marks(step.marks, path + '.marks')
  }
  return value as Recipe
}

export function applyRecipe(guide: Guide, recipe: Recipe, title?: string, hidePins = false): Guide {
  const sourceCount = recipe.trace?.length ?? recipe.steps?.length
  if (sourceCount !== undefined && sourceCount !== guide.steps.length)
    throw new Error(
      'Config has ' +
        sourceCount +
        ' steps but the input produced ' +
        guide.steps.length +
        '. Review the recording or regenerate the config.',
    )
  const selection = recipe.trace ? recipe.steps!.map((copy) => guide.steps[copy.from! - 1]) : guide.steps
  return {
    title: title ?? recipe.title ?? guide.title,
    steps: selection.map((step, index) => {
      const copy = recipe.steps?.[index]
      if (copy?.expect !== undefined && copy.expect !== step.title)
        throw new Error('Step ' + (index + 1) + ' changed. Review its action before updating the config.')
      const marks = [...(recipe.marks ?? []), ...(copy?.marks ?? step.marks)]
      if (marks.length + (step.burned?.length ?? 0) > 128)
        throw new Error('Step ' + (index + 1) + ' exceeds 128 marks.')
      return {
        ...step,
        title: copy?.title ?? step.title,
        note: copy?.note ?? step.note,
        marks,
        pin: hidePins || copy?.pin === null ? undefined : (copy?.pin ?? step.pin),
      }
    }),
  }
}

// Leave automatic trace pins dynamic. CI should follow a moved control unless
// an editor explicitly fixed its location or removed it in the sidecar.
export function template(original: Guide, edited: Guide, kind: InputKind, recipe: Recipe): Recipe {
  return {
    version: 1,
    title: edited.title,
    marks: recipe.marks,
    trace: recipe.trace,
    steps: edited.steps.map((step, index) => ({
      from: recipe.steps?.[index]?.from,
      at: kind === 'video' ? (step.time ?? undefined) : undefined,
      expect:
        kind === 'trace' ? original.steps[(recipe.steps?.[index]?.from ?? index + 1) - 1].title : undefined,
      title: step.title,
      note: step.note,
      pin: recipe.steps?.[index]?.pin,
      marks: recipe.steps?.[index]?.marks,
    })),
  }
}
