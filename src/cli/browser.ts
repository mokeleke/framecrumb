import { mapCaptions } from '../captions'
import { generate, type Output } from '../exports'
import { openProject, readData, still } from '../images'
import { detectVideo, frameAt, inspectFlash, inspectMoment, locateFlashes } from '../media'
import type { Moment } from '../media/moment'
import { makeStrip } from '../moment/strip'
import { areaName } from '../moment/timeline'
import { cleanTitle, createSteps } from '../model'
import { withInstructions } from '../outline'
import { compareAssets, compareGuides, type AssetState } from '../review/compare'
import { reviewDocument } from '../review/document'
import { reviewSheet } from '../review/sheet'
import type { ReviewReport } from '../review/types'
import { importTrace } from '../trace'
import type { Detail, Frame, Guide, Locale } from '../types'
import { applyRecipe, template, validateRecipe, type InputKind } from './recipe'

type Settings = {
  moment?: Moment
  flashIndex?: number
  preciseTimes?: boolean
  locale: Locale
  detail: Detail
  maxSteps: number
  hidePins: boolean
  hideTimes: boolean
  credit: boolean
  title?: string
  width?: number
  delayMs?: number
  zoom?: boolean
  zoomChanges?: boolean
  maxGifBytes?: number
}

let guide: Guide
let settings: Settings
let output: Blob
let baseline: Guide | undefined
let report: ReviewReport | undefined

export async function prepare(
  kind: InputKind,
  { captions: track, instructions, ...options }: Settings & { captions?: string; instructions?: string },
  config: unknown,
) {
  const files = Array.from(document.querySelector('input')!.files!)
  const recipe = validateRecipe(config, kind, options.maxSteps)
  if (options.flashIndex && recipe.steps?.[0]?.at !== undefined)
    throw new Error('Remove --find-flash to use the explicit timestamps from your config.')
  if (options.moment && recipe.steps?.[0]?.at !== undefined)
    throw new Error('Use --moment to pick frames or a config with explicit timestamps, not both.')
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
    } else if (options.flashIndex) {
      const { flashes, interval } = await locateFlashes(files[0])
      const event = flashes[options.flashIndex - 1]
      const every = 'Sample spacing about ' + Math.round(interval * 1000) + ' ms.'
      if (!flashes.length)
        throw new Error(
          'No clear return to an earlier state found. ' + every + ' Try --moment near the change.',
        )
      if (!event)
        throw new Error(
          flashes.length === 1
            ? 'Only 1 possible flash found. Use --flash-index 1.'
            : 'Only ' + flashes.length + ' possible flashes found. Choose a lower --flash-index.',
        )
      frames.push(...(await inspectFlash(files[0], event)))
      const times = flashes.map((f) => f.at.toFixed(3) + 's (' + areaName(f.spot, 'en') + ')').join(', ')
      review =
        'Possible flashes by rank: ' +
        times +
        '. Selected #' +
        options.flashIndex +
        '. ' +
        every +
        ' Check all three frames.' +
        (flashes.length > 1 ? ' Use --flash-index to choose another.' : '')
    } else if (options.moment) {
      const brief = await inspectMoment(files[0], { ...options.moment, maxSteps: options.maxSteps })
      frames.push(...brief.frames)
      if (!brief.changed)
        review = 'No distinct change found in this interval. Check the sampled frames or move --moment.'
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
  if (instructions !== undefined) guide = withInstructions(guide, instructions)
  if ((options.moment || options.flashIndex) && !guide.title.trim())
    guide.title = options.locale === 'zh' ? '画面变化记录' : 'Screen sequence'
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

export function keepBaseline() {
  baseline = guide
}

export async function review(check?: { states: AssetState[]; documentChanged: boolean; extraFiles: number }) {
  if (check) {
    const files = Array.from(document.querySelector('input')!.files!)
    report = await compareAssets(guide, check.states, files, check.documentChanged, settings)
    if (check.extraFiles) report.extraFiles = check.extraFiles
  } else {
    if (!baseline) throw new Error('Expected a baseline guide.')
    report = await compareGuides(baseline, guide, settings)
    baseline = undefined
  }
  return {
    changed: report.items.length,
    unchanged: report.unchangedCount,
    documentChanged: report.documentChanged,
  }
}

export async function render(type: Output | 'review-html' | 'review-png' | 'strip') {
  let closeups: number | undefined
  if (type === 'strip') output = await makeStrip(guide, settings)
  else if (type === 'review-html' || type === 'review-png') {
    if (!report) throw new Error('Prepare a review before exporting it.')
    output =
      type === 'review-html'
        ? new Blob([reviewDocument(report)], { type: 'text/html;charset=utf-8' })
        : await reviewSheet(report)
  } else {
    const result = await generate(guide, type, settings)
    output = result.file
    closeups = result.closeups
  }
  if (!output.size || output.size > 256 * 1024 * 1024)
    throw new Error('Output is empty or larger than 256 MiB.')
  return { size: output.size, closeups }
}

// Keep large artifacts off Playwright's JSON transport in one bounded chunk at a time.
export async function chunk(start: number, size: number) {
  const encoded = await readData(output.slice(start, start + size))
  return encoded.slice(encoded.indexOf(',') + 1)
}
