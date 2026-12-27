import { MAX_STEPS, type Detail, type Frame } from '../types'
import {
  sampleTimes,
  SCAN_HEIGHT,
  SCAN_WIDTH,
  selectScenes,
  thumbnail,
  type Sample,
  type Scene,
} from './detection'
import { paintAfterSeek, readSamples, waitForPicture } from './scan'
import { indexRecording, recordingTrack, type WebMTrack } from './webm'
import { decodeFrames, DecoderUnavailable, supportsTrack } from './decoder'
import { simpleVP9 } from './simple-vp9'
import { momentTimes, selectMoments, type Moment } from './moment'
import { FlashSearch, flashPlan, type Flash } from './flashes'

export type DetectOptions = {
  detail?: Detail
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  maxSteps?: number
}

type NativeSource = { video: HTMLVideoElement; duration: number; signal?: AbortSignal; started?: boolean }
type Source = NativeSource | { file: Blob; track: WebMTrack; duration: number; signal?: AbortSignal }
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
  ready: (event?: Event) => boolean,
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
    function inspect(event?: Event) {
      try {
        check(signal)
        if (video.error) throw new Error(decodeError)
        if (ready(event)) finish()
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
  const media = webm ? await indexRecording(file, signal) : file
  const track = recordingTrack(file)
  if (track && (await supportsTrack(track))) {
    check(signal)
    try {
      return await read({ file, track, duration: track.duration, signal })
    } catch (error) {
      // Support probes do not guarantee a working decoder for a specific file.
      // Retry native playback for codec errors only.
      if (!(error instanceof DecoderUnavailable)) throw error
    }
  }
  check(signal)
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

function boundedTime(time: number, duration: number) {
  return Math.max(0, Math.min(time, duration - Math.min(0.001, duration / 2)))
}

async function seek(source: NativeSource, time: number) {
  const { video, duration, signal } = source
  const target = boundedTime(time, duration)
  // WebKit can complete a seek during initial loading while still painting
  // the opening picture. Let the first frame reach the compositor before
  // jumping away, even when loadedmetadata already reports readyState 4.
  if (!source.started && target > 0 && video.currentTime === 0 && !video.seeking) {
    await waitForPicture(video, 80, signal)
  }
  source.started = true
  const move = video.currentTime !== target || video.seeking
  let landed = !move
  await waitFor(
    video,
    signal,
    // Chromium can report the new time and readyState in timeupdate before
    // dispatching seeked. Don't sample or start the next seek on that event.
    ['seeked', 'loadeddata', 'canplay'],
    (event) => {
      if (event?.type === 'seeked') landed = true
      return landed && !video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - target) <= 0.11
    },
    () => {
      // Setting currentTime requests an accurate seek. fastSeek can land at a different keyframe.
      if (move) video.currentTime = target
    },
  )
  check(signal)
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

async function scan(
  source: Source,
  times: number[],
  progress: (fraction: number) => void,
  mode: 'auto' | 'seek',
) {
  const context = canvasContext(SCAN_WIDTH, SCAN_HEIGHT, true)
  try {
    if ('video' in source) {
      return await readSamples(
        source.video,
        context,
        times,
        (time) => seek(source, time),
        progress,
        source.signal,
        mode,
      )
    }
    const samples: Sample[] = []
    await decodeFrames(
      source.file,
      source.track,
      times,
      (frame, i) => {
        context.drawImage(frame, 0, 0, SCAN_WIDTH, SCAN_HEIGHT)
        samples.push(thumbnail(context.getImageData(0, 0, SCAN_WIDTH, SCAN_HEIGHT).data, times[i]))
        progress((0.8 * (i + 1)) / times.length)
      },
      source.signal,
    )
    return samples
  } finally {
    context.canvas.width = 0
  }
}

function outputCanvas(w: number, h: number) {
  const scale = Math.min(1, 1920 / Math.max(w, h))
  return canvasContext(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
}

async function capture(source: Source, scenes: Scene[], progress?: (count: number) => void) {
  const frames: Frame[] = []
  const times = scenes.map((scene) => boundedTime(scene.time, source.duration))
  function save(context: CanvasRenderingContext2D, i: number) {
    const { width, height } = context.canvas
    const src = context.canvas.toDataURL('image/jpeg', 0.94)
    if (!src.startsWith('data:image/')) throw new Error('Could not encode this frame. Try a smaller video.')
    const frame: Frame = { src, time: times[i], width, height }
    if (scenes[i].hint) frame.hint = scenes[i].hint
    frames.push(frame)
    progress?.(frames.length)
    check(source.signal)
  }
  if ('video' in source) {
    for (const [i, time] of times.entries()) {
      await seek(source, time)
      // Screen recordings can change resolution after a window resize.
      const context = outputCanvas(source.video.videoWidth, source.video.videoHeight)
      try {
        await paintAfterSeek(source.video, context, source.signal)
        save(context, i)
      } finally {
        context.canvas.width = 0
      }
    }
  } else {
    const context = outputCanvas(source.track.width, source.track.height)
    try {
      await decodeFrames(
        source.file,
        source.track,
        times,
        (frame, i) => {
          context.drawImage(frame, 0, 0, context.canvas.width, context.canvas.height)
          save(context, i)
        },
        source.signal,
      )
    } finally {
      context.canvas.width = 0
    }
  }
  return frames
}

export async function frameAt(file: Blob, time: number, signal?: AbortSignal): Promise<Frame> {
  if (!Number.isFinite(time)) throw new RangeError('Frame time must be a finite number of seconds.')
  return open(file, signal, async (source) => (await capture(source, [{ time }]))[0])
}

export async function videoDuration(file: Blob, signal?: AbortSignal) {
  return open(file, signal, async (source) => source.duration)
}

function reporter(signal: AbortSignal | undefined, onProgress?: DetectOptions['onProgress']) {
  let last = -1
  return (fraction: number) => {
    check(signal)
    if (fraction > last) {
      last = fraction
      onProgress?.(fraction)
    }
    check(signal)
  }
}

// Decode dense WebM thumbnails in timestamp order where possible.
// Full-size exports keep the same reader as an explicit list of times.
async function denseScan<T>(file: Blob, source: Source, scanFrames: (source: Source) => Promise<T>) {
  const { signal, duration } = source
  // In windowed WebKitGTK the VP9 support query itself can close the page
  // before a decoder is created. Keep the already-open native player there.
  const webkitGTK = 'WebKitPoint' in window && navigator.platform.startsWith('Linux')
  if ('video' in source && !webkitGTK && typeof VideoDecoder === 'function') {
    const track = await simpleVP9(file, duration, signal)
    if (track && (await supportsTrack(track))) {
      try {
        return await scanFrames({ file, track, duration, signal })
      } catch (error) {
        if (!(error instanceof DecoderUnavailable)) throw error
      }
    }
  }
  return scanFrames(source)
}

export async function locateFlashes(file: Blob, options: Pick<DetectOptions, 'signal' | 'onProgress'> = {}) {
  const { signal, onProgress } = options
  const progress = reporter(signal, onProgress)
  progress(0)
  async function searchSource(source: Source) {
    const { sampled, interval, batches } = flashPlan(source.duration)
    const search = new FlashSearch()
    let offset = 0
    for (const times of batches()) {
      const part = (value: number) => progress((offset + value * times.length) / sampled)
      const batch = await scan(source, times, part, 'auto')
      search.add(batch, offset + batch.length === sampled, signal)
      offset += batch.length
      progress(offset / sampled)
    }
    return { flashes: search.results(), sampled, duration: source.duration, interval }
  }
  return open(file, signal, (source) => denseScan(file, source, searchSource))
}

export async function inspectFlash(file: Blob, event: Flash, signal?: AbortSignal) {
  return open(file, signal, async (source) => {
    const times = [event.before, event.at, event.after]
    if (
      !times.every(Number.isFinite) ||
      event.before < 0 ||
      event.before >= event.at ||
      event.at >= event.after ||
      event.after > source.duration
    )
      throw new RangeError('Invalid flash times.')
    return capture(
      source,
      times.map((time) => ({ time })),
    )
  })
}

export async function inspectMoment(
  file: Blob,
  options: Moment & Pick<DetectOptions, 'signal' | 'maxSteps' | 'onProgress'>,
) {
  const { signal, maxSteps = 6, onProgress } = options
  const progress = reporter(signal, onProgress)
  progress(0)
  return open(file, signal, async (source) => {
    const times = momentTimes(source.duration, options)
    const sample = (reader: Source) => scan(reader, times, progress, 'seek')
    // A manual search covers at most six seconds. Avoid indexing a whole
    // long or high-bitrate recording just to look around the playhead.
    const samples =
      source.duration <= 60 && file.size <= 32 * 1024 * 1024
        ? await denseScan(file, source, sample)
        : await sample(source)
    const scenes = selectMoments(samples, options.time, Math.min(maxSteps, 6))
    const frames = await capture(source, scenes.selected, (n) =>
      progress(0.8 + (0.2 * n) / scenes.selected.length),
    )
    return { frames, duration: source.duration, sampled: times.length, changed: scenes.changed }
  })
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
  const progress = reporter(signal, onProgress)
  progress(0)
  return open(file, signal, async (source) => {
    const { duration } = source
    const times = sampleTimes(duration, detail)
    const samples = await scan(source, times, progress, 'auto')
    const scenes = selectScenes(samples, detail, limit)
    progress(0.84)
    const frames = await capture(source, scenes, (n) =>
      progress(n === scenes.length ? 1 : 0.84 + (0.16 * n) / scenes.length),
    )
    return { frames, duration, sampled: times.length }
  })
}
