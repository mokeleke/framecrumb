import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const cli = fileURLToPath(new URL('../bin/framecrumb.mjs', import.meta.url))
const run = promisify(execFile)
const delay = 1600

// Read the actual files sent to the site. The GIF decoder also checks that
// size reduction didn't drop the end of a step or shorten the loop.
async function measure(page, out, name, count) {
  const bytes = await readFile(join(out, name))
  const data = { name, bytes: bytes.length }
  if (name.endsWith('.svg')) {
    const svg = bytes.toString()
    const match = svg.match(/^<svg [^>]*width="(\d+)" height="(\d+)"/)
    assert.ok(match)
    assert.equal(svg.match(/<image /g)?.length, count)
    assert.equal(svg.match(/data:image\//g)?.length, count)
    assert.doesNotMatch(svg, /<script|<foreignObject|href="https?:/)
    assert.ok(svg.includes('id="still"'))
    for (let i = 1; i <= count; ++i) assert.ok(svg.includes('id="step-' + i + '"'))
    assert.ok(svg.includes('dur="' + delay * count + 'ms"'))
    assert.equal(svg.includes('<animateTransform '), !name.startsWith('cuts'))
    return {
      ...data,
      width: Number(match[1]),
      height: Number(match[2]),
      durationMs: delay * count,
      images: count,
    }
  }
  assert.equal(bytes.toString('ascii', 0, 3), 'GIF')
  assert.equal(bytes.at(-1), 0x3b)
  const { frames, durationMs } = await page.evaluate(async (encoded) => {
    const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
    const decoder = new ImageDecoder({ data, type: 'image/gif' })
    try {
      await decoder.tracks.ready
      const frames = decoder.tracks.selectedTrack.frameCount
      let durationMs = 0
      for (let i = 0; i < frames; i++) {
        const { image } = await decoder.decode({ frameIndex: i })
        durationMs += image.duration / 1000
        image.close()
      }
      return { frames, durationMs }
    } finally {
      decoder.close()
    }
  }, bytes.toString('base64'))
  assert.equal(durationMs, count * delay)
  return { ...data, width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8), durationMs, frames }
}

export async function makeSamples(page, out, lang) {
  const suffix = lang === 'zh' ? '.zh' : ''
  const source = '../playwright/export' + suffix + '.crumb'
  const project = JSON.parse(await readFile(join(out, source), 'utf8'))
  const titles = project.frames.map((frame) => frame.title)
  assert.equal(titles.length, 6)
  const command = async (files, flags) => {
    await run(
      process.execPath,
      [
        cli,
        source,
        '--locale',
        lang,
        '--width',
        '800',
        '--delay',
        String(delay),
        ...flags,
        ...files.flatMap((name) => ['-o', name]),
        '--force',
      ],
      { cwd: out, windowsHide: true, timeout: 120000 },
    )
  }
  const name = (base, ext) => base + suffix + '.' + ext
  const svg = name('demo', 'svg'),
    gif = name('demo', 'gif'),
    small = name('limit-1mb', 'gif')
  const stillSvg = name('cuts', 'svg'),
    stillGif = name('cuts', 'gif')
  await command([svg, gif], ['--zoom'])
  await command([small], ['--zoom', '--max-gif-mb', '1'])
  await command([stillSvg, stillGif], [])
  const names = [svg, gif, '../playwright/export' + suffix + '.gif', small, stillSvg, stillGif]
  const samples = []
  for (const file of names) samples.push(await measure(page, out, file, titles.length))
  const [image, full, three, one, cutsSvg, cutsGif] = samples
  for (const s of [full, cutsSvg, cutsGif]) {
    assert.equal(s.width, 800)
    assert.equal(s.height, image.height)
  }
  assert.equal(image.width, 800)
  assert.ok(three.bytes <= 3_000_000 && one.bytes <= 1_000_000)
  assert.equal(cutsGif.frames, titles.length)
  return { lang, source, titles, samples }
}
