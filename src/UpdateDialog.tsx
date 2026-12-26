import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FileDiff,
  Files,
  RefreshCcw,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react'
import { bilingual, clock, maskAreas, stepTitle } from './model'
import { MAX_STEPS, type Locale, type Guide, type Step, type Detail } from './types'
import { importFiles, type VideoSource, type Imported } from './imports'
import { matchFrames } from './refresh'
import { Changes, type ChangeStatus } from './refresh/Changes'
import { compareGuides } from './review/compare'
import { reviewDocument } from './review/document'
import { ReportPreview, type ReviewPreview } from './review/Preview'
import { Modal } from './ui'
import { reviseGuide, type Choice } from './update'
import type { Run } from './App'

type Proposal = { result: Imported; matches: Choice[] }
interface Props {
  locale: Locale
  guide: Guide
  credit: boolean
  source?: VideoSource
  close: () => void
  run: Run
  apply: (guide: Guide, video: VideoSource | undefined) => void
}

function Shot({ step, masks, children }: { step: Step; masks: Step; children?: ReactNode }) {
  const pin = step.pin ?? masks.pin
  const ratio = step.width / step.height
  return (
    <div className="comparison-frame">
      <div style={{ '--ratio': ratio, aspectRatio: ratio } as CSSProperties}>
        <img alt="" src={step.src} draggable={false} />
        {children}
        {maskAreas(masks).map(({ x, y, w, h }, i) => (
          <span
            key={i}
            className="cover"
            style={{ left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' }}
          />
        ))}
        {pin && (
          <span className="comparison-pin" style={{ left: pin.x * 100 + '%', top: pin.y * 100 + '%' }} />
        )}
      </div>
    </div>
  )
}

export function UpdateDialog({ locale, guide, source, run, close, apply, credit }: Props) {
  const t = bilingual(locale)
  const [proposal, setProposal] = useState<Proposal>()
  const [review, setReview] = useState<ReviewPreview>()
  const [detail, setDetail] = useState<Detail>(source?.detail ?? 'balanced')
  const [pos, setPos] = useState(0)
  const [use, setUse] = useState<(number | null)[]>(() => guide.steps.map(() => null))
  const [extras, setExtras] = useState<number[]>([])
  const [candidate, choose] = useState<(number | null)[]>([])
  const [error, setError] = useState('')
  const [highlight, showChanges] = useState(false)
  const [difference, setDifference] = useState<{ pair: string; status: ChangeStatus }>()
  const files = useRef<HTMLInputElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const button = active.current
    if (!button) return
    const list = button.parentElement!
    const bounds = list.getBoundingClientRect(),
      step = button.getBoundingClientRect()
    if (step.left < bounds.left || step.right > bounds.right)
      list.scrollLeft += step.left - bounds.left - (bounds.width - step.width) / 2
  }, [pos, proposal])
  const count = use.filter((n) => n !== null).length
  const sameSource = !!source && guide.steps.every((s) => s.videoId === source.id)
  const load = (files: File[]) => {
    if (!files.length) return
    setError('')
    void run(t('Comparing screens', '正在比对画面'), async (signal, progress) => {
      try {
        if (files.some((f) => /\.crumb$/i.test(f.name)))
          throw new Error(
            t('Select new screenshots, a video or trace.zip.', '请选择新截图、视频或 trace.zip。'),
          )
        const result = await importFiles(files, {
          locale,
          signal,
          detail,
          progress: (p) => progress(p * 0.68),
        })
        if (result.video && result.video.file === source?.file) result.video.captured = source.captured
        const matches = await matchFrames(guide.steps, result.guide.steps, {
          signal,
          onProgress: (p) => progress(0.68 + p * 0.32),
        })
        signal.throwIfAborted()
        setProposal({ result, matches })
        choose(matches.map((m) => m.next))
        setUse(guide.steps.map(() => null))
        setExtras([])
        setPos(0)
      } catch (err) {
        if (!signal.aborted)
          setError(
            err instanceof Error ? err.message : t('Could not read these files.', '无法读取这些文件。'),
          )
      }
    })
  }
  const title = t('Refresh screenshots', '更新截图')
  const maxed = extras.length + guide.steps.length >= MAX_STEPS
  if (!proposal)
    return (
      <Modal {...{ locale, close, title }}>
        <div className="dialog-body update-start">
          <h3>{t('Keep your instructions when the UI changes', '界面变了，保留原有操作说明')}</h3>
          <p>
            {t(
              'Match a new recording, trace or set of screenshots to this guide. Choose which screens to replace. You can save a before-and-after report before applying the edits.',
              '导入新录屏、跟踪文件或一组新截图，匹配当前指南。选好要替换的画面后，可以先保存对照报告，再决定是否应用更改。',
            )}
          </p>
          <fieldset>
            <legend>{t('Video detection', '视频选帧密度')}</legend>
            <div className="segment">
              {(
                [
                  ['few', t('Fewer', '较少')],
                  ['balanced', t('Balanced', '均衡')],
                  ['more', t('More', '较多')],
                ] as const
              ).map(([key, value]) => (
                <button key={key} type="button" aria-pressed={detail === key} onClick={() => setDetail(key)}>
                  {value}
                </button>
              ))}
            </div>
            <p>
              {detail === 'few'
                ? t('Keep longer pauses and major changes.', '保留较长停顿和明显界面变化。')
                : detail === 'balanced'
                  ? t('Use steady screens and filter out brief movement.', '选择稳定画面，忽略短暂动作。')
                  : t('Look for shorter pauses and smaller changes.', '寻找较短的停顿和更小的画面变化。')}
            </p>
          </fieldset>
          <input
            hidden
            ref={files}
            type="file"
            multiple
            aria-label={t('New recording or screenshots', '新录屏或截图')}
            accept=".mp4,.webm,.mov,.m4v,.ogv,.zip,.jpg,.png,.jpeg,.webp"
            onChange={(e) => {
              load(Array.from(e.currentTarget.files ?? []))
              e.currentTarget.value = ''
            }}
          />
          <button className="button dark" onClick={() => files.current?.click()}>
            <Files size={18} />
            {t('Choose new files', '选择新文件')}
          </button>
          {sameSource && (
            <button className="button" onClick={() => load([source.file])}>
              <RefreshCcw size={16} />
              {t('Rescan original recording', '重新检测原录屏')}
            </button>
          )}
          {error && (
            <p className="input-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </Modal>
    )
  const { result, matches } = proposal
  const incoming = result.guide.steps
  const old = guide.steps[pos]
  const n = candidate[pos]
  const shot = n === null ? null : incoming[n]
  const pair = old.id + ':' + shot?.id
  const status = difference?.pair === pair ? difference.status : undefined
  const feedback = {
    ready: t('Outlines mark visible changes outside the masks.', '边框标出遮挡区域外的可见变化。'),
    unchanged: t('No clear changes detected outside the masks.', '遮挡区域外未发现明显变化。'),
    size: t(
      'The aspect ratios differ. Compare the screens side by side.',
      '画面比例不同，请直接对照两侧截图。',
    ),
    error: t(
      'Could not highlight differences. Compare the images directly.',
      '无法高亮变化，请直接对照原图。',
    ),
  }
  const isUsing = use[pos] !== null
  const match = matches[pos]
  const confidence = n !== match.next ? 'manual' : match.confidence
  const labels = {
    high: t('Close match', '相似度较高'),
    review: t('Review carefully', '请仔细检查'),
    missing: t('No close match', '未匹配'),
    manual: t('Manual choice', '手动选择'),
  }
  const frameName = (s: Step, i: number) =>
    t(`Screen ${i + 1}`, `画面 ${i + 1}`) + (s.time === null ? '' : ' · ' + clock(s.time))
  function assign(i: number | null) {
    choose(candidate.map((v, k) => (k === pos ? i : v)))
    setUse(use.map((v, k) => (k === pos ? null : v)))
  }
  function toggle() {
    if (n === null) return
    setUse(use.map((v, k) => (k === pos ? (isUsing ? null : n) : v)))
    setExtras(extras.filter((num) => num !== n))
    if (!isUsing && pos < guide.steps.length - 1) setPos(pos + 1)
  }
  const closeCount = matches.filter((m) => m.confidence === 'high').length
  function applyHigh() {
    const next = matches.map((m, i) => (m.confidence === 'high' ? m.next : use[i]))
    setUse(next)
    choose(matches.map((m, i) => (m.confidence === 'high' ? m.next : candidate[i])))
    setExtras(extras.filter((k) => !next.includes(k)))
  }
  const unused = incoming.map((s, i) => ({ s, i })).filter(({ i }) => !use.includes(i))
  const revised = () => reviseGuide(guide, incoming, use, extras)
  function preview() {
    setError('')
    void run(t('Preparing comparison', '正在生成对照报告'), async (signal, onProgress) => {
      try {
        const report = await compareGuides(guide, revised(), {
          byStepId: true,
          signal,
          onProgress,
          locale,
          credit,
        })
        signal.throwIfAborted()
        setReview({ report, html: reviewDocument(report) })
      } catch {
        if (!signal.aborted)
          setError(
            t(
              'Could not prepare the report. Try selecting fewer screens.',
              '无法生成报告，请减少所选画面后重试。',
            ),
          )
      }
    })
  }
  return (
    <>
      <Modal {...{ locale, close, title }} className="compare-modal">
        <div className="dialog-body">
          <div className="space compare-top">
            <button className="text-button" onClick={() => setProposal(undefined)}>
              <RotateCcw size={14} />
              {t('Change source', '重新选择来源')}
            </button>
            <div className="muted">
              {t(
                `New screens ${incoming.length} · Close matches ${closeCount}`,
                `${incoming.length} 个新画面 · ${closeCount} 个高相似匹配`,
              )}
            </div>
          </div>
          <div className="compare-steps">
            {guide.steps.map((s, i) => (
              <button
                className={(pos === i ? 'active ' : '') + (use[i] !== null ? 'applied' : '')}
                key={s.id}
                ref={pos === i ? active : null}
                aria-current={pos === i ? 'step' : undefined}
                aria-label={t(`Compare step ${i + 1}`, `比对第 ${i + 1} 步`)}
                onClick={() => setPos(i)}
              >
                {i + 1}
                {use[i] !== null && <Check size={12} />}
              </button>
            ))}
          </div>
          <div className="space compare-title">
            <h3>
              {pos + 1}. {stepTitle(old, pos, locale)}
            </h3>
            <span className={'match-label ' + confidence}>{labels[confidence]}</span>
          </div>
          <div className="comparison-pair">
            <div>
              <div className="compare-label">
                {t('Current', '原画面')}
                {old.time !== null ? ' · ' + clock(old.time) : ''}
              </div>
              <Shot step={old} masks={old} />
            </div>
            <div>
              <div className="compare-label">
                <select
                  value={n ?? -1}
                  onChange={(e) => assign(+e.target.value < 0 ? null : +e.target.value)}
                  aria-label={t('Replacement screen', '替换画面')}
                >
                  <option value="-1">{t('Choose new screen…', '选择新画面…')}</option>
                  {incoming.map((s, i) => (
                    <option key={s.id} value={i}>
                      {frameName(s, i)}
                    </option>
                  ))}
                </select>
                <label className="changes-switch">
                  <input
                    type="checkbox"
                    checked={highlight}
                    disabled={!shot}
                    onChange={(e) => showChanges(e.target.checked)}
                    aria-label={t('Highlight changes', '高亮变化')}
                  />
                  {t('Highlight changes', '高亮变化')}
                </label>
              </div>
              {shot ? (
                <Shot step={shot} masks={old}>
                  {highlight && (
                    <Changes
                      before={old}
                      after={shot}
                      locale={locale}
                      onStatus={(status) => setDifference({ pair, status })}
                    />
                  )}
                </Shot>
              ) : (
                <div className="comparison-frame muted">
                  {t('Choose a screen or keep the original.', '请选择新画面，或保留原图。')}
                </div>
              )}
            </div>
          </div>
          {shot && highlight && (
            <div className="changes-status" role="status">
              {status ? feedback[status] : t('Comparing…', '正在比对…')}
            </div>
          )}
          <div className="space compare-action">
            <div className="actions">
              <button
                className="button small icon"
                aria-label={t('Previous comparison', '上一个对比')}
                disabled={pos === 0}
                onClick={() => setPos(pos - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <button
                className="button small icon"
                aria-label={t('Next comparison', '下一个对比')}
                disabled={pos === guide.steps.length - 1}
                onClick={() => setPos(pos + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
            <button className="button small dark" disabled={n === null} onClick={toggle}>
              {isUsing ? t('Keep original', '保留原图') : t('Use this screen', '采用新画面')}
              {!isUsing && <ArrowRight size={14} />}
            </button>
          </div>
          <p className="advisory">
            <TriangleAlert size={16} />
            {t(
              'Masks stay at the same relative positions. New steps have no masks. Recheck each image before sharing.',
              '遮挡沿用原图相对位置，新增步骤不含任何遮挡。分享前请逐一核对。',
            )}
          </p>
          {unused.length > 0 && (
            <details className="more-screens">
              <summary>
                {t(
                  `Add unused screens as new steps (${unused.length})`,
                  `将未使用的画面作为新步骤添加（${unused.length}）`,
                )}
              </summary>
              <div>
                {unused.map(({ s, i }) => (
                  <label key={s.id}>
                    <img src={s.src} alt="" />
                    <span>
                      <input
                        type="checkbox"
                        checked={extras.includes(i)}
                        disabled={maxed && !extras.includes(i)}
                        onChange={(e) =>
                          setExtras(e.target.checked ? [...extras, i] : extras.filter((k) => k !== i))
                        }
                      />
                      {frameName(s, i)}
                    </span>
                  </label>
                ))}
              </div>
            </details>
          )}
        </div>
        <div className="dialog-actions">
          {error && (
            <p className="input-error" role="alert">
              {error}
            </p>
          )}
          {closeCount > 0 && (
            <button className="text-button" onClick={applyHigh}>
              {t('Select close matches', '选择高相似匹配')}
            </button>
          )}
          <button className="button" disabled={!count && !extras.length} onClick={preview}>
            <FileDiff size={16} />
            {t('Preview report', '预览对照报告')}
          </button>
          <button className="button" onClick={close}>
            {t('Cancel', '取消')}
          </button>
          <button
            className="button primary"
            disabled={!count && !extras.length}
            onClick={() => apply(revised(), result.video)}
          >
            {t(`Apply changes (${count + extras.length})`, `应用更改（${count + extras.length}）`)}
          </button>
        </div>
      </Modal>
      {review && <ReportPreview {...{ review, run }} close={() => setReview(undefined)} />}
    </>
  )
}
