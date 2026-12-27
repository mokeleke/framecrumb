import type { Packet, WebMTrack } from './webm'

// Optional fast path for single-track VP9 screen recordings. Read only the
// element headers and simple block offsets. Leave all other layouts to
// native playback, including streamed segments, audio and transformed tracks.
// https://www.matroska.org/technical/elements.html
// https://www.rfc-editor.org/rfc/rfc8794.html#section-4
class OtherLayout extends Error {}

type Span = { start: number; end: number }
type Element = Span & { id: number; head: Uint8Array }

function uint(bytes: Uint8Array) {
  let n = 0
  for (const b of bytes) n = 256 * n + b
  if (!Number.isSafeInteger(n)) throw new OtherLayout()
  return n
}

function number(element: Element) {
  const length = element.end - element.start
  if (length < 1 || length > 8) throw new OtherLayout()
  return uint(element.head)
}

function vint(bytes: Uint8Array, at: number, id: boolean) {
  const width = Math.clz32(bytes[at]) - 23
  if (width > (id ? 4 : 8) || at + width > bytes.length) throw new OtherLayout()
  let value = id ? bytes[at] : bytes[at] ^ (0x80 >> (width - 1))
  for (let i = 1; i < width; i++) value = value * 256 + bytes[at + i]
  if (!Number.isSafeInteger(value) || (!id && value === 2 ** (7 * width) - 1)) throw new OtherLayout()
  return { value, next: at + width }
}

function reader(file: Blob, signal?: AbortSignal) {
  let base = 0
  let data = new Uint8Array()
  let elements = 0
  return async function* children(parent: Span): AsyncGenerator<Element> {
    for (let position = parent.start; position < parent.end;) {
      signal?.throwIfAborted()
      if (++elements > 150_000) throw new OtherLayout()
      if (position < base || position + 32 > base + data.length) {
        base = position
        data = new Uint8Array(await file.slice(base, base + 512 * 1024).arrayBuffer())
        signal?.throwIfAborted()
      }
      const id = vint(data, position - base, true)
      const size = vint(data, id.next, false)
      const start = base + size.next
      if (size.value > parent.end - start) throw new OtherLayout()
      const end = start + size.value
      const head = data.subarray(size.next, size.next + Math.min(size.value, 16))
      yield { id: id.value, start, end, head }
      position = end
    }
  }
}

async function read(file: Blob, duration: number, signal?: AbortSignal): Promise<WebMTrack> {
  const children = reader(file, signal)
  const packets: Packet[] = []
  let key = -1,
    width = 0,
    height = 0
  let header = false,
    segment = false,
    video = false,
    info = false

  async function tracks(parent: Element) {
    for await (const entry of children(parent)) {
      if (entry.id !== 0xae || video) throw new OtherLayout()
      let first = false,
        vp9 = false,
        picture = false
      for await (const field of children(entry)) {
        if (field.id === 0xd7) first = number(field) === 1
        else if (field.id === 0x83) picture = number(field) === 1
        else if (field.id === 0x86) vp9 = String.fromCharCode(...field.head) === 'V_VP9'
        else if (field.id === 0xe0) {
          for await (const item of children(field)) {
            if (item.id === 0xb0) width = number(item)
            else if (item.id === 0xba) height = number(item)
            // Interlace flag and colour metadata. Reject cropping, rotation,
            // alpha and display sizes that could change the scan coordinates.
            else if (![0x9a, 0x55b0].includes(item.id)) throw new OtherLayout()
          }
        } else if (![0x73c5, 0x9c, 0x22b59c, 0x23e383, 0x536e, 0x88, 0xb9, 0x55aa].includes(field.id)) {
          throw new OtherLayout()
        }
      }
      if (!(first && vp9 && picture && width && height && width <= 4096 && height <= 4096))
        throw new OtherLayout()
      video = true
    }
  }

  async function cluster(parent: Element) {
    let timestamp: number | undefined
    for await (const field of children(parent)) {
      if (field.id === 0xe7 && timestamp === undefined) {
        timestamp = number(field)
        continue
      }
      const { head, start, end } = field
      if (field.id !== 0xa3 || timestamp === undefined || head.length < 5 || head[0] !== 0x81)
        throw new OtherLayout()
      // Track 1, a signed relative timestamp, no lacing or hidden blocks.
      const ms = timestamp + new DataView(head.buffer, head.byteOffset).getInt16(1)
      if (ms < 0 || ms > duration * 1000 || (packets.length ? ms <= packets.at(-1)!.ms : ms !== 0))
        throw new OtherLayout()
      if (head[3] === 0x80) {
        // Profile 0, displayed keyframe and VP9 sync code.
        if ((head[4] & 0xfe) !== 0x82 || head[5] !== 0x49 || head[6] !== 0x83 || head[7] !== 0x42)
          throw new OtherLayout()
        key = packets.length
      } else if (head[3] !== 0 || key < 0) throw new OtherLayout()
      packets.push({ ms, start: start + 4, end, key })
    }
  }

  for await (const top of children({ start: 0, end: file.size })) {
    if (top.id === 0x1a45dfa3 && !header) {
      for await (const item of children(top)) {
        if (item.id === 0x4282) header = String.fromCharCode(...item.head) === 'webm'
      }
      continue
    }
    if (!header || segment || top.id !== 0x18538067) throw new OtherLayout()
    segment = true
    for await (const element of children(top)) {
      if (element.id === 0x1549a966 && !info) {
        for await (const field of children(element)) {
          if (field.id === 0x2ad7b1 && number(field) !== 1_000_000) throw new OtherLayout()
        }
        info = true
      } else if (element.id === 0x1654ae6b && !video) await tracks(element)
      else if (element.id === 0x1f43b675 && info && video) await cluster(element)
      else if (![0x114d9b74, 0xec, 0x1254c367, 0x1c53bb6b].includes(element.id)) throw new OtherLayout()
    }
  }
  if (!packets.length) throw new OtherLayout()
  return { codec: 'vp9', width, height, packets, duration }
}

export async function simpleVP9(file: Blob, duration: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (!Number.isFinite(duration) || duration <= 0) return
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  signal?.throwIfAborted()
  if (uint(header) !== 0x1a45dfa3) return
  try {
    return await read(file, duration, signal)
  } catch (error) {
    if (!(error instanceof OtherLayout)) throw error
    return
  }
}
