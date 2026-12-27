import { useEffect, useState } from 'react'
import { frameAt, loadPlayback } from './media'
import { playbackSource, recordingTrack } from './media/webm'
import { supportsTrack } from './media/decoder'
import { bilingual } from './model'
import type { Frame, Locale } from './types'

// A browser may decode individual VP8 pictures correctly and still fail to
// load or seek the original stream. Keep the native player when it works.
export async function connectPreview(
  video: HTMLVideoElement,
  file: File,
  initial: number,
  signal: AbortSignal,
  showStills: () => void,
) {
  const track = recordingTrack(file)
  const canScrub = track && (await supportsTrack(track))
  signal.throwIfAborted()
  const media = playbackSource(file)
  const url = URL.createObjectURL(media)
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout>
  function detach() {
    if (controller.signal.aborted) return
    clearTimeout(timer)
    signal.removeEventListener('abort', detach)
    controller.abort()
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
  function fallback() {
    if (controller.signal.aborted) return
    detach()
    showStills()
  }
  function guard() {
    clearTimeout(timer)
    timer = setTimeout(fallback, 2000)
  }
  function ready() {
    if (!video.seeking && video.readyState >= 2) clearTimeout(timer)
  }
  signal.addEventListener('abort', detach, { once: true })
  if (canScrub) {
    const options = { signal: controller.signal }
    video.addEventListener('error', fallback, options)
    video.addEventListener('seeking', guard, options)
    video.addEventListener('waiting', guard, options)
    video.addEventListener('seeked', ready, options)
    video.addEventListener('canplay', ready, options)
    video.addEventListener('playing', ready, options)
    guard()
  }
  try {
    await loadPlayback(video, url, media !== file, controller.signal)
    if (!controller.signal.aborted) {
      video.currentTime = initial
      if (canScrub) {
        guard()
        ready()
      }
    }
  } catch (error) {
    signal.throwIfAborted()
    if (!canScrub) {
      detach()
      throw error
    }
    fallback()
  }
}

type Result = { file: File; time: number; frame?: Frame }
export function useStillFrame(file: File | undefined, time: number) {
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    if (!file) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const frame = await frameAt(file, time, controller.signal)
        if (!controller.signal.aborted) setResult({ file, time, frame })
      } catch {
        if (!controller.signal.aborted) setResult({ file, time })
      }
    }, 70)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [file, time])
  return result?.file === file && result?.time === time ? result : undefined
}

export function StillPreview({ result, locale }: { result?: Result; locale: Locale }) {
  const t = bilingual(locale)
  return (
    <div className="still-preview" aria-busy={!result}>
      {result?.frame ? (
        <img src={result.frame.src} alt={t('Selected video frame', '选中的录屏画面')} />
      ) : result ? (
        <span role="alert">
          {t('Frame unavailable. Try a different time.', '无法读取该帧，请尝试其他时间。')}
        </span>
      ) : (
        <span>{t('Loading frame…', '正在读取画面…')}</span>
      )}
    </div>
  )
}
