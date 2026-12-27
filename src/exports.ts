import { strToU8, zipSync } from 'fflate'
import { bake, fromData, saveProject } from './images'
import { bilingual, cleanTitle, clock, coverSequence, slug, stepTitle } from './model'
import { wordDocument } from './docx'
import { changeCrops } from './reel/changes'
import { makeGif, makeSheet, makeSvg } from './reel'
import { stamp } from './moment/timeline'
import { tourDocument, type TourStep } from './tour'
import { REPOSITORY } from './types'
import type { Guide, Locale } from './types'

export type Output = 'html' | 'markdown' | 'docx' | 'gif' | 'svg' | 'sheet' | 'project'
export type ExportOptions = {
  locale: Locale
  preciseTimes?: boolean
  hideTimes?: boolean
  credit: boolean
  delayMs?: number
  zoom?: boolean
  zoomChanges?: boolean
  maxGifBytes?: number
  width?: number
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
}

export function literalMarkdown(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]{}()#~!|$]/g, '\\$&')
    .replace(/(^|\n)(\s*)([-+]|\d+\.)(?=\s)/g, '$1$2\\$3')
    .replace(/\r?\n/g, '  \n')
}

// Screenshot files have deterministic paths. User text never becomes a ZIP path.
function imageName(i: number) {
  return `images/step-${String(i + 1).padStart(2, '0')}.png`
}

export function markdown(
  title: string,
  frames: TourStep[],
  opt: Pick<ExportOptions, 'credit' | 'locale' | 'preciseTimes'>,
) {
  const t = bilingual(opt.locale)
  const body = frames
    .map((f, i) => {
      const name = literalMarkdown(f.title.replaceAll(/\r?\n/g, ' '))
      const time = f.time === null ? '' : ' · `' + (opt.preciseTimes ? stamp(f.time) : clock(f.time)) + '`'
      return `## ${i + 1}. ${name}${time}\n\n${f.note ? literalMarkdown(f.note) + '\n\n' : ''}![${name}](${imageName(i)})`
    })
    .join('\n\n')
  const credit = opt.credit
    ? `\n\n---\n\n${t('Made with', '使用')} [Framecrumb](${REPOSITORY})${t('', ' 制作')}`
    : ''
  return `# ${literalMarkdown(title.replaceAll(/\r?\n/g, ' '))}\n\n${body}${credit}\n`
}

export async function generate(
  guide: Guide,
  type: Output,
  opt: ExportOptions,
): Promise<{ file: Blob; name: string; closeups?: number }> {
  if (!guide.steps.length) throw new Error('Add a step to export a guide.')
  opt.signal?.throwIfAborted()
  const title = cleanTitle(guide.title, opt.locale)
  const stem = slug(title)
  if (type === 'project') return { file: await saveProject(guide, opt.signal), name: stem + '.crumb' }
  const animated = type === 'gif' || type === 'svg'
  const follow = animated && opt.zoomChanges
  const steps = follow ? coverSequence(guide.steps) : guide.steps
  const crops = follow ? await changeCrops(steps, opt.signal, (f) => opt.onProgress?.(0.15 * f)) : undefined
  const start = crops ? 0.15 : 0
  const frames: TourStep[] = []
  const weight = animated || type === 'sheet' ? 0.35 : 0.95
  const png = type === 'markdown' || type === 'docx'
  const screenshots: Uint8Array[] = []
  for (const [i, step] of steps.entries()) {
    opt.signal?.throwIfAborted()
    let layout: TourStep['layout']
    const src = await bake(
      step,
      i + 1,
      type === 'html' || (animated && (opt.zoom || crops)) ? 'annotated' : 'numbered',
      png,
      (value) => {
        layout = value
      },
    )
    const { note, time, pin, width, height } = step
    const asTitle =
      type !== 'docx' &&
      !step.title.trim() &&
      note.trim().length > 0 &&
      note.trim().length <= 100 &&
      !/[\r\n]/.test(note.trim())
    frames.push({
      title: asTitle ? note.trim() : stepTitle(step, i, opt.locale),
      note: asTitle ? '' : note.trim(),
      time: opt.hideTimes ? null : time,
      pin,
      layout,
      width,
      height,
      src: png ? '' : src,
    })
    if (png) screenshots.push(fromData(src))
    opt.onProgress?.(start + ((weight - start) * (i + 1)) / guide.steps.length)
  }
  opt.signal?.throwIfAborted()
  if (type === 'html')
    return {
      name: stem + '.html',
      file: new Blob([tourDocument(title, frames, opt.locale, opt.credit)], {
        type: 'text/html;charset=utf-8',
      }),
    }
  if (type === 'docx') return { name: stem + '.docx', file: wordDocument(title, frames, screenshots, opt) }
  if (type === 'markdown') {
    const files: Record<string, Uint8Array> = Object.create(null)
    for (const [i, bytes] of screenshots.entries()) files[imageName(i)] = bytes
    files['README.md'] = strToU8(markdown(title, frames, opt))
    const zip = zipSync(files, { level: 0 })
    return {
      name: stem + '-markdown.zip',
      file: new Blob([new Uint8Array(zip)], { type: 'application/zip' }),
    }
  }
  const render = type === 'gif' ? makeGif : type === 'svg' ? makeSvg : makeSheet
  const file = await render(frames, {
    ...opt,
    title,
    crops,
    onProgress: (f) => opt.onProgress?.(weight + (1 - weight) * f),
  })
  return {
    file,
    name: stem + (type === 'sheet' ? '-steps.png' : '.' + type),
    closeups: crops?.filter(Boolean).length,
  }
}
