import { useEffect, useMemo, useState } from 'react'
import { Archive, Check, Copy, Download, EyeOff, ZoomIn } from 'lucide-react'
import { strToU8, zipSync } from 'fflate'
import { downloadFile } from '../images'
import { bilingual, formatSize, slug } from '../model'
import { Modal } from '../ui'
import type { Guide, Locale } from '../types'
import { ReportGif } from '../ReportGif'
import { makeStrip } from './strip'
import { reportMarkdown, type ReportDraft } from './summary'
import { stamp } from './timeline'

type Props = {
  guide: Guide
  title: (next: string) => void
  locale: Locale
  draft: ReportDraft
  update: (fields: ReportDraft) => void
  credit: boolean
  changeCredit: (enabled: boolean) => void
  close: () => void
  edit: () => void
  back?: () => void
  notice?: string
}

type Result = { forGuide: Guide; blob: Blob; url: string; locale: Locale; credit: boolean }
type CopyKind = 'image' | 'text'
type CopyState = { kind: CopyKind; value: string; status: 'writing' | 'done' | 'failed' }

export function ReportDialog({
  guide,
  locale,
  title,
  draft,
  update,
  credit,
  changeCredit,
  close,
  edit,
  back,
  notice,
}: Props) {
  const t = bilingual(locale)
  const ids = useMemo(
    () =>
      draft.include?.filter((id) => guide.steps.some((s) => s.id === id)) ??
      guide.steps.slice(0, 6).map((s) => s.id),
    [draft.include, guide.steps],
  )
  const select = (include: string[]) => update({ ...draft, include })
  const [zoom, setZoom] = useState(false)
  const [ready, setReady] = useState<Result>()
  const [error, showError] = useState('')
  const [clipboard, setClipboard] = useState<CopyState>()
  const [showText, show] = useState(false)
  const [packing, pack] = useState(false)
  const selected = useMemo(
    () => ({ title: guide.title, steps: guide.steps.filter((step) => ids.includes(step.id)) }),
    [guide, ids],
  )
  const result =
    ready?.forGuide === selected && ready.credit === credit && ready.locale === locale ? ready : undefined
  const summary = reportMarkdown(selected, draft, locale, credit)
  const name = slug(selected.title || 'bug-report')
  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    showError('')
    const timer = setTimeout(async () => {
      if (!selected.steps.length) return
      try {
        const blob = await makeStrip(selected, { locale, credit, signal: controller.signal })
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setReady({ blob, url, forGuide: selected, locale, credit })
      } catch {
        if (!controller.signal.aborted)
          showError(
            t(
              'Could not draw these frames. Try fewer or smaller images.',
              '无法绘制画面，请减少数量或改用较小的图片。',
            ),
          )
      }
    }, 120)
    return () => {
      controller.abort()
      clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
    }
  }, [selected, credit, locale])
  const copying = clipboard?.status === 'writing'
  const imageState =
    clipboard?.kind === 'image' && clipboard.value === result?.url ? clipboard.status : undefined
  const textState = clipboard?.kind === 'text' && clipboard.value === summary ? clipboard.status : undefined
  useEffect(() => {
    if (clipboard?.status !== 'done') return
    const timer = setTimeout(() => setClipboard(undefined), 2500)
    return () => clearTimeout(timer)
  }, [clipboard])

  function savePNG() {
    if (result) downloadFile(result.blob, name + '-frames.png')
  }
  async function copy(kind: CopyKind) {
    if (!result || copying) return
    const item = { kind, value: kind === 'image' ? result.url : summary }
    setClipboard({ ...item, status: 'writing' })
    try {
      // Use the reviewed, flattened PNG directly in the click handler.
      // Never include a source file, text alternative or local URL.
      if (kind === 'image') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': result.blob })])
      } else {
        await navigator.clipboard.writeText(summary)
      }
      setClipboard({ ...item, status: 'done' })
    } catch {
      if (kind === 'text') show(true)
      setClipboard({ ...item, status: 'failed' })
    }
  }
  async function zip() {
    if (!result || packing) return
    pack(true)
    try {
      const files = zipSync(
        {
          'report.md': strToU8(reportMarkdown(selected, draft, locale, credit, true)),
          'frames.png': new Uint8Array(await result.blob.arrayBuffer()),
        },
        { level: 0 },
      )
      downloadFile(new Blob([new Uint8Array(files)], { type: 'application/zip' }), name + '-report.zip')
    } catch {
      showError(
        t(
          'Could not create the ZIP. Save the text and PNG separately.',
          '无法创建 ZIP，请分别保存文字和 PNG。',
        ),
      )
    } finally {
      pack(false)
    }
  }
  const description = t(
    'Selected screens in order, with a close-up when a small area changes',
    '按顺序排列的画面，变化范围较小时附放大图',
  )
  return (
    <Modal
      locale={locale}
      title={t('Create a bug report', '制作问题报告')}
      close={close}
      className="report-modal"
    >
      <div className="report-layout">
        <div className="report-visual">
          {notice && <p className="report-notice">{notice}</p>}
          <div className="report-paper" aria-live="polite">
            {result ? (
              <button
                type="button"
                onClick={() => setZoom(true)}
                aria-label={t('Enlarge preview', '放大预览') + ' · PNG · ' + formatSize(result.blob.size)}
              >
                <img src={result.url} alt={description} />
                <span>
                  <ZoomIn size={15} /> {t('Enlarge preview', '放大预览')} · PNG ·{' '}
                  {formatSize(result.blob.size)}
                </span>
              </button>
            ) : (
              <p>
                {!ids.length
                  ? t('Select at least one frame.', '请至少选择一个画面。')
                  : error || t('Drawing preview…', '正在生成预览…')}
              </p>
            )}
          </div>
          {(guide.steps.length > 1 || !ids.length) && (
            <div className="report-select">
              <p>
                {t('Include frames', '选择画面')} · {ids.length} / 6
              </p>
              <div role="group" aria-label={t('Include frames', '选择画面')}>
                {guide.steps.map((s, i) => {
                  const active = ids.includes(s.id)
                  return (
                    <button
                      className="button small"
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      disabled={!active && ids.length >= 6}
                      onClick={() => select(active ? ids.filter((id) => id !== s.id) : [...ids, s.id])}
                    >
                      <Check size={13} aria-hidden="true" />
                      {i + 1}
                      {s.time !== null ? ' · ' + stamp(s.time) : ''}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="report-under">
            <button className="button small" onClick={edit}>
              <EyeOff size={15} />
              {t('Edit & redact', '编辑和遮挡')}
            </button>
            <button
              type="button"
              className="button small report-copy"
              disabled={!result}
              aria-disabled={copying || !result}
              onClick={() => copy('image')}
              aria-live="polite"
            >
              {imageState === 'done' ? <Check size={15} /> : <Copy size={15} />}
              {imageState === 'done' ? t('Copied', '已复制') : t('Copy image', '复制图片')}
            </button>
            {selected.steps.length > 1 &&
              (result ? (
                <ReportGif key={result.url} guide={selected} locale={locale} credit={credit} />
              ) : (
                <button type="button" className="button small" disabled>
                  {t('Preview GIF', '预览 GIF')}
                </button>
              ))}
            <label className="switch-line">
              <input type="checkbox" checked={credit} onChange={(e) => changeCredit(e.target.checked)} />
              {t('Framecrumb credit', '附上 Framecrumb 署名')}
            </label>
          </div>
          {imageState === 'failed' && (
            <p className="report-image-error" role="alert">
              {t('Couldn’t copy the image. ', '无法复制图片。')}
              <button type="button" className="text-button" onClick={savePNG}>
                {t('Download PNG', '下载 PNG')}
              </button>
            </p>
          )}
          <p className="report-hint">
            {t(
              'Review before sharing. Masks on selected frames cover the same area throughout the PNG and GIF.',
              '分享前请核对画面和文字。所选画面上的遮挡在 PNG 和 GIF 的每一帧都生效。',
            )}
          </p>
        </div>
        <div className="report-fields">
          <label>
            {t('Title', '标题')}
            <input
              value={guide.title}
              maxLength={140}
              onChange={(e) => title(e.target.value)}
              placeholder={t('What went wrong?', '哪里出了问题？')}
            />
          </label>
          {(
            [
              ['action', t('Steps to reproduce', '复现步骤'), t('What did you do?', '做了哪些操作？')],
              ['actual', t('Observed', '实际结果'), t('What happened on screen?', '画面上发生了什么？')],
              ['expected', t('Expected', '预期结果'), t('What should have happened?', '原本应该怎样？')],
            ] as const
          ).map(([key, label, hint]) => (
            <label key={key}>
              {label}
              <textarea
                rows={2}
                value={draft[key]}
                maxLength={1600}
                placeholder={hint}
                onChange={(e) => update({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <button
            className="text-button"
            type="button"
            aria-expanded={showText}
            onClick={() => show(!showText)}
          >
            {showText ? t('Hide Markdown', '收起 Markdown') : t('Preview Markdown', '预览 Markdown')}
          </button>
          {showText && (
            <textarea
              className="report-markdown"
              aria-label={t('Report Markdown', '报告 Markdown')}
              readOnly
              rows={6}
              value={summary}
              onFocus={(e) => e.target.select()}
            />
          )}
          {textState === 'failed' && (
            <p role="alert">
              {t(
                'Clipboard access is unavailable. Select and copy the Markdown above.',
                '无法访问剪贴板，请选择并复制上方的 Markdown。',
              )}
            </p>
          )}
          <p className="report-hint">
            {t(
              'The ZIP includes report.md and frames.png. The three text fields are saved only in the report, outside the image and editor project.',
              'ZIP 包含 report.md 和 frames.png。三项说明只保存到报告文字中，图片和编辑器项目不含这些说明。',
            )}
          </p>
        </div>
      </div>
      {error && (
        <p className="report-hint" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        {back && (
          <button className="button report-back" onClick={back}>
            {t('Adjust time', '调整时间')}
          </button>
        )}
        <button
          className="button"
          disabled={!result}
          aria-disabled={copying || !result}
          onClick={() => copy('text')}
          aria-live="polite"
        >
          {textState === 'done' ? <Check size={16} /> : <Copy size={16} />}
          {textState === 'done' ? t('Copied', '已复制') : t('Copy text', '复制文字')}
        </button>
        <button className="button" disabled={!result} onClick={savePNG}>
          <Download size={16} />
          PNG
        </button>
        <button className="button primary" disabled={!result || packing} onClick={zip}>
          <Archive size={16} />
          {t('Save ZIP', '保存 ZIP')}
        </button>
      </div>
      {zoom && result && (
        <Modal
          locale={locale}
          title={t('PNG preview', 'PNG 预览')}
          close={() => setZoom(false)}
          className="strip-zoom"
        >
          <img src={result.url} alt={description} />
        </Modal>
      )}
    </Modal>
  )
}
