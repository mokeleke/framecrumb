import { literalMarkdown } from '../exports'
import { bilingual } from '../model'
import { REPOSITORY, type Guide, type Locale } from '../types'
import { stamp } from './timeline'

export type ReportDraft = { action: string; actual: string; expected: string; include?: string[] }
export const blankDraft: ReportDraft = { action: '', actual: '', expected: '' }

export function sampleReport(locale: Locale): ReportDraft {
  const t = bilingual(locale)
  return {
    action: t(
      'Open Notifications and turn on Weekly digest once.',
      '在 Notifications 页面点击一次 Weekly digest 开关。',
    ),
    actual: t('The switch turns on briefly, then goes back to Off.', '开关短暂显示为 On，随后又变回 Off。'),
    expected: t('The switch should stay on.', '开关应保持开启。'),
  }
}

// Use only the visible headings and the author's report fields. Notes, source
// filenames, inferred actions, trace data and unselected steps stay out.
export function reportMarkdown(
  guide: Guide,
  draft: ReportDraft,
  locale: Locale,
  credit: boolean,
  attachment = false,
) {
  const t = bilingual(locale)
  const safe = (s: string) => literalMarkdown(s.trim().replace(/\r\n?/g, '\n')).replaceAll('@', '&#64;')
  const heading = (s: string) => safe(s.replace(/\s+/g, ' '))
  const sections = ['## ' + (heading(guide.title) || t('Screen sequence', '画面变化记录'))]
  for (const [name, value] of [
    [t('Steps to reproduce', '复现步骤'), draft.action],
    [t('Observed', '实际结果'), draft.actual],
    [t('Expected', '预期结果'), draft.expected],
  ]) {
    if (value.trim()) sections.push('**' + name + '**\n\n' + safe(value))
  }
  const frames = guide.steps.map((step, i) => {
    const time = step.time === null ? '' : '`' + stamp(step.time) + '`'
    return [String(i + 1) + '.', time, heading(step.title)].filter(Boolean).join(' ')
  })
  if (guide.steps.some((s) => s.time !== null || s.title.trim())) {
    sections.push(
      '**' +
        t('Selected frames', '所选画面') +
        '**\n\n' +
        frames
          .map((text, i) => (text === String(i + 1) + '.' ? text + ' ' + t('Screenshot', '截图') : text))
          .join('\n'),
    )
  }
  if (attachment) sections.push('![' + t('Screen sequence', '画面变化记录') + '](frames.png)')
  if (credit) sections.push(t('Made with ', '使用 ') + '[Framecrumb](' + REPOSITORY + ')' + t('', ' 制作'))
  return sections.join('\n\n') + '\n'
}
