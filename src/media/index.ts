import { MAX_STEPS, type Detail, type Frame } from '../types'
import { sampleTimes, SCAN_HEIGHT, SCAN_WIDTH, selectScenes } from './detection'
import { readSamples } from './scan'
import { indexRecording } from './webm'

export type DetectOptions = {
  detail?: Detail
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  maxSteps?: number
}

type Source = { video: HTMLVideoElement; duration: number; signal?: AbortSignal }
const decodeError = 'Could not read this video. Try an H.264 MP4 or a WebM that plays in this browser.'

function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Video processing cancelled.', 'AbortError')
}

// Register before changing src/currentTime, including on cached seeks. Every exit
// removes the media, abort and timeout handlers.
function waitFor(
  video: HTMLVideoElement,
  signal: AbortSignal | undefined,
  events: string[],
  ready: () => boolean,
  start: () => void,
  poll = false,
): Promise<void> {
  check(signal)
  return new Promise((resolve, reject) => {
    function finish(error?: unknown) {
      clearTimeout(timer)
      clearInterval(interval)
      for (const event of events) video.removeEventListener(event, inspect)
      video.removeEventListener('error', inspect)
      signal?.removeEventListener('abort', inspect)
      if (error) reject(error)
      else resolve()
    }
    function inspect() {
      try {
        check(signal)
        if (video.error) throw new Error(decodeError)
        if (ready()) finish()
      } catch (error) {
        finish(error)
      }
    }
    const timer = setTimeout(
      () => finish(new Error('Video decoding timed out. Try a shorter clip or a different encoding.')),
      20_000,
    )
    const interval = poll ? setInterval(inspect, 50) : undefined
    for (const event of events) video.addEventListener(event, inspect)
    video.addEventListener('error', inspect)
    signal?.addEventListener('abort', inspect, { once: true })
    try {
      start()
      inspect()
    } catch (error) {
      finish(error)
    }
  })
}

export function loadPlayback(video: HTMLVideoElement, url: string, indexed: boolean, signal?: AbortSignal) {
  video.preload = 'auto'
  return waitFor(
    video,
    signal,
    ['loadedmetadata', 'loadeddata', 'progress', 'suspend'],
    () => {
      if (video.readyState < 1) return false
      if (!indexed) return true
      // Firefox initially clamps seeks to the buffered prefix of a recording.
      // Its seekable range can expand *after* the last progress/suspend event.
      const ranges = video.seekable
      return ranges.length > 0 && ranges.end(ranges.length - 1) >= video.duration - 0.001
    },
    () => {
      video.src = url
    },
    indexed,
  )
}

async function open<T>(
  file: Blob,
  signal: AbortSignal | undefined,
  read: (source: Source) => Promise<T>,
): Promise<T> {
  check(signal)
  if (!file.size) throw new Error('The selected video is empty.')
  // Only allow self-contained video containers. A playlist could make the native
  // media element request remote segments despite its blob: source URL.
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  check(signal)
  const head = String.fromCharCode(...bytes)
  const webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3
  const mp4 = /^(ftyp|moov|wide|free|skip|mdat)$/.test(head.slice(4, 8))
  if (!(webm || mp4 || head.startsWith('OggS') || (head.startsWith('RIFF') && head.endsWith('AVI ')))) {
    throw new Error(decodeError)
  }
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  // WebKit can report successful seeks yet paint black if the video is detached,
  // hidden or outside the viewport. Keep a transparent pixel in its render tree.
  video.inert = true
  Object.assign(video.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
  })
  const media = webm ? await indexRecording(file, signal) : file
  check(signal)
  const url = URL.createObjectURL(media)
  try {
    document.body.append(video)
    await loadPlayback(video, url, media !== file, signal)
    if (!video.videoWidth || !video.videoHeight) throw new Error('This file has no playable video track.')

    const known = () => Number.isFinite(video.duration) && video.duration > 0
    if (!known()) {
      // MediaRecorder WebM often has no duration field. Seeking to the end lets
      // the browser read its final timestamp without playing the recording.
      await waitFor(
        video,
        signal,
        ['durationchange', 'seeked'],
        () => !video.seeking && (known() || (video.currentTime > 0 && video.currentTime < 1e9)),
        () => {
          video.currentTime = 1e9
        },
      )
    }
    const duration = known() ? video.duration : video.currentTime
    if (!Number.isFinite(duration) || duration <= 0 || duration >= 1e9) throw new Error(decodeError)
    // Some engines expose only the first fragment of a MediaRecorder MP4 as
    // seekable, despite buffering the rest. Never silently export that fragment.
    const buffered = video.buffered
    const seekable = video.seekable
    if (
      buffered.length &&
      seekable.length &&
      buffered.end(buffered.length - 1) >
        Math.max(duration, seekable.end(seekable.length - 1)) + Math.max(0.3, duration * 0.05)
    ) {
      throw new Error(
        'This browser can only seek part of the recording. Try Chrome or re-export it as a standard MP4.',
      )
    }
    return await read({ video, duration, signal })
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    URL.revokeObjectURL(url)
  }
}

// A seek can finish before a busy compositor has replaced the previous image.
// An image may legitimately cover a long interval in low-frame-rate recordings.
async function waitForFrame(video: HTMLVideoElement, target: number, signal?: AbortSignal) {
  if (typeof VideoFrame !== 'function') return
  for (const delay of [0, 4, 12, 20]) {
    try {
      const frame = new VideoFrame(video)
      const lag = target - frame.timestamp / 1e6
      const coverage = Math.max(0.1, (frame.duration ?? 0) / 1e6 + 0.002)
      frame.close()
      if (lag >= -0.01 && lag < coverage) return
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'InvalidStateError')) return
    }
    await new Promise<void>((resolve) => setTimeout(resolve, delay))
    check(signal)
  }
}

async function seek({ video, duration, signal }: Source, time: number) {
  const target = Math.max(0, Math.min(time, duration - Math.min(0.001, duration / 2)))
  const move = video.currentTime !== target || video.seeking
  await waitFor(
    video,
    signal,
    // Chromium can report the new time and readyState in timeupdate before
    // dispatching seeked. Don't sample or start the next seek on that event.
    move ? ['seeked'] : ['loadeddata', 'canplay'],
    () => !video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - target) <= 0.11,
    () => {
      // Setting currentTime requests an accurate seek. fastSeek can land at a different keyframe.
      if (move) video.currentTime = target
    },
  )
  check(signal)
  await waitForFrame(video, target, signal)
  return target
}

function canvasContext(width: number, height: number, readOften = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: readOften })
  if (!context) throw new Error('Not enough memory to draw this frame. Try a smaller video.')
  context.imageSmoothingQuality = readOften ? 'medium' : 'high'
  return context
}

async function capture(source: Source, time: number): Promise<Frame> {
  const at = await seek(source, time)
  const { video } = source
  const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight))
  const width = Math.max(1, Math.round(video.videoWidth * scale))
  const height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvasContext(width, height)
  try {
    context.drawImage(video, 0, 0, width, height)
    const src = context.canvas.toDataURL('image/jpeg', 0.94)
    if (!src.startsWith('data:image/')) throw new Error('Could not encode this frame. Try a smaller video.')
    return { src, time: at, width, height }
  } finally {
    context.canvas.width = 0
  }
}

export async function frameAt(file: Blob, time: number, signal?: AbortSignal): Promise<Frame> {
  if (!Number.isFinite(time)) throw new RangeError('Frame time must be a finite number of seconds.')
  return open(file, signal, (source) => capture(source, time))
}

export async function detectVideo(
  file: Blob,
  options: DetectOptions = {},
): Promise<{
  frames: Frame[]
  duration: number
  sampled: number
}> {
  const { detail = 'balanced', signal, onProgress, maxSteps = 24 } = options
  const limit = Number.isFinite(maxSteps) ? Math.min(MAX_STEPS, Math.max(1, Math.floor(maxSteps))) : 24
  function progress(fraction: number) {
    check(signal)
    onProgress?.(fraction)
    check(signal)
  }
  progress(0)
  return open(file, signal, async (source) => {
    const { video, duration } = source
    const times = sampleTimes(duration, detail)
    const context = canvasContext(SCAN_WIDTH, SCAN_HEIGHT, true)
    let scenes
    try {
      const samples = await readSamples(video, context, times, (time) => seek(source, time), progress, signal)
      scenes = selectScenes(samples, detail, limit)
      Object.assign(window, {
        scans: samples.map(({ time, pixels }) => {
          const tab = [115, 220, 350].filter(
            (x) => pixels[31 * SCAN_WIDTH + Math.floor((x * SCAN_WIDTH) / 800)] >>> 11 < 13,
          )
          let sum = 0
          for (const pixel of pixels) sum = (sum * 31 + pixel) | 0
          return [Math.round(time * 1000), tab.join('+'), sum.toString(16)]
        }),
      })
    } finally {
      context.canvas.width = 0
    }
    progress(0.84)
    const frames: Frame[] = []
    for (const scene of scenes) {
      const frame = await capture(source, scene.time)
      if (scene.hint) frame.hint = scene.hint
      frames.push(frame)
      progress(frames.length === scenes.length ? 1 : 0.84 + (0.16 * frames.length) / scenes.length)
    }
    return { frames, duration, sampled: times.length }
  })
}
