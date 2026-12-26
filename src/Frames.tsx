import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, LoaderCircle, Pause, Play, Plus, Replace } from 'lucide-react'
import { downloadFile } from './images'
import { frameAt } from './media'
import { connectPreview, StillPreview, useStillFrame } from './VideoPreview'
import { bilingual, clamp, clock } from './model'
import { Modal } from './ui'
import type { VideoSource } from './imports'
import type { Frame, Locale, Step } from './types'

interface Props {
  step: Step
  source: VideoSource
  locale: Locale
  close: () => void
  apply: (frame: Frame, mode: 'replace' | 'insert') => void
  allowInsert: boolean
}

export function Frames({ step, source, locale, close, apply, allowInsert }: Props) {
  const t = bilingual(locale)
  const video = useRef<HTMLVideoElement>(null)
  const [time, setTime] = useState(step.time ?? 0)
  const [playing, play] = useState(false)
  const [stills, showStills] = useState(false)
  const [ready, setReady] = useState(false)
  const snapshot = useStillFrame(stills ? source.file : undefined, time)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const status = useRef<AbortController | null>(null)
  useEffect(() => {
    const el = video.current!
    const controller = new AbortController()
    showStills(false)
    setReady(false)
    setTime(step.time ?? 0)
    connectPreview(el, source.file, step.time ?? 0, controller.signal, () => {
      play(false)
      setError('')
      showStills(true)
    })
      .then(() => {
        if (!controller.signal.aborted) setReady(true)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(t('Could not play this video.', '无法播放视频。'))
      })
    return () => {
      controller.abort()
      status.current?.abort()
    }
  }, [source, step])
  function seek(next: number) {
    const el = video.current!
    el.pause()
    const target = clamp(next, 0, Math.max(0.001, source.duration - 0.001))
    setTime(target)
    if (!stills) el.currentTime = target
  }
  function toggle() {
    const el = video.current!
    if (el.paused) {
      if (el.currentTime > source.duration - 0.01) seek(0)
      el.play().catch(() => setError(t('Could not play this video.', '无法播放视频。')))
    } else el.pause()
  }
  async function capture(mode: 'replace' | 'insert') {
    if (busy || !ready) return
    if (stills) {
      if (snapshot?.frame) apply(snapshot.frame, mode)
      return
    }
    video.current?.pause()
    setBusy(true)
    const controller = (status.current = new AbortController())
    try {
      const frame = await frameAt(source.file, video.current?.currentTime ?? time, controller.signal)
      if (!controller.signal.aborted) apply(frame, mode)
    } catch {
      if (!controller.signal.aborted)
        setError(t('Frame unavailable. Try a different time.', '无法读取该帧，请尝试其他时间。'))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const disabled = busy || !ready || (stills && !snapshot?.frame)
  return (
    <Modal className="frames-modal" locale={locale} title={t('Choose a frame', '选择画面')} close={close}>
      <div className="video-well">
        <video
          hidden={stills}
          playsInline
          muted
          ref={video}
          onTimeUpdate={(e) => {
            if (playing && !stills && e.currentTarget.readyState >= 1) setTime(e.currentTarget.currentTime)
          }}
          onPlay={() => play(true)}
          onPause={() => play(false)}
          onClick={toggle}
          onEnded={() => {
            play(false)
            setTime(source.duration)
          }}
        />
        {stills && <StillPreview result={snapshot} locale={locale} />}
      </div>
      <div className="timeline">
        {stills && (
          <p className="scrub-note">
            {t(
              'Playback is unavailable. Drag the slider to inspect individual frames.',
              '播放器无法播放。拖动时间条，逐帧查看。',
            )}
          </p>
        )}
        <div className="space frame-source">
          <span className="muted">{t('Original recording · Unmasked', '原始录屏 · 未遮挡')}</span>
          {source.captured && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => downloadFile(source.file, source.file.name)}
            >
              <Download size={15} />
              {t('Save original', '保存原始视频')}
            </button>
          )}
        </div>
        <input
          type="range"
          min="0"
          max={source.duration}
          value={time}
          step=".01"
          aria-label={t('Frame time', '画面时间')}
          disabled={busy || !ready}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <div className="space">
          <div className="actions">
            <button
              className="button icon small"
              aria-label={t('Back 0.1s', '后退 0.1 秒')}
              disabled={!ready || busy}
              onClick={() => seek(time - 0.1)}
            >
              <ChevronLeft size={17} />
            </button>
            {!stills && (
              <button
                className="button icon small dark"
                aria-label={playing ? t('Pause', '暂停') : t('Play', '播放')}
                disabled={!ready || busy}
                onClick={toggle}
              >
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
            )}
            <button
              className="button icon small"
              aria-label={t('Forward 0.1s', '前进 0.1 秒')}
              disabled={!ready || busy}
              onClick={() => seek(time + 0.1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <code>
            {clock(time)} / {clock(source.duration)}
          </code>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="dialog-actions">
        {busy && <LoaderCircle size={16} className="spin" />}
        <button className="button" disabled={disabled || !allowInsert} onClick={() => capture('insert')}>
          <Plus size={17} />
          {t('Insert after', '在后面插入')}
        </button>
        <button className="button dark" disabled={disabled} onClick={() => capture('replace')}>
          <Replace size={16} />
          {t('Replace frame', '替换画面')}
        </button>
      </div>
    </Modal>
  )
}
