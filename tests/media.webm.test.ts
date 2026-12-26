import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { indexRecording, playbackSource } from '../src/media/webm.ts'

// Structural fixtures only. media.spec.ts exercises real encoded pictures,
// cancellation, manual selection and the built editor with native MediaRecorder.
const hex = (s: string) => Buffer.from(s, 'hex')
const segment = hex('1853806701ffffffffffffff')
const duration = hex('4489880000000000000000')
const cluster = hex('1f43b67501ffffffffffffffe782')
const cueId = hex('1c53bb6b')
const header = Buffer.concat([
  hex('1a45dfa3'),
  segment,
  hex('114d9b740100000000000000'),
  duration,
  Buffer.from('QTwritingAppLibWebM-0.0.1'),
  hex('8381018685'),
  Buffer.from('V_VP8'),
])

function block(time: number, key: boolean, length = 16) {
  const data = Buffer.alloc(11 + length)
  data.writeUInt16BE(time)
  data[2] = 0xa3
  data.writeUInt32BE(0x1000_0000 + 4 + length, 3)
  data[7] = 0x81
  data[10] = key ? 0x80 : 0
  return Buffer.concat([cluster, data])
}

test('an in-memory WebM index preserves the original bytes and indexes only keyframes', async () => {
  const a = block(0, true, 1024 * 1024)
  const b = block(1000, false)
  const c = block(2000, true)
  const d = block(2080, false)
  const bytes = Buffer.concat([header, a, b, c, d])
  const file = new Blob([bytes], { type: 'video/webm' })
  assert.equal(playbackSource(file), file)
  const media = await indexRecording(file)
  assert.notEqual(media, file)
  assert.equal(media.type, file.type)
  assert.equal(playbackSource(file), media)
  assert.equal(await indexRecording(file), media)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes)
  const output = Buffer.from(await media.arrayBuffer())
  assert.equal(output.readDoubleBE(header.indexOf(duration) + 3), 2160)
  const cues = output.indexOf(cueId)
  assert.equal(cues, header.length)
  const segmentStart = header.indexOf(segment) + segment.length
  const first = output.indexOf(cluster)
  assert.equal(output.readUInt32BE(cues + 4) - 0x1000_0000, 2 * 19)
  assert.deepEqual(output.subarray(first), bytes.subarray(header.length))
  for (const [i, position] of [first, first + a.length + b.length].entries()) {
    const point = cues + 8 + i * 19
    assert.equal(output.readUInt32BE(point + 4), i * 2000)
    assert.equal(output.readUInt32BE(point + 15) + segmentStart, position)
  }
})

test('ordinary, indexed, unsupported and truncated WebMs are never rewritten', async () => {
  const body = Buffer.concat([block(0, true), block(40, false)])
  const vp9 = Buffer.from(header)
  vp9[vp9.length - 1] = '9'.charCodeAt(0)
  for (const file of [
    new Blob([await readFile('examples/recording/sample.webm')]),
    new Blob([header, cueId, body]),
    new Blob([vp9, body]),
    new Blob([header, body.subarray(0, body.length - 1)]),
    new Blob([header, body, cueId]),
    new Blob([header, block(0, false), block(80, true)]),
  ]) {
    assert.equal(await indexRecording(file), file)
    assert.equal(playbackSource(file), file)
  }
})

test('aborted indexing leaves no cached partial recording', async () => {
  const file = new Blob([header, block(0, true), block(50, false)])
  const controller = new AbortController()
  const pending = indexRecording(file, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(playbackSource(file), file)
  assert.notEqual(await indexRecording(file), file)
})
