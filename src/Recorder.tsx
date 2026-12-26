import { useEffect, useRef, useState } from 'react'
import { Circle, Square, Trash2 } from 'lucide-react'
import { bilingual, clock, formatSize } from './model'
import type { Locale } from './types'

export function canRecord() {
  return typeof window.MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia
}

export async function screenStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 15, max: 30 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  })
}

export function Recorder({
  locale,
  stream,
  finish,
  fail,
}: {
  locale: Locale
  stream: MediaStream
  finish: (file?: File) => void
  fail: (error: unknown) => void
}) {
  const t = bilingual(locale)
  const ref = useRef<MediaRecorder | null>(null)
  const cancelled = useRef(false)
  const [elapsed, setElapsed] = useState(0)
  const [size, setSize] = useState(0)
  useEffect(() => {
    const chunks: Blob[] = []
    let total = 0
    let active = true,
      failed = false
    let timer: number | undefined
    const stopTracks = () => stream.getTracks().forEach((track) => track.stop())
    const onError = (e: unknown) => {
      if (!active || failed) return
      failed = true
      stopTracks()
      fail(e)
    }
    try {
      const mimeType = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((m) =>
        MediaRecorder.isTypeSupported(m),
      )
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 5_000_000,
      })
      ref.current = recorder
      const start = performance.now()
      function stop() {
        if (recorder.state !== 'inactive') recorder.stop()
      }
      stream.getVideoTracks().forEach((track) => track.addEventListener('ended', stop, { once: true }))
      recorder.ondataavailable = (e) => {
        if (e.data.size && active) {
          chunks.push(e.data)
          total += e.data.size
          setSize(total)
          if (total >= 256 * 1024 * 1024) stop()
        }
      }
      recorder.onstop = () => {
        stopTracks()
        if (!active || failed) return
        if (cancelled.current) return finish()
        if (!total) {
          onError(
            new Error(
              t(
                'The recording was empty. Try recording a few seconds.',
                '未捕获到画面，请尝试录制几秒后再停止。',
              ),
            ),
          )
          return
        }
        const type = recorder.mimeType.split(';')[0] || chunks[0].type.split(';')[0] || 'video/webm'
        finish(new File(chunks, 'recording.' + (type.includes('mp4') ? 'mp4' : 'webm'), { type }))
      }
      recorder.onerror = () =>
        onError(
          new Error(
            t('Recording failed. Try a shorter window capture.', '录制失败，请尝试录制一段较短的窗口视频。'),
          ),
        )
      recorder.start(800)
      timer = window.setInterval(() => {
        const seconds = (performance.now() - start) / 1000
        setElapsed(seconds)
        if (seconds >= 600) stop()
      }, 250)
    } catch (e) {
      onError(e)
    }
    return () => {
      active = false
      clearInterval(timer)
      if (ref.current?.state === 'recording') ref.current.stop()
      stopTracks()
    }
  }, [stream])
  function stop(discard = false) {
    if (!ref.current || ref.current.state === 'inactive') return
    cancelled.current = discard
    ref.current.stop()
  }
  return (
    <aside className="record-panel" role="region" aria-label={t('Recording', '录制中')}>
      <div className="record-status">
        <Circle size={12} fill="#ff5739" color="#ff5739" />
        <strong>{t('Recording', '正在录屏')}</strong>
        <code>{clock(elapsed, false)}</code>
        <span>{formatSize(size)}</span>
      </div>
      <span>{t('No audio · Stops at 10 min or 256 MB', '不录音 · 10 分钟或 256 MB 后停止')}</span>
      <div className="actions">
        <button className="button small" onClick={() => stop(true)}>
          <Trash2 size={15} />
          {t('Discard', '舍弃')}
        </button>
        <button className="button small primary" onClick={() => stop()}>
          <Square size={13} fill="currentColor" />
          {t('Stop & extract', '停止并提取')}
        </button>
      </div>
    </aside>
  )
}
