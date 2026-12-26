import test from 'node:test'
import assert from 'node:assert/strict'
import { checkRaster, rasterSize } from '../src/raster'

const png = (width: number, height: number) => {
  const bytes = Buffer.alloc(33)
  bytes.write('89504e470d0a1a0a0000000d49484452', 0, 'hex')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return bytes
}

test('PNG and progressive JPEG dimensions are read before decoding', () => {
  assert.deepEqual(checkRaster(png(1024, 768)), { type: 'image/png', width: 1024, height: 768 })
  const jpeg = Buffer.from('ffd8ffdb00040000ffffc20011080280040003001100011101021101', 'hex')
  assert.deepEqual(checkRaster(jpeg), { type: 'image/jpeg', width: 1024, height: 640 })
  assert.equal(rasterSize(jpeg.subarray(0, 12)), undefined)
})

test('handles WebP simple, extended and lossless headers including packed dimensions', () => {
  const bytes = Buffer.alloc(30)
  bytes.write('RIFF____WEBPVP8 ')
  bytes.write('9d012a', 23, 'hex')
  bytes.writeUInt16LE(1024, 26)
  bytes.writeUInt16LE(640, 28)
  const expected = { type: 'image/webp', width: 1024, height: 640 }
  assert.deepEqual(checkRaster(bytes), expected)
  bytes.write('VP8L', 12)
  bytes[20] = 0x2f
  bytes.writeUInt32LE((639 << 14) + 1023, 21)
  assert.deepEqual(checkRaster(bytes), expected)
  bytes.write('VP8X', 12)
  bytes.writeUIntLE(1023, 24, 3)
  bytes.writeUIntLE(639, 27, 3)
  assert.deepEqual(checkRaster(bytes), expected)
})

test('rejects extreme aspect ratios, huge pixel buffers, empty and short inputs', () => {
  for (const bytes of [png(0, 1), png(1, 1000), png(8001, 8001), png(100000, 2000), png(110, 0)])
    assert.throws(() => checkRaster(bytes), /too large/)
  for (let i = 0; i < 33; i++) assert.throws(() => checkRaster(png(200, 100).subarray(0, i)), /PNG/)
  assert.throws(() => checkRaster(new Uint8Array()), /PNG/)
})
