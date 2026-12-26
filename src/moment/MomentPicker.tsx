import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Film, Images, Upload } from 'lucide-react'
import recording from '../../examples/moment/reset.webm'
import type { Run } from '../App'
import { fromData } from '../images'
import { isVideo, type VideoSource } from '../imports'
import { inspectMoment, videoDuration } from '../media'
import { connectPreview, StillPreview, useStillFrame } from '../VideoPreview'
import { bilingual, clamp, createSteps, uid } from '../model'
import type { Guide, Locale } from '../types'
import { Modal } from '../ui'
import { ReportDialog } from './ReportDialog'
import { blankDraft, sampleReport, type ReportDraft } from './summary'
import { stamp } from './timeline'

type Props = {
  locale: Locale
  run: Run
  close: () => void
  edit: (guide: Guide, video: VideoSource, draft: ReportDraft, credit: boolean) => void
}
type Clip = { file: File; sample: boolean }
type Selection = { guide: Guide; source: VideoSource; changed: boolean }

function sample(): Clip {
  return { file: new File([fromData(recording)], 'reset.webm', { type: 'video/webm' }), sample: true }
}

export function MomentPicker({ locale, run, close, edit }: Props) {
  const t = bilingual(locale)
  const demoTitle = t('Weekly digest turns off again', '每周摘要开关自动复原')
  const [clip, setClip] = useState(sample)
  const [duration, setDuration] = useState(0)
  const [at, setAt] = useState(1.25)
  const [span, setSpan] = useState(2)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [selection, setSelection] = useState<Selection>()
  const [title, setTitle] = useState<string>()
  const [draft, setDraft] = useState<ReportDraft>()
  const [credit, setCredit] = useState(true)
  const video = useRef<HTMLVideoElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const position = useRef<number | undefined>(1.25)
  const reviewing = !!selection
  const [stills, showStills] = useState(false)
  const snapshot = useStillFrame(stills && !reviewing && ready ? clip.file : undefined, at)

  useEffect(() => {
    const player = video.current
    if (!player || reviewing) return
    const controller = new AbortController()
    const { signal } = controller
    setReady(false)
    showStills(false)
    setError('')
    async function prepare(el: HTMLVideoElement) {
      // Validate the local container before handing it to a visible player.
      const duration = await videoDuration(clip.file, signal)
      signal.throwIfAborted()
      const initial = position.current === undefined
      const time = clamp(position.current ?? (duration <= 6 ? duration / 2 : 0), 0, duration)
      await connectPreview(el, clip.file, time, signal, () => showStills(true))
      signal.throwIfAborted()
      if (initial && duration > 2 && duration <= 6) setSpan(6)
      position.current = time
      setDuration(duration)
      setAt(time)
      setReady(true)
    }
    prepare(player).catch(() => {
      if (!signal.aborted)
        setError(
          t(
            'Cannot play this video. Try a local WebM or an H.264 MP4 supported by your browser.',
            '无法播放这段视频，请选择浏览器支持的本地 WebM 或 H.264 MP4。',
          ),
        )
    })
    return () => {
      controller.abort()
    }
  }, [clip, reviewing])

  function choose(next: Clip) {
    if (!isVideo(next.file)) {
      setError(t('Choose one local video file.', '请选择一个本地视频文件。'))
      return
    }
    setReady(false)
    setDuration(0)
    position.current = next.sample ? 1.25 : undefined
    setAt(position.current ?? 0)
    setSpan(2)
    setClip(next)
    setTitle(undefined)
    setDraft(undefined)
  }
  function move(next: number) {
    const player = video.current
    if (!player || !ready) return
    player.pause()
    const time = clamp(next, 0, duration)
    if (!stills) player.currentTime = time
    position.current = time
    setAt(time)
  }
  function capture() {
    if (!ready || !video.current) return
    const player = video.current
    player.pause()
    const time = clamp(stills ? at : player.currentTime, 0, duration)
    position.current = time
    setAt(time)
    setError('')
    void run(t('Finding short changes', '正在查找短暂变化'), async (signal, onProgress) => {
      try {
        const result = await inspectMoment(clip.file, { time, span, signal, onProgress })
        signal.throwIfAborted()
        const id = uid()
        const example = clip.sample && result.changed && result.frames.length === 3
        setDraft((previous) => (previous ? { ...previous, include: undefined } : undefined))
        setSelection({
          source: {
            id,
            file: clip.file,
            duration: result.duration,
            sampled: result.sampled,
            detail: 'balanced',
            moment: true,
          },
          guide: { title: title ?? (example ? demoTitle : ''), steps: createSteps(result.frames, id) },
          changed: result.changed,
        })
      } catch {
        if (!signal.aborted)
          setError(
            t(
              'Could not read these frames. Try a different time or video.',
              '无法读取这些画面，请换一个时间或视频重试。',
            ),
          )
      }
    })
  }
  if (selection) {
    const example = clip.sample && selection.changed && selection.guide.steps.length === 3
    const fields = draft ?? (example ? sampleReport(locale) : blankDraft)
    const notice = !selection.changed
      ? t(
          'No distinct change detected. These are samples from the interval. Try another time.',
          '没有发现明显变化。以下是这段时间内的抽样画面，可以调整时间重试。',
        )
      : example
        ? t(
            'Example recording with prewritten notes. Check the frames before sharing.',
            '示例录屏配有预先写好的说明。分享前请核对画面。',
          )
        : undefined
    return (
      <ReportDialog
        {...{ locale, credit, notice, close }}
        draft={fields}
        guide={selection.guide}
        title={(value) => {
          setTitle(value)
          setSelection({ ...selection, guide: { ...selection.guide, title: value } })
        }}
        update={setDraft}
        changeCredit={setCredit}
        back={() => setSelection(undefined)}
        edit={() => edit(selection.guide, selection.source, fields, credit)}
      />
    )
  }
  return (
    <Modal
      locale={locale}
      title={t('Video to bug report', '录屏转问题报告')}
      close={close}
      className="moment-modal"
    >
      <div
        className="moment-body"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const files = e.dataTransfer.files
          if (files.length === 1) choose({ file: files[0], sample: false })
          else setError(t('Drop a single video.', '请只拖入一段录屏。'))
        }}
      >
        <div className="moment-source">
          <div>
            <strong>
              {clip.sample ? t('Example · Watch the first switch', '示例 · 留意第一个开关') : clip.file.name}
            </strong>
            <p>
              {stills
                ? t(
                    'Playback is unavailable. Drag the slider to inspect individual frames.',
                    '播放器无法播放。拖动时间条，逐帧查看。',
                  )
                : t(
                    'Pause near the problem. Only the selected interval is sampled.',
                    '在出现问题的附近暂停，只提取选定时间段内的画面。',
                  )}
            </p>
          </div>
          <input
            hidden
            type="file"
            ref={input}
            accept="video/*,.mp4,.webm,.m4v,.mov,.ogv,.avi"
            aria-label={t('Local video', '本地视频')}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) choose({ file, sample: false })
              e.target.value = ''
            }}
          />
          <button className="button" onClick={() => input.current?.click()}>
            <Upload size={16} />
            {t('Choose recording', '选择录屏')}
          </button>
        </div>
        <video
          hidden={stills}
          controls
          playsInline
          muted
          ref={video}
          aria-label={t('Source recording', '原始录屏')}
          onTimeUpdate={(e) => {
            if (ready && !stills && e.currentTarget.readyState >= 1) {
              position.current = clamp(e.currentTarget.currentTime, 0, duration)
              setAt(position.current)
            }
          }}
        />
        {stills && (
          <>
            <StillPreview result={snapshot} locale={locale} />
            <input
              type="range"
              className="moment-scrub"
              aria-label={t('Frame time', '画面时间')}
              min="0"
              max={duration}
              step=".001"
              value={at}
              disabled={!ready}
              onChange={(e) => move(Number(e.target.value))}
            />
          </>
        )}
        {error && (
          <p className="moment-error" role="alert">
            {error}
          </p>
        )}
        <div className="moment-controls">
          <div className="moment-nudge">
            <button
              type="button"
              className="button small"
              disabled={!ready || at <= 0}
              aria-label={t('Back 40 milliseconds', '后退 40 毫秒')}
              onClick={() => move(at - 0.04)}
            >
              <ChevronLeft size={16} />
            </button>
            <span>{ready ? stamp(at) : '--:--.---'}</span>
            <button
              type="button"
              className="button small"
              disabled={!ready || at >= duration}
              aria-label={t('Forward 40 milliseconds', '前进 40 毫秒')}
              onClick={() => move(at + 0.04)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <label>
            {t('Time window', '取帧时长')}
            <select value={span} onChange={(e) => setSpan(Number(e.target.value))}>
              {[0.5, 2, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                  {t(' s', ' 秒')}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="moment-range">
          {ready
            ? stamp(Math.max(0, at - span / 2)) + ' – ' + stamp(Math.min(duration, at + span / 2)) + ' · '
            : ''}
          {t(
            'Up to 6 frames. Review the images, add your observations and save one PNG or Markdown with the image.',
            '最多选出 6 个画面。核对图片、补充观察结果后，即可保存一张 PNG 或带图的 Markdown。',
          )}
        </p>
      </div>
      <div className="dialog-actions">
        {!clip.sample ? (
          <button className="text-button" onClick={() => choose(sample())}>
            <Film size={16} />
            {t('Use example', '使用示例')}
          </button>
        ) : (
          <span>{t('Runs locally · No uploads', '本机处理 · 无需上传')}</span>
        )}
        <button
          className="button primary"
          disabled={!ready || (stills && !snapshot?.frame)}
          onClick={capture}
        >
          <Images size={17} />
          {t('Find changes', '提取变化画面')}
        </button>
      </div>
    </Modal>
  )
}
