import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, FileDiff, Images, RotateCcw } from 'lucide-react'
import { exampleGuide } from '../example'
import { bake } from '../images'
import { accept, importFiles, isImage } from '../imports'
import { bilingual } from '../model'
import { Modal } from '../ui'
import type { Run } from '../App'
import type { Guide, Locale } from '../types'
import { compareGuides } from './compare'
import { reviewDocument } from './document'
import { ReportPreview, type ReviewPreview } from './Preview'

type Side = { guide: Guide; thumbnail: string; warning?: string }
type Pair = [Side?, Side?]
type Index = 0 | 1

export function QuickCompare({ locale, close, run }: { locale: Locale; close: () => void; run: Run }) {
  const t = bilingual(locale)
  const [sides, setSides] = useState<Pair>([])
  const [target, aim] = useState<Index>(0)
  const [title, setTitle] = useState('')
  const [credit, setCredit] = useState(true)
  const [review, setReview] = useState<ReviewPreview>()
  const [error, setError] = useState('')
  const container = useRef<HTMLDivElement>(null)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const labels = [t('Before', '更新前'), t('After', '更新后')]
  const empty = !sides[0] && !sides[1]
  const ready = !!sides[0] && !!sides[1]

  function assign(index: Index, files: File[]) {
    if (!files.length) return
    setError('')
    void run(t('Reading screens', '正在读取画面'), async (signal, progress) => {
      try {
        const { guide, review: warning } = await importFiles(files, { locale, signal, progress })
        const thumbnail = await bake(guide.steps[0], 1, 'numbered')
        signal.throwIfAborted()
        const next: Pair = [...sides]
        next[index] = { guide, thumbnail, warning }
        setSides(next)
        aim(next[1 - index] ? index : index ? 0 : 1)
      } catch (e) {
        if (!signal.aborted)
          setError(
            locale === 'en' && e instanceof Error
              ? e.message
              : t(
                  'Choose a recording, screenshots, trace.zip or .crumb project.',
                  '无法读取这些文件。请选择一段录屏、一组截图、一个 trace.zip 或 .crumb 项目。',
                ),
          )
      }
    })
  }

  useEffect(() => {
    // Only respond to an explicit paste into this dialog. Never read the
    // system clipboard on load or take a paste intended for the title.
    function paste(e: ClipboardEvent) {
      if (review || (e.target as Element)?.closest?.('input,textarea,[contenteditable]')) return
      if (!container.current?.closest('dialog')?.contains(e.target as Node)) return
      const files = Array.from(e.clipboardData?.files ?? []).filter(isImage)
      if (!files.length) return
      e.preventDefault()
      assign(target, files)
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })

  function compare(before: Guide, after: Guide, label: string) {
    setError('')
    void run(t('Comparing screens', '正在比对画面'), async (signal, onProgress) => {
      try {
        const report = await compareGuides(before, after, { locale, credit, signal, onProgress })
        signal.throwIfAborted()
        if (label.trim()) report.title = label.trim()
        setReview({ report, html: reviewDocument(report) })
      } catch {
        if (!signal.aborted)
          setError(
            t('Could not compare these screens. Try fewer steps.', '无法比对这些画面，请尝试减少步骤。'),
          )
      }
    })
  }

  function sample() {
    const example = exampleGuide(locale)
    const single = (n: number): Guide => ({
      title: example.title,
      steps: [
        { ...example.steps[n], title: t('Turn on the postmark', '打开邮戳'), note: '', pin: undefined },
      ],
    })
    compare(single(1), single(2), '')
  }

  function clear() {
    setSides([])
    setTitle('')
    setError('')
    aim(0)
  }

  return (
    <>
      <Modal locale={locale} title={t('Compare screens', '对比画面')} close={close} className="quick-compare">
        <div className="dialog-body" ref={container}>
          <p>
            {t(
              'Choose a screenshot, a set of images in step order, a recording, a Playwright trace or a .crumb project for each side.',
              '两侧分别选择一张截图、一组按步骤排列的图片、一段录屏、Playwright 跟踪文件或 .crumb 项目。',
            )}
          </p>
          <div className="quick-pair">
            {([0, 1] as const).map((i) => {
              const side = sides[i]
              const count = side?.guide.steps.length
              const change = t('Choose files', '选择文件')
              return (
                <div key={i} className="quick-side">
                  <input
                    ref={(el) => {
                      inputs.current[i] = el
                    }}
                    type="file"
                    accept={accept}
                    multiple
                    hidden
                    aria-label={t(i ? 'After files' : 'Before files', i ? '更新后的文件' : '更新前的文件')}
                    onChange={(e) => {
                      assign(i, Array.from(e.currentTarget.files ?? []))
                      e.currentTarget.value = ''
                    }}
                  />
                  <button
                    type="button"
                    className={i === target ? 'paste-target' : ''}
                    onFocus={() => aim(i)}
                    onClick={() => inputs.current[i]?.click()}
                    onDragOver={(e) => {
                      e.preventDefault()
                      aim(i)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      assign(i, Array.from(e.dataTransfer.files))
                    }}
                  >
                    <b>{labels[i]}</b>
                    {side ? (
                      <img src={side.thumbnail} alt="" />
                    ) : (
                      <Images aria-hidden="true" size={36} strokeWidth={1.35} />
                    )}
                    <span>
                      {count
                        ? t(`${count} ${count === 1 ? 'step' : 'steps'} · Replace`, `${count} 步 · 更换`)
                        : change}
                    </span>
                  </button>
                </div>
              )
            })}
            <button
              type="button"
              className="button icon quick-swap"
              disabled={empty}
              aria-label={t('Swap before and after', '交换前后画面')}
              onClick={() => {
                setSides([sides[1], sides[0]])
                aim(target ? 0 : 1)
              }}
            >
              <ArrowLeftRight size={17} />
            </button>
          </div>
          <p className="quick-hint" aria-live="polite">
            {t(
              `Drop files on either side or paste a screenshot into “${labels[target]}”.`,
              `可向任一侧拖入文件，或粘贴截图到“${labels[target]}”。`,
            )}
          </p>
          {sides.map(
            (s, i) =>
              s?.warning && (
                <p key={i} className="advisory">
                  {labels[i]} · {s.warning}
                </p>
              ),
          )}
          <label className="quick-title">
            {t('Report title (optional)', '报告标题（选填）')}
            <input
              type="text"
              maxLength={140}
              value={title}
              placeholder={sides[1]?.guide.title || t('Screenshot changes', '截图变更')}
              onChange={(e) => setTitle(e.currentTarget.value)}
            />
          </label>
          <label className="changes-switch">
            <input type="checkbox" checked={credit} onChange={(e) => setCredit(e.currentTarget.checked)} />
            {t('Include a Framecrumb credit', '附上 Framecrumb 署名')}
          </label>
          <p className="quick-privacy">
            {t(
              'Files stay on this device. The report includes titles and screenshots from changed steps. Check both versions before sharing.',
              '文件仅在本机处理。报告包含标题和变更步骤的截图，分享前请检查前后两版。',
            )}
          </p>
          {error && (
            <p className="input-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="dialog-actions">
          {empty ? (
            <button className="text-button" onClick={sample}>
              {t('Try an example', '查看示例')}
            </button>
          ) : (
            <button className="text-button" onClick={clear}>
              <RotateCcw size={15} />
              {t('Clear files', '清空文件')}
            </button>
          )}
          <button
            className="button dark"
            disabled={!ready}
            onClick={() => compare(sides[0]!.guide, sides[1]!.guide, title)}
          >
            <FileDiff size={17} />
            {t('Preview report', '预览对照报告')}
          </button>
        </div>
      </Modal>
      {review && <ReportPreview {...{ review, run }} close={() => setReview(undefined)} />}
    </>
  )
}
