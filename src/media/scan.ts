import { SCAN_HEIGHT, SCAN_WIDTH, thumbnail, type Sample } from './detection'

type Collect = (index: number, time: number) => void

// Sequential decoding helps recordings with distant keyframes. Keep partially
// collected samples if playback stalls, the tab is hidden, or autoplay is denied.
async function playThrough(
  video: HTMLVideoElement,
  times: number[],
  rate: number,
  collect: Collect,
  signal?: AbortSignal,
) {
  const step = times[1] - times[0]
  const end = times.at(-1)!
  await new Promise<void>((resolve, reject) => {
    let stopped = false
    let callback: number | undefined
    let watchdog: ReturnType<typeof setTimeout>
    let last = -1,
      hits = 0
    const timeout = setTimeout(stop, 2500 + (end * 1600) / rate)
    function stop(error?: unknown) {
      if (stopped) return
      stopped = true
      clearTimeout(timeout)
      clearTimeout(watchdog)
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      video.removeEventListener('ended', fallback)
      video.removeEventListener('error', fallback)
      document.removeEventListener('visibilitychange', fallback)
      signal?.removeEventListener('abort', abort)
      video.pause()
      video.playbackRate = 1
      if (error) reject(error)
      else resolve()
    }
    function fallback() {
      stop()
    }
    function abort() {
      stop(new DOMException('Video processing cancelled.', 'AbortError'))
    }
    function request() {
      clearTimeout(watchdog)
      watchdog = setTimeout(fallback, 1800)
      callback = video.requestVideoFrameCallback(onFrame)
    }
    function onFrame(_: number, { mediaTime }: VideoFrameCallbackMetadata) {
      if (stopped) return
      const index = Math.round((mediaTime - times[0]) / step)
      try {
        if (index >= 0 && index < times.length) {
          // An offset inside the decoded frame avoids a seek exactly on a rounded PTS.
          collect(index, Math.min(mediaTime + 0.002, end))
          if (index !== last) ++hits
          last = index
        }
        // Sparse sources are cheaper to finish via seeks than by waiting through gaps.
        if (mediaTime >= end || (index >= 20 && hits < index * 0.45)) return stop()
        if (!stopped) request()
      } catch (error) {
        stop(error)
      }
    }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) return abort()
    document.addEventListener('visibilitychange', fallback)
    video.addEventListener('ended', fallback)
    video.addEventListener('error', fallback)
    try {
      video.playbackRate = rate
      request()
      video.play().catch(fallback)
    } catch {
      stop()
    }
  })
}

export async function readSamples(
  video: HTMLVideoElement,
  context: CanvasRenderingContext2D,
  times: number[],
  seek: (time: number) => Promise<number>,
  progress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Sample[]> {
  const samples = new Array<Sample>(times.length)
  let collected = 0
  function collect(index: number, time: number) {
    const existing = samples[index]
    const target = times[index]
    if (existing && Math.abs(existing.time - target) <= Math.abs(time - target)) return
    context.drawImage(video, 0, 0, SCAN_WIDTH, SCAN_HEIGHT)
    samples[index] = thumbnail(context.getImageData(0, 0, SCAN_WIDTH, SCAN_HEIGHT).data, time)
    if (!existing) progress((0.8 * ++collected) / times.length)
  }

  // On short clips use ordered, exact seeks. At high playback rates a busy
  // compositor can skip a whole interaction or deliver its callback late.
  if (
    times.at(-1)! >= 15 &&
    document.visibilityState === 'visible' &&
    typeof video.requestVideoFrameCallback === 'function'
  ) {
    const last = times.length - 1
    const rate = Math.max(4, Math.min(12, Math.floor((times[1] - times[0]) * 36)))
    // Measure this particular file and decoder, not a codec or browser name.
    const start = performance.now()
    for (const i of [0, Math.round(last / 3), Math.round((2 * last) / 3), last]) {
      collect(i, await seek(times[i]))
    }
    const seekEstimate = ((performance.now() - start) / collected) * (times.length - collected)
    if (seekEstimate > (times[last] * 1200) / rate && document.visibilityState === 'visible') {
      await seek(0)
      await playThrough(video, times, rate, collect, signal)
    }
  }
  // Every missed slot, including any dropped by the compositor, gets an accurate seek.
  for (let i = 0; i < times.length; ++i) {
    if (!samples[i]) collect(i, await seek(times[i]))
  }
  return samples
}
