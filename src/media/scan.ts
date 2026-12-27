import { SCAN_HEIGHT, SCAN_WIDTH, thumbnail, type Sample } from './detection'

type Collect = (index: number, time: number) => void

// Do not hang on a paused or background video that never presents.
// WebKit can expose only a playback clock, without a VideoFrame duration.
export async function waitForPicture(video: HTMLVideoElement, limit: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  await new Promise<void>((resolve) => {
    let token: number | undefined
    function done() {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', done)
      if (token !== undefined) video.cancelVideoFrameCallback(token)
      resolve()
    }
    const timeout = setTimeout(done, limit)
    signal?.addEventListener('abort', done, { once: true })
    if (typeof video.requestVideoFrameCallback === 'function') {
      token = video.requestVideoFrameCallback((_, { mediaTime }) => {
        if (Math.abs(video.currentTime - mediaTime) < 0.1) done()
      })
    }
  })
  signal?.throwIfAborted()
}

// A completed seek and the compositor's current image can disagree. Keep the
// exact frame whose time we inspected until its pixels have been copied.
export async function paintAfterSeek(
  video: HTMLVideoElement,
  context: CanvasRenderingContext2D,
  signal?: AbortSignal,
) {
  const { width, height } = context.canvas
  if (typeof VideoFrame === 'function') {
    const delays = [0, 4, 12, 20, 40]
    for (let attempt = 0; attempt <= delays.length; ++attempt) {
      if (attempt) {
        await new Promise<void>((resolve) => setTimeout(resolve, delays[attempt - 1]))
        signal?.throwIfAborted()
      }
      let frame: VideoFrame
      try {
        frame = new VideoFrame(video)
      } catch (error) {
        // The first image in a newly opened video can still be unavailable.
        if (!(error instanceof DOMException && error.name === 'InvalidStateError')) break
        if (attempt === delays.length) throw new Error('The browser did not render this video frame.')
        continue
      }
      try {
        // Some engines omit duration and report a timestamp on a different clock.
        if (frame.duration === null || !Number.isFinite(frame.timestamp)) break
        const lag = video.currentTime - frame.timestamp / 1e6
        // A 33 ms picture left behind by a previous seek is already stale
        // on our 40 ms scan grid. Allow rounding at timestamp boundaries,
        // reserving the wider tolerance for decoders reporting no length.
        const span = frame.duration > 0 ? frame.duration / 1e6 + 0.002 : 0.1
        // Sparse recordings may legitimately hold a picture for longer.
        if (attempt < delays.length && (lag < -0.002 || lag >= span)) continue
        context.drawImage(frame, 0, 0, width, height)
        return
      } finally {
        frame.close()
      }
    }
  }
  // A browser without comparable timestamps can still notify us when it
  // presents the sought frame. A paused or hidden video may never do so.
  if (document.visibilityState === 'visible') await waitForPicture(video, 40, signal)
  context.drawImage(video, 0, 0, width, height)
}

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
    const timeout = setTimeout(stop, 2500 + ((end - times[0]) * 1600) / rate)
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
  mode: 'auto' | 'seek' = 'auto',
): Promise<Sample[]> {
  const samples = new Array<Sample>(times.length)
  let collected = 0
  function record(index: number, time: number) {
    const first = !samples[index]
    samples[index] = thumbnail(context.getImageData(0, 0, SCAN_WIDTH, SCAN_HEIGHT).data, time)
    if (first) progress((0.8 * ++collected) / times.length)
  }
  async function sampleAt(index: number) {
    const at = await seek(times[index])
    await paintAfterSeek(video, context, signal)
    record(index, at)
  }
  function collect(index: number, time: number) {
    const existing = samples[index]
    const target = times[index]
    if (existing && Math.abs(existing.time - target) <= Math.abs(time - target)) return
    context.drawImage(video, 0, 0, SCAN_WIDTH, SCAN_HEIGHT)
    record(index, time)
  }

  // On short clips use ordered, exact seeks. At high playback rates a busy
  // compositor can skip a whole interaction or deliver its callback late.
  if (
    mode === 'auto' &&
    times.at(-1)! - times[0] >= 15 &&
    document.visibilityState === 'visible' &&
    typeof video.requestVideoFrameCallback === 'function'
  ) {
    const last = times.length - 1
    const rate = Math.max(4, Math.min(12, Math.floor((times[1] - times[0]) * 36)))
    // Measure this particular file and decoder, not a codec or browser name.
    const start = performance.now()
    for (const i of [0, Math.round(last / 3), Math.round((2 * last) / 3), last]) {
      await sampleAt(i)
    }
    const seekEstimate = ((performance.now() - start) / collected) * (times.length - collected)
    if (seekEstimate > ((times[last] - times[0]) * 1200) / rate && document.visibilityState === 'visible') {
      await seek(times[0])
      await playThrough(video, times, rate, collect, signal)
    }
  }
  // Every missed slot, including any dropped by the compositor, gets an accurate seek.
  for (let i = 0; i < times.length; ++i) {
    if (!samples[i]) await sampleAt(i)
  }
  return samples
}
