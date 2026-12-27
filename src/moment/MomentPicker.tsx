import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Film, Images, ScanSearch, Upload } from 'lucide-react'
import conversation from '../../examples/flash/inbox.webm'
import recording from '../../examples/moment/reset.webm'
import type { Run } from '../App'
import { fromData } from '../images'
import { isVideo, type VideoSource } from '../imports'
import { inspectFlash, inspectMoment, locateFlashes, videoDuration } from '../media'
import type { Flash } from '../media/flashes'
import { connectPreview, StillPreview, useStillFrame } from '../VideoPreview'
import { bilingual, clamp, createSteps, uid } from '../model'
import type { Guide, Locale } from '../types'
import { Modal } from '../ui'
import { ReportDialog } from './ReportDialog'
import { blankDraft, sampleReport, type ReportDraft } from './summary'
import { areaName, stamp } from './timeline'

type Props = {
  inboxExample: boolean
  locale: Locale
  run: Run
  close: () => void
  edit: (guide: Guide, video: VideoSource, draft: ReportDraft, credit: boolean) => void
}
type Clip = { file: File; sample: 'switch' | 'inbox' | false }
type Selection = {
  guide: Guide
  source: VideoSource
  changed: boolean
  flash?: { time: number; interval: number }
}

function sample(inbox: boolean): Clip {
  const file = new File([fromData(inbox ? conversation : recording)], inbox ? 'inbox.webm' : 'reset.webm', {
    type: 'video/webm',
  })
  return { file, sample: inbox ? 'inbox' : 'switch' }
}

export function MomentPicker({ locale, run, close, edit, inboxExample }: Props) {
  const t = bilingual(locale)
  const demoTitle = t('Weekly digest turns off again', '每周摘要开关自动复原')
  const [clip, setClip] = useState(() => sample(inboxExample))
  const inbox = clip.sample === 'inbox'
  const [duration, setDuration] = useState(0)
  const [at, setAt] = useState(inboxExample ? 0 : 1.25)
  const [span, setSpan] = useState(2)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [scan, setScan] = useState<Awaited<ReturnType<typeof locateFlashes>>>()
  const [selection, setSelection] = useState<Selection>()
  const notes = useRef(new Map<number | 'manual', { title: string; draft?: ReportDraft }>())
  const [draft, setDraft] = useState<ReportDraft>()
  const [credit, setCredit] = useState(true)
  const video = useRef<HTMLVideoElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const position = useRef<number | undefined>(at)
  // The media element may emit a late timeupdate while the preview is replaced.
  // The keyboard should return to the chosen result, independent of playback.
  const returnTo = useRef<number | undefined>(undefined)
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

  useEffect(() => {
    // The scan button is replaced by its results when the progress dialog
    // closes. Restore keyboard focus even when there are no matches.
    if (!scan || reviewing || !ready) return
    const panel = results.current
    if (!panel) return
    const frame = requestAnimationFrame(() => {
      if (!panel.isConnected) return
      const choices = panel.querySelectorAll('button')
      const current = scan.flashes.findIndex((event) => event.at === returnTo.current)
      ;(choices[current] ?? choices[0] ?? panel).focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [scan, reviewing, ready])

  function choose(next: Clip) {
    if (!isVideo(next.file)) {
      setError(t('Choose one local video file.', '请选择一个本地视频文件。'))
      return
    }
    setReady(false)
    setDuration(0)
    position.current = next.sample === 'switch' ? 1.25 : next.sample ? 0 : undefined
    setAt(position.current ?? 0)
    setSpan(2)
    setScan(undefined)
    setClip(next)
    returnTo.current = undefined
    notes.current.clear()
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
  function review(result: Awaited<ReturnType<typeof inspectMoment>>, flash?: Selection['flash']) {
    const id = uid()
    const example = clip.sample === 'switch' && result.changed && result.frames.length === 3
    // Each candidate may be a different problem. Keep its notes when
    // returning from another candidate, but never carry frame IDs across captures.
    const saved = notes.current.get(flash?.time ?? 'manual')
    setDraft(saved?.draft ? { ...saved.draft, include: undefined } : undefined)
    setSelection({
      source: {
        id,
        file: clip.file,
        duration: result.duration,
        sampled: result.sampled,
        detail: 'balanced',
        moment: true,
      },
      guide: { title: saved?.title ?? (example ? demoTitle : ''), steps: createSteps(result.frames, id) },
      changed: result.changed,
      flash,
    })
  }

  function search(match?: Flash) {
    if (!ready || !video.current) return
    video.current.pause()
    setError('')
    const label = match
      ? t('Preparing three frames', '正在提取三个画面')
      : t('Scanning for flashes', '正在扫描短暂变化')
    void run(label, async (signal, onProgress) => {
      try {
        const result =
          match && scan
            ? scan
            : await locateFlashes(clip.file, {
                signal,
                onProgress: (value) => onProgress(value * 0.9),
              })
        signal.throwIfAborted()
        const event = match ?? (result.flashes.length === 1 ? result.flashes[0] : undefined)
        if (!event) {
          setScan(result)
          return
        }
        const frames = await inspectFlash(clip.file, event, signal)
        signal.throwIfAborted()
        setScan(result)
        position.current = event.at
        review(
          { duration: result.duration, sampled: result.sampled, frames, changed: true },
          { time: event.at, interval: result.interval },
        )
      } catch {
        if (!signal.aborted)
          setError(
            t(
              'Could not scan this clip. Pause near the problem and use Find changes.',
              '这段录屏自动扫描失败。请在问题附近暂停，再点“提取变化画面”。',
            ),
          )
      }
    })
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
        review(result)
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
    const example = clip.sample === 'switch' && selection.changed && selection.guide.steps.length === 3
    const fields = draft ?? (example ? sampleReport(locale) : blankDraft)
    const { flash } = selection
    const notice = flash
      ? [
          t('Possible flash at ', '疑似闪烁位置 ') + stamp(flash.time),
          t('Sample spacing ≈ ', '取样间隔约 ') + Math.round(flash.interval * 1000) + ' ms',
          example
            ? t('Example with prewritten notes. Check the frames.', '说明为示例预填内容，请核对画面。')
            : t('Check all three frames before sharing.', '分享前请核对三个画面。'),
        ].join(' · ')
      : !selection.changed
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
          setSelection({ ...selection, guide: { ...selection.guide, title: value } })
        }}
        update={setDraft}
        changeCredit={setCredit}
        back={() => {
          notes.current.set(flash?.time ?? 'manual', { title: selection.guide.title, draft })
          returnTo.current = flash?.time
          if (flash) position.current = flash.time
          // Disable all seek controls on the very first render of the new preview.
          setReady(false)
          setSelection(undefined)
        }}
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
              {inbox
                ? t('Example · One message, two flashes', '示例 · 一次发送，两处闪烁')
                : clip.sample
                  ? t('Example · Watch the first switch', '示例 · 留意第一个开关')
                  : clip.file.name}
            </strong>
            <p>
              {stills
                ? t(
                    'Playback is unavailable. Drag the slider to inspect individual frames.',
                    '播放器无法播放。拖动时间条，逐帧查看。',
                  )
                : inbox
                  ? t(
                      'Scan the recording, then inspect each time below.',
                      '点击“自动查找闪烁”，再选一个时间查看对照图。',
                    )
                  : t(
                      'Pause near the problem or scan the whole clip below.',
                      '在问题附近暂停，或在下方扫描整段录屏。',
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
        <div className="moment-scan" ref={results} tabIndex={-1}>
          <div role="status">
            {scan ? (
              <p>
                {scan.flashes.length
                  ? t('Check a possible flash', '核对疑似闪烁') + ' (' + scan.flashes.length + ')'
                  : t(
                      'No clear flash found. Choose a time below.',
                      '未找到明显的闪烁。可以在下方手动选时间。',
                    )}
                {' · '}
                {t('Sampled about every ', '约每 ')}
                {Math.round(scan.interval * 1000)}
                {t(' ms', ' 毫秒取样')}
              </p>
            ) : (
              <p>
                {t(
                  'Find brief changes across the clip. No uploads.',
                  '本机扫描整段录屏，找出短暂变化又恢复的画面。',
                )}
              </p>
            )}
          </div>
          {scan ? (
            scan.flashes.length > 0 && (
              <div className="flash-matches">
                {scan.flashes.map((event) => (
                  <button
                    key={event.at}
                    aria-label={stamp(event.at) + ' · ' + areaName(event.spot, locale)}
                    title={areaName(event.spot, locale)}
                    className="button small"
                    disabled={!ready}
                    onClick={() => search(event)}
                  >
                    <span className="flash-location" aria-hidden="true">
                      <i style={{ left: event.spot.x * 100 + '%', top: event.spot.y * 100 + '%' }} />
                    </span>
                    {stamp(event.at)}
                  </button>
                ))}
              </div>
            )
          ) : (
            <button
              className={inbox ? 'button primary' : 'button'}
              disabled={!ready}
              onClick={() => search()}
            >
              <ScanSearch size={17} />
              {t('Scan for flashes', '自动查找闪烁')}
            </button>
          )}
        </div>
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
            'Up to 6 frames for a PNG or Markdown report.',
            '最多选出 6 个画面，可导出 PNG 或 Markdown 报告。',
          )}
        </p>
      </div>
      <div className="dialog-actions">
        {!clip.sample ? (
          <button className="text-button" onClick={() => choose(sample(inboxExample))}>
            <Film size={16} />
            {t('Use example', '使用示例')}
          </button>
        ) : (
          <button className="text-button" onClick={() => choose(sample(!inbox))}>
            <Film size={16} />
            {inbox ? t('Switch example', '开关示例') : t('Chat example', '聊天示例')}
          </button>
        )}
        <button
          className={inbox ? 'button' : 'button primary'}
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
