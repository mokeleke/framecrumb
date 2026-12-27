import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { indexRecording, playbackSource, recordingTrack, type Packet } from '../src/media/webm.ts'
import { decodePlan } from '../src/media/decoder.ts'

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

test('Firefox VP8 packet offsets, keyframes and timestamps refer to the unmodified file', async () => {
  const raw = await readFile('tests/fixtures/firefox-vp8.webm')
  const file = new Blob([raw], { type: 'video/webm' })
  assert.equal(recordingTrack(file), undefined)
  const indexed = await indexRecording(file)
  const track = recordingTrack(file)!
  assert.notEqual(indexed, file)
  assert.deepEqual([track.width, track.height, track.duration, track.packets.length], [960, 540, 3.615, 48])
  assert.deepEqual(track.packets[0], { ms: 0, start: 241, end: 1229, key: 0 })
  assert.equal(track.packets.at(-1)?.end, raw.length)
  assert.equal(track.packets.at(-1)?.ms, 3548)
  assert.equal(await indexRecording(file), indexed)
  assert.equal(recordingTrack(file), track)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), raw)
  for (const [i, packet] of track.packets.entries()) {
    assert.ok(packet.start < packet.end)
    assert.equal(packet.key, 0)
    assert.equal(raw[packet.start] & 1, i ? 1 : 0)
    if (i > 0) assert.ok(packet.ms > track.packets[i - 1].ms)
  }
})

test('unsupported VP8 metadata and block variants never enter the direct decoder', async () => {
  const raw = await readFile('tests/fixtures/firefox-vp8.webm')
  const scale = raw.indexOf(hex('2ad7b1830f4240'))
  assert.ok(scale > 0)
  for (const [at, value] of [
    [scale + 6, 0], // different timestamp unit
    [240, 0x82], // laced block
    [241, 1], // delta picture declared as a keyframe
    [244, 0], // bad keyframe sync
    [248, 0x80], // scaled picture
    [250, 0x20], // height exceeds cap
  ]) {
    const input = Buffer.from(raw)
    input[at] = value
    const file = new Blob([input])
    await indexRecording(file)
    assert.equal(recordingTrack(file), undefined, 'invalid field at byte ' + at)
  }
  for (const length of [0, 217, 241, 249, 1050, raw.length - 1]) {
    const file = new Blob([raw.subarray(0, length)])
    assert.equal(await indexRecording(file), file)
    assert.equal(recordingTrack(file), undefined)
  }
})

test('decode only the keyframe runs needed for held pictures, repeated samples and exact boundaries', () => {
  const packets: Packet[] = [0, 41, 207, 320, 404, 540, 721, 963, 1050, 1343].map((ms, i) => ({
    ms,
    start: i * 20,
    end: i * 20 + 10,
    key: Math.floor(i / 3) * 3,
  }))
  assert.deepEqual(decodePlan(packets, [0, 0.04, 0.041, 0.206999, 0.721, 0.98, 1.05, 1.343]), {
    ranges: [
      { first: 0, last: 1 },
      { first: 6, last: 9 },
    ],
    targets: [0, 0, 41000, 41000, 721000, 963000, 1050000, 1343000],
  })
  assert.deepEqual(decodePlan(packets, [0.54]), {
    ranges: [{ first: 3, last: 5 }],
    targets: [540000],
  })
  for (const invalid of [[-1], [NaN], [0.72, 0.33]])
    assert.throws(() => decodePlan(packets, invalid), RangeError)
})
