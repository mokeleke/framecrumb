import { mapCaptions } from '../captions'
import { generate, type Output } from '../exports'
import { openProject, readData, still } from '../images'
import { detectVideo, frameAt } from '../media'
import { cleanTitle, createSteps } from '../model'
import { importTrace } from '../trace'
import type { Detail, Frame, Guide, Locale } from '../types'
import { applyRecipe, template, validateRecipe, type InputKind } from './recipe'

type Settings = {
  locale: Locale
  detail: Detail
  maxSteps: number
  hidePins: boolean
  hideTimes: boolean
  credit: boolean
  title?: string
  width?: number
  delayMs?: number
}

let guide: Guide
let settings: Settings
let output: Blob

export async function prepare(
  kind: InputKind,
  { captions: track, ...options }: Settings & { captions?: string },
  config: unknown,
) {
  const files = Array.from(document.querySelector('input')!.files!)
  const recipe = validateRecipe(config, kind, options.maxSteps)
  let original: Guide
  let review: string | undefined
  if (kind === 'project') {
    original = await openProject(files[0])
  } else {
    const frames: Frame[] = []
    if (kind === 'trace') {
      frames.push(
        ...(await importTrace(files[0], {
          ...options,
          locale: recipe.trace?.locale ?? options.locale,
          onReview: (message) => {
            review = message
          },
        })),
      )
    } else if (kind === 'images') {
      for (const file of files) frames.push(await still(file))
    } else if (recipe.steps?.[0].at !== undefined) {
      for (const step of recipe.steps) {
        const frame = await frameAt(files[0], step.at!)
        if (frame.time === null || Math.abs(frame.time - step.at!) > 0.001)
          throw new Error('Step ' + (frames.length + 1) + ' starts beyond the end of the video.')
        frames.push(frame)
      }
    } else {
      frames.push(...(await detectVideo(files[0], options)).frames)
    }
    original = {
      title: '',
      steps: createSteps(frames, kind === 'video' ? 'clip' : undefined, kind === 'trace'),
    }
  }
  if (!original.steps.length || original.steps.length > options.maxSteps)
    throw new Error('Choose between 1 and ' + options.maxSteps + ' steps.')
  let captions
  if (track !== undefined) {
    const times = original.steps.map((step) => step.time!)
    const { notes, unmatched, truncated } = mapCaptions(track, times, options.locale)
    if (!notes.some(Boolean))
      throw new Error('No captions matched the selected video frames. Check the subtitle timings.')
    let applied = 0,
      overridden = 0
    for (const [index, note] of notes.entries()) {
      if (!note) continue
      if (recipe.steps?.[index]?.note !== undefined) overridden++
      else {
        original.steps[index].note = note
        applied++
      }
    }
    captions = { applied, overridden, unmatched, truncated }
  }
  guide = applyRecipe(original, recipe, options.title, options.hidePins)
  guide.title = cleanTitle(guide.title, options.locale)
  settings = options
  const result = {
    count: guide.steps.length,
    config: template(original, guide, kind, recipe),
    captions,
    review,
  }
  // Recorded test timings vary between CI runs. Keep cut points in the editing
  // template even when they are hidden in the published guide.
  if (options.hideTimes) guide.steps = guide.steps.map((step) => ({ ...step, time: null }))
  return result
}

export async function render(type: Output) {
  output = (await generate(guide, type, settings)).file
  if (!output.size || output.size > 256 * 1024 * 1024)
    throw new Error('Output is empty or larger than 256 MiB.')
  return output.size
}

// Keep large artifacts off Playwright's JSON transport in one bounded chunk at a time.
export async function chunk(start: number, size: number) {
  const encoded = await readData(output.slice(start, start + size))
  return encoded.slice(encoded.indexOf(',') + 1)
}
