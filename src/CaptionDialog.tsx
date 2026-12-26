import { useRef, useState } from 'react'
import { FileText, RefreshCcw, TriangleAlert } from 'lucide-react'
import { mapCaptions, type CaptionResult } from './captions'
import { bilingual, clock, stepTitle } from './model'
import { Modal } from './ui'
import type { Guide, Locale } from './types'

interface Props {
  locale: Locale
  guide: Guide
  videoId: string
  close: () => void
  apply: (guide: Guide) => void
}

export function CaptionDialog({ locale, guide, videoId, close, apply }: Props) {
  const t = bilingual(locale)
  const [result, setResult] = useState<CaptionResult>()
  const [selected, select] = useState<number[]>([])
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const anchors = guide.steps
    .map((step, i) => ({ step, i }))
    .filter(({ step }) => step.videoId === videoId && step.time !== null)
    .sort((a, b) => a.step.time! - b.step.time!)
  const proposed = anchors
    .map(({ step, i }, n) => ({ step, i, n, note: result?.notes[n] ?? '' }))
    .filter((o) => o.note)
  async function open(input: File) {
    setError('')
    setReading(true)
    setResult(undefined)
    select([])
    try {
      if (input.size > 4 * 1024 * 1024)
        throw new Error(t('Choose a subtitle file under 4 MB.', '请选择小于 4 MB 的字幕文件。'))
      const bytes = await input.arrayBuffer()
      let text
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        throw new Error(
          t('Save the subtitle file as UTF-8 and try again.', '请将字幕文件保存为 UTF-8 格式后重试。'),
        )
      }
      const mapped = mapCaptions(
        text,
        anchors.map(({ step }) => step.time!),
        locale,
      )
      setResult(mapped)
      select(anchors.flatMap(({ step }, i) => (mapped.notes[i] && !step.note.trim() ? [i] : [])))
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('Could not read this subtitle file.', '无法读取字幕文件。'),
      )
    } finally {
      setReading(false)
    }
  }
  function update() {
    const edits = new Map(proposed.filter((o) => selected.includes(o.n)).map((o) => [o.i, o.note]))
    apply({
      ...guide,
      steps: guide.steps.map((step, i) => (edits.has(i) ? { ...step, note: edits.get(i)! } : step)),
    })
  }
  const label = t('Import subtitles', '导入字幕')
  return (
    <Modal locale={locale} title={label} close={close} className="captions-modal">
      <div className="dialog-body">
        <p>
          {t(
            `Match an SRT or WebVTT file to steps from this recording (${anchors.length}). Only empty instructions are selected by default.`,
            `按时间将 SRT 或 WebVTT 字幕匹配到这段视频对应的 ${anchors.length} 个步骤。默认只勾选说明为空的步骤。`,
          )}
        </p>
        <input
          ref={file}
          hidden
          type="file"
          aria-label={t('Subtitle file', '字幕文件')}
          accept=".srt,.vtt,text/vtt"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0]
            if (f) void open(f)
            e.currentTarget.value = ''
          }}
        />
        <button
          className={'button subtitle-pick ' + (result ? 'small' : 'dark')}
          disabled={reading}
          onClick={() => file.current?.click()}
        >
          {result ? <RefreshCcw size={15} /> : <FileText size={17} />}
          {result ? t('Change file', '更换文件') : t('Choose subtitles', '选择字幕文件')}
        </button>
        {error && (
          <p role="alert" className="input-error">
            {error}
          </p>
        )}
        {result && (
          <>
            <div role="status" className="subtitle-stats">
              {t(
                `Cues ${result.cues} · Unmatched ${result.unmatched} · Suggestions ${proposed.length}`,
                `${result.cues} 条字幕 · ${result.unmatched} 条未匹配 · ${proposed.length} 条建议`,
              )}
            </div>
            {!proposed.length && (
              <p>
                {t(
                  'No captions matched. Check the timecodes or try another file.',
                  '没有匹配到对应的字幕。请检查时间轴或尝试其他文件。',
                )}
              </p>
            )}
            {result.truncated > 0 && (
              <p className="advisory">
                <TriangleAlert size={16} />
                {t(
                  `${result.truncated} suggestions were shortened to fit the 2,000-character limit.`,
                  `${result.truncated} 条建议已按 2000 字符上限截短。`,
                )}
              </p>
            )}
            {proposed.length > 0 && (
              <div className="subtitle-list">
                {proposed.map(({ step, i, n, note }) => (
                  <label key={step.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(n)}
                      onChange={(e) =>
                        select(e.target.checked ? [...selected, n] : selected.filter((v) => v !== n))
                      }
                    />
                    <span>
                      <strong>
                        {i + 1}. {stepTitle(step, i, locale)} <code>{clock(step.time!)}</code>
                      </strong>
                      {step.note.trim() && (
                        <span className="existing-note">
                          {t('Replaces “', '将替换「')}
                          {step.note}
                          {t('”', '」')}
                        </span>
                      )}
                      <span>{note}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {proposed.length > 0 && (
              <p className="subtitle-privacy">
                {t(
                  'Read the selected text for names and private details. Image masks do not hide instructions.',
                  '请检查已选文字中是否包含人名等隐私信息。图片遮挡不会处理操作说明。',
                )}
              </p>
            )}
          </>
        )}
      </div>
      {result && (
        <div className="dialog-actions">
          <button className="button" onClick={close}>
            {t('Cancel', '取消')}
          </button>
          <button className="button primary" onClick={update} disabled={!selected.length}>
            {t(`Apply instructions (${selected.length})`, `应用说明（${selected.length}）`)}
          </button>
        </div>
      )}
    </Modal>
  )
}
