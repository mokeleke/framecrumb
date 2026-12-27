// Firefox MediaRecorder can start a WebM cluster on a delta frame without
// writing an index. Seeking into such a cluster may return the previous image
// even after seeked. Add a temporary Cues table pointing only to keyframes.
const indexed = new WeakMap<Blob, Blob>()
export type Packet = { ms: number; start: number; end: number; key: number }
export type WebMTrack = {
  codec: 'vp8' | 'vp9'
  width: number
  height: number
  packets: Packet[]
  duration: number
}
const tracks = new WeakMap<Blob, WebMTrack>()

export function recordingTrack(file: Blob) {
  return tracks.get(file)
}
const unknownSize = '\x01' + '\xff'.repeat(7)
const segment = '\x18\x53\x80\x67' + unknownSize
const emptySeekHead = '\x11\x4d\x9b\x74\x01' + '\x00'.repeat(7)
const cluster = '\x1f\x43\xb6\x75' + unknownSize

// An imported file has already passed through detection. Let the frame picker
// share its seekable view while downloads continue to use the original File.
export function playbackSource(file: Blob): Blob {
  return indexed.get(file) ?? file
}

export async function indexRecording(file: Blob, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted()
  const cached = indexed.get(file)
  if (cached) return cached
  const prefix = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const header = String.fromCharCode(...prefix)
  signal?.throwIfAborted()
  const start = header.indexOf(segment + emptySeekHead)
  const first = header.indexOf(cluster)
  const duration = header.indexOf('\x44\x89\x88' + '\x00'.repeat(8), start + segment.length)
  const metadata = header.slice(start + segment.length, first)
  // Only the known single-track VP8 writer layout. Leave other files, existing
  // indexes and offsets that won't fit the four-byte cue fields untouched.
  if (
    start < 0 ||
    duration < 0 ||
    duration + 11 > first ||
    !metadata.includes('QTwritingAppLibWebM-0.0.1') ||
    !metadata.includes('\x83\x81\x01\x86\x85V_VP8') ||
    metadata.includes('\x1c\x53\xbb\x6b') ||
    file.size > 0xffff_ffff - 1_000_000
  )
    return file

  const points: { time: number; position: number }[] = []
  // Only send known, single-track, millisecond-timed VP8 to WebCodecs. A
  // recording that does not fit can still use the native player and its cues.
  const simpleColor = !metadata.includes('\x55\xb0')
  let packets: Packet[] | undefined =
    simpleColor && metadata.includes('\x2a\xd7\xb1\x83\x0f\x42\x40') ? [] : undefined
  let width = 0,
    height = 0,
    key = -1
  let offset = first
  let base = 0
  let data = new DataView(new ArrayBuffer(0))
  let clusterTime = 0
  let last = -1
  let interval = 0
  // Follow the writer's exact Cluster / Timestamp / SimpleBlock layout. Skip
  // each encoded payload by length, never interpreting video data as an index.
  while (offset < file.size) {
    if (offset + 48 > base + data.byteLength) {
      signal?.throwIfAborted()
      base = offset
      data = new DataView(await file.slice(base, base + 1024 * 1024).arrayBuffer())
      signal?.throwIfAborted()
    }
    let i = offset - base
    const beginsCluster = data.getUint8(i) === 0x1f
    if (beginsCluster) {
      if (i + 27 > data.byteLength || data.getUint32(i) !== 0x1f43b675 || data.getUint8(i + 12) !== 0xe7)
        return file
      const length = data.getUint8(i + 13) - 0x80
      if (length < 1 || length > 4) return file
      clusterTime = data.getUint32(i + 14) >>> ((4 - length) * 8)
      i += 14 + length
    }
    if (i + 9 > data.byteLength || data.getUint8(i) !== 0xa3 || data.getUint8(i + 5) !== 0x81) return file
    const size = data.getUint32(i + 1) - 0x1000_0000
    if (size < 4 || size >= 0x1000_0000 || base + i + 5 + size > file.size) return file
    const time = clusterTime + data.getInt16(i + 6)
    if (time < last) return file
    if (packets) {
      const flags = data.getUint8(i + 8)
      const picture = i + 9
      const isKey = flags === 0x80
      // No lacing, hidden frames, duplicate times, scaled display or changes
      // of resolution. Bound both the in-memory index and each encoded chunk.
      if (
        (flags !== 0 && !isKey) ||
        time <= last ||
        (!packets.length && (time !== 0 || !isKey)) ||
        packets.length >= 100_000 ||
        size < (isKey ? 14 : 7) ||
        size > 8 * 1024 * 1024 ||
        (data.getUint8(picture) & 0x11) !== (isKey ? 0x10 : 0x11)
      ) {
        packets = undefined
      } else if (isKey) {
        const w = data.getUint16(picture + 6, true)
        const h = data.getUint16(picture + 8, true)
        if (
          data.getUint32(picture + 3) >>> 8 !== 0x9d012a ||
          !w ||
          !h ||
          w > 4096 ||
          h > 4096 ||
          w * h > 4096 * 2160 ||
          (key >= 0 && (w !== width || h !== height))
        ) {
          packets = undefined
        } else {
          width = w
          height = h
          key = packets.length
        }
      }
      packets?.push({ ms: time, start: base + picture, end: base + i + 5 + size, key })
    }
    if (time > last && last >= 0) interval = time - last
    last = time
    if (beginsCluster && data.getUint32(i + 5) === 0x81000080) {
      if (points.length >= 32_768 || time <= (points.at(-1)?.time ?? -1)) return file
      points.push({ time, position: offset })
    }
    offset = base + i + 5 + size
  }
  if (!interval || points[0]?.position !== first) return file

  // Matroska CuePoint, CueTime, CueTrackPositions, CueTrack 1, CueClusterPosition.
  const point = [0xbb, 0x91, 0xb3, 0x84, 0, 0, 0, 0, 0xb7, 0x89, 0xf7, 0x81, 1, 0xf1, 0x84, 0, 0, 0, 0]
  const cues = new Uint8Array(8 + point.length * points.length)
  const view = new DataView(cues.buffer)
  view.setUint32(0, 0x1c53bb6b)
  view.setUint32(4, 0x1000_0000 + cues.length - 8)
  points.forEach(({ time, position }, i) => {
    const at = 8 + point.length * i
    cues.set(point, at)
    view.setUint32(at + 4, time)
    view.setUint32(at + 15, position + cues.length - (start + segment.length))
  })
  // The writer leaves Duration at zero. Without it some decoders report only
  // the first buffered fragment. Extend the last PTS by the final frame interval.
  new DataView(prefix.buffer).setFloat64(duration + 3, last + interval)
  const result = new Blob([prefix.subarray(0, first), cues, file.slice(first)], { type: file.type })
  if (packets && packets.length && width && height) {
    tracks.set(file, { codec: 'vp8', width, height, packets, duration: (last + interval) / 1000 })
  }
  indexed.set(file, result)
  return result
}
