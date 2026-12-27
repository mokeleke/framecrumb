import type { Packet, WebMTrack } from './webm'

export class DecoderUnavailable extends Error {
  constructor() {
    super('Direct video decoding is unavailable.')
  }
}

type Range = { first: number; last: number }

// Use the picture displayed at each requested instant. Decode the preceding
// keyframe and its dependencies once, skipping unrelated groups entirely.
export function decodePlan(packets: Packet[], seconds: number[]) {
  const ranges: Range[] = []
  const targets = seconds.map((time, i) => {
    if (!Number.isFinite(time) || time < 0 || (i > 0 && time < seconds[i - 1])) {
      throw new RangeError('Video sample times must be non-negative and ordered.')
    }
    const us = Math.round(time * 1e6)
    let left = 0,
      right = packets.length
    while (left + 1 < right) {
      const mid = (left + right) >>> 1
      if (packets[mid].ms * 1000 <= us) left = mid
      else right = mid
    }
    const { key, ms } = packets[left]
    const tail = ranges.at(-1)
    if (tail && key <= tail.last + 1) tail.last = left
    else ranges.push({ first: key, last: left })
    return ms * 1000
  })
  return { ranges, targets }
}

function config(track: WebMTrack): VideoDecoderConfig {
  // https://www.w3.org/TR/webcodecs-vp9-codec-registration/
  if (track.codec === 'vp9')
    return {
      codec: 'vp09.00.51.08',
      codedWidth: track.width,
      codedHeight: track.height,
      optimizeForLatency: true,
    }
  // This writer omits WebM Colour. Keep the VP8 YUV conversion (RFC 6386
  // section 9.2) in line with the native player even on HD-sized screen captures.
  return {
    codec: 'vp8',
    codedWidth: track.width,
    codedHeight: track.height,
    optimizeForLatency: true,
    colorSpace: { matrix: 'smpte170m', transfer: 'bt709', primaries: 'bt709', fullRange: false },
  }
}

export async function supportsTrack(track: WebMTrack) {
  if (typeof VideoDecoder !== 'function' || typeof EncodedVideoChunk !== 'function') return false
  try {
    return !!(await VideoDecoder.isConfigSupported(config(track))).supported
  } catch {
    return false
  }
}

export function decodeFrames(
  file: Blob,
  track: WebMTrack,
  seconds: number[],
  receive: (frame: VideoFrame, index: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted()
  const { packets } = track
  const { ranges, targets } = decodePlan(packets, seconds)
  return new Promise<void>((resolve, reject) => {
    let decoder: VideoDecoder | undefined
    let done = false
    let next = 0
    let resume: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout>
    function resetTimeout() {
      clearTimeout(timer)
      timer = setTimeout(failed, 10000)
    }
    function finish(error?: unknown) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (decoder && decoder.state !== 'closed') decoder.close()
      resume?.()
      if (error !== undefined) reject(error)
      else resolve()
    }
    function failed() {
      finish(new DecoderUnavailable())
    }
    function abort() {
      finish(signal?.reason ?? new DOMException('Video processing cancelled.', 'AbortError'))
    }
    function output(frame: VideoFrame) {
      try {
        if (done) return
        resetTimeout()
        if (frame.displayWidth !== track.width || frame.displayHeight !== track.height) return failed()
        if (frame.timestamp > targets[next]) return failed()
        while (!done && frame.timestamp === targets[next]) receive(frame, next++)
      } catch (error) {
        // Keep caller errors and cancellation distinct from codec failures.
        finish(error ?? new Error('Frame processing failed.'))
      } finally {
        frame.close()
      }
    }
    async function feed() {
      const codec = (decoder = new VideoDecoder({ output, error: failed }))
      codec.configure(config(track))
      codec.ondequeue = () => resume?.()
      const queueLimit = track.width * track.height > 1920 * 1080 ? 3 : 10
      let bytes = new Uint8Array(0)
      let base = 0
      for (const { first, last } of ranges) {
        for (let i = first; i <= last; ++i) {
          while (!done && codec.decodeQueueSize >= queueLimit) {
            await new Promise<void>((resolve) => {
              resume = resolve
            })
            resume = undefined
          }
          if (done) return
          const { ms, start, end, key } = packets[i]
          if (end > base + bytes.length) {
            // Group adjacent reads without loading the rest of a large file.
            base = start
            const limit = Math.min(packets[last].end, Math.max(end, base + 2 * 1024 * 1024))
            bytes = new Uint8Array(await file.slice(base, limit).arrayBuffer())
            if (done) return
          }
          codec.decode(
            new EncodedVideoChunk({
              type: i === key ? 'key' : 'delta',
              timestamp: ms * 1000,
              data: bytes.subarray(start - base, end - base),
            }),
          )
        }
      }
      await codec.flush()
      if (next !== targets.length) failed()
      else finish()
    }
    resetTimeout()
    signal?.addEventListener('abort', abort, { once: true })
    feed().catch(failed)
  })
}
