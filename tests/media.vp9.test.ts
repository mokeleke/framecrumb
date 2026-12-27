import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { simpleVP9 } from '../src/media/simple-vp9.ts'
import { decodePlan } from '../src/media/decoder.ts'

test('the VP9 scan reads the same timestamped WebM packets across clusters', async () => {
  const raw = await readFile('examples/moment/reset.webm')
  const file = new Blob([raw])
  const track = await simpleVP9(file, 3.633)
  assert.ok(track)
  assert.deepEqual([track.codec, track.width, track.height, track.packets.length], ['vp9', 736, 414, 109])
  const { packets } = track
  assert.equal(packets[0].ms, 0)
  assert.equal(packets[0].key, 0)
  assert.equal(packets.at(-1)!.ms, 3600)
  assert.ok(packets.at(-1)!.key > 0)
  for (const [index, packet] of packets.entries()) {
    assert.ok(packet.start < packet.end && packet.end <= raw.length)
    if (index > 0) {
      assert.ok(packet.start >= packets[index - 1].end)
      assert.ok(packet.ms > packets[index - 1].ms)
    }
    const key = packets[packet.key]
    assert.ok(key.ms <= packet.ms)
    assert.equal(key.key, packet.key)
    assert.equal(raw.subarray(key.start + 1, key.start + 4).toString('hex'), '498342')
  }
  const { targets } = decodePlan(track.packets, [0, 0.025, 1.25, 3.62])
  assert.deepEqual(targets, [0, 0, 1233000, 3600000])
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), raw)
})

test('a different container, timebase or track layout stays on the native path', async () => {
  const raw = await readFile('examples/moment/reset.webm')
  const video = await simpleVP9(new Blob([raw]), 3.633)
  assert.ok(video)
  const vp8 = await readFile('tests/fixtures/firefox-vp8.webm')
  const changed = (offset: number) => {
    assert.ok(offset > 0)
    const copy = Buffer.from(raw)
    copy[offset] ^= 1
    return copy
  }
  for (const bytes of [
    vp8,
    Buffer.alloc(0),
    raw.subarray(0, 10),
    raw.subarray(0, raw.length - 1),
    changed(raw.indexOf('V_VP9') + 4),
    changed(raw.indexOf(Buffer.from('2ad7b1830f4240', 'hex')) + 6),
    changed(video.packets[1].start - 1),
  ])
    assert.equal(await simpleVP9(new Blob([new Uint8Array(bytes)]), 3.633), undefined)
  assert.equal(await simpleVP9(new Blob([raw]), 2), undefined)
  const controller = new AbortController()
  const pending = simpleVP9(new Blob([raw]), 3.633, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})
