import { Inflate } from 'fflate'

const MiB = 1024 * 1024
const MAX_ZIP = 128 * MiB
const MAX_MANIFEST = 32 * MiB
const MAX_IMAGE = 8 * MiB
const utf8 = new TextDecoder('utf-8', { fatal: true })

export type TraceError = 'invalid' | 'limit' | 'missing' | 'empty' | 'image'
export class TraceProblem extends Error {
  constructor(readonly code: TraceError) {
    super(code)
  }
}

export function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError')
}

function check(valid: unknown, code: TraceError = 'invalid'): asserts valid {
  if (!valid) throw new TraceProblem(code)
}

// The CRC is an integrity check for corrupt or truncated ZIP entries.
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})

function crc32(data: Uint8Array) {
  let n = -1
  for (const byte of data) n = (n >>> 8) ^ table[(n ^ byte) & 255]
  return (n ^ -1) >>> 0
}

type Entry = { offset: number; size: number; packed: number; method: number; crc: number }

// Read the central directory first. Loading every archive resource (network
// bodies, videos, source files) would require trusting attacker-supplied sizes.
export async function openArchive(file: Blob, signal?: AbortSignal) {
  checkAbort(signal)
  check(file.size <= MAX_ZIP, 'limit')
  check(file.size >= 22)
  const slice = async (start: number, size: number) => {
    checkAbort(signal)
    check(start >= 0 && start + size <= file.size)
    const data = await file.slice(start, start + size).arrayBuffer()
    checkAbort(signal)
    return data
  }
  const tailOffset = Math.max(file.size - 65535 - 22, 0)
  const tail = new DataView(await slice(tailOffset, file.size - tailOffset))
  let end = tail.byteLength - 22
  while (
    end >= 0 &&
    (tail.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)
  )
    end--
  check(end >= 0 && !tail.getUint32(end + 4, true)) // no spanned archives
  const count = tail.getUint16(end + 10, true)
  const length = tail.getUint32(end + 12, true)
  const start = tail.getUint32(end + 16, true)
  check(count <= 12000 && length <= 4 * MiB, 'limit')
  check(count === tail.getUint16(end + 8, true) && start + length === tailOffset + end)
  const dir = new DataView(await slice(start, length))
  const entries = new Map<string, Entry>()
  const manifests: string[] = []
  let position = 0
  let manifestBytes = 0
  let packedBytes = 0
  for (let i = 0; i < count; i++) {
    const p = position
    check(p + 46 <= length && dir.getUint32(p, true) === 0x02014b50)
    const nameLength = dir.getUint16(p + 28, true)
    position += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true)
    check(position <= length && nameLength > 0 && nameLength <= 1024)
    const name = utf8.decode(new Uint8Array(dir.buffer, p + 46, nameLength))
    check(
      !name.startsWith('/') &&
        !name.includes('\\') &&
        !name.includes('\0') &&
        !name.split('/').includes('..') &&
        !entries.has(name),
    )
    const entry = {
      offset: dir.getUint32(p + 42, true),
      packed: dir.getUint32(p + 20, true),
      size: dir.getUint32(p + 24, true),
      method: dir.getUint16(p + 10, true),
      crc: dir.getUint32(p + 16, true),
    }
    check(!(dir.getUint16(p + 8, true) & 1) && entry.offset + 30 + entry.packed <= start)
    packedBytes += entry.packed
    check(packedBytes <= file.size)
    entries.set(name, entry)
    if (/^[\w.-]+\.trace$/.test(name) && name !== 'test.trace') {
      manifestBytes += entry.size
      manifests.push(name)
      check(manifestBytes <= MAX_MANIFEST && manifests.length <= 32, 'limit')
    }
  }
  check(position === length)
  check(manifests.length, 'missing')

  let outputBytes = 0
  async function read(name: string) {
    const entry = entries.get(name)
    check(entry)
    const { offset, packed, size, method, crc } = entry
    outputBytes += size
    const max = manifests.includes(name) ? MAX_MANIFEST : MAX_IMAGE
    check(
      size <= max && packed <= max + 65536 && size <= Math.max(4096, packed * 400) && outputBytes <= 96 * MiB,
      'limit',
    )
    const header = new DataView(await slice(offset, 30))
    check(
      header.getUint32(0, true) === 0x04034b50 &&
        !(header.getUint16(6, true) & 1) &&
        header.getUint16(8, true) === method &&
        (method === 8 || method === 0),
    )
    const nameLength = header.getUint16(26, true)
    const dataStart = offset + 30 + nameLength + header.getUint16(28, true)
    check(nameLength <= 1024 && dataStart + packed <= start)
    check(utf8.decode(await slice(offset + 30, nameLength)) === name)
    const data = new Uint8Array(await slice(dataStart, packed))
    let bytes = data
    if (method === 8) {
      // Inflate in small chunks and enforce the limit on actual output, even
      // when a forged central directory advertises a tiny uncompressed size.
      const output = new Uint8Array(size)
      let written = 0
      const inflater = new Inflate((chunk) => {
        check(written + chunk.length <= size, 'limit')
        output.set(chunk, written)
        written += chunk.length
      })
      for (let i = 0; i < packed; i += 8192) {
        if (i && i % MiB === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0))
          checkAbort(signal)
        }
        inflater.push(data.subarray(i, i + 8192), i + 8192 >= packed)
      }
      check(written === size)
      bytes = output
    }
    check(bytes.length === size && crc32(bytes) === crc)
    return bytes
  }

  return { manifests, read, has: (name: string) => entries.has(name) }
}
