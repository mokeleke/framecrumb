import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { playwrightFfmpeg } from '../../scripts/compact-video.mjs'

// Both WebM files are constant-rate 25 fps. Verify the exact inputs before
// using an index as a timestamp. This is an independent check of this fixture,
// not a general test for UI flicker. It does not call Framecrumb's scanner.
const clips = [
  {
    name: 'early',
    sha256: '1296ca8fb70bf5fb41037efef72c2f0b94bd9f989334dd5df70429ec551064ac',
    frames: 170,
    chat: 69,
    badge: [69, 75],
    failed: [114, 120],
  },
  {
    name: 'ready',
    sha256: '8480ffcecb9feb7aaa52c446031872f0007c3235960d68303c62dfe8fc5940ee',
    frames: 206,
    chat: 77,
    badge: [105, 111],
    failed: [150, 156],
  },
]
function readState(bytes) {
  const { data, width, height } = PNG.sync.read(bytes)
  assert.deepEqual([width, height], [800, 450])
  // Identify the dark sidebar, the yellow New badge and the red Failed label
  // by color in fixed rectangles on the demo page. Allow for compression.
  function count(x0, y0, x1, y1, match) {
    let n = 0
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const p = (y * width + x) * 4
        if (match(data[p], data[p + 1], data[p + 2])) n++
      }
    return n
  }
  const chat = count(8, 72, 153, 230, (r, g, b) => r < 75 && g > 38 && g < 107 && b > 47 && b < 115) > 14000
  if (!chat)
    assert.ok(
      data.every((c) => c >= 250),
      'Unexpected content before the first chat frame',
    )
  return {
    chat,
    badge: count(105, 120, 153, 151, (r, g, b) => r > 193 && r - b > 98 && g >= 146 && b < 155) > 110,
    failed: count(216, 238, 275, 267, (r, g, b) => r - g > 48 && g < 113 && b < 148) >= 16,
  }
}

export async function checkClips(out) {
  const ffmpeg = await playwrightFfmpeg()
  const directory = await mkdtemp(join(tmpdir(), 'framecrumb-clips-'))
  try {
    if (out) await mkdir(out, { recursive: true })
    for (const clip of clips) {
      const { name, frames, chat, badge, failed } = clip
      const video = fileURLToPath(new URL(name + '.webm', import.meta.url))
      assert.equal(
        createHash('sha256')
          .update(await readFile(video))
          .digest('hex'),
        clip.sha256,
      )
      const work = join(directory, name)
      await mkdir(work)
      execFileSync(
        ffmpeg,
        [
          '-nostdin',
          '-loglevel',
          'error',
          '-threads',
          '1',
          '-i',
          video,
          '-vsync',
          '0',
          '-c:v',
          'png',
          '-threads',
          '1',
          '-start_number',
          '0',
          '-f',
          'image2',
          join(work, '%03d.png'),
        ],
        { windowsHide: true },
      )
      const names = (await readdir(work)).sort()
      assert.equal(names.length, frames)
      for (const [i, file] of names.entries()) {
        const where = join(work, file)
        const inRange = ([start, end]) => i >= start && i < end
        assert.deepEqual(
          readState(await readFile(where)),
          {
            chat: i >= chat,
            badge: inRange(badge),
            failed: inRange(failed),
          },
          name + ' at ' + i * 40 + ' ms',
        )
        if (out && [badge[0] - 1, badge[0], badge[1]].includes(i)) {
          await copyFile(where, join(out, name + '-' + i + '.png'))
        }
      }
      if (out) await copyFile(video, join(out, name + '.webm'))
      console.log(
        name,
        frames + ' frames',
        'chat ' + chat * 40 + ' ms',
        'New ' + badge.map((i) => i * 40).join('–') + ' ms',
        'Failed ' + failed.map((i) => i * 40).join('–') + ' ms',
      )
    }
    return clips
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await checkClips()
