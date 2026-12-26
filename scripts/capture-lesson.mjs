import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { checkExport } from '../examples/capture/walkthrough.mjs'

const cli = fileURLToPath(new URL('../bin/framecrumb.mjs', import.meta.url))

// Publish the actual file downloaded by the test, alongside the instructions
// captured during the same run. Only use the bundled public checklist.
export async function captureLesson(context, app, folder, lang) {
  const suffix = lang === 'zh' ? '.zh' : ''
  const compact = 'compact' + suffix + '.gif'
  const project = 'export' + suffix + '.crumb'
  const image = 'export' + suffix + '.png'
  const guide = 'export' + suffix + '.html'
  const movie = 'export' + suffix + '.gif'
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  try {
    await page.setViewportSize({ width: 1080, height: 760 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const { tour, file } = await checkExport(page, pathToFileURL(app).href, lang)
    const bytes = tour.toBuffer()
    const doc = JSON.parse(bytes.toString())
    assert.equal(doc.frames.length, 6)
    assert.ok(doc.frames.every((f) => f.pin && f.src.startsWith('data:image/png;base64,')))
    const snapshot = Buffer.from(doc.frames[4].src.split(',')[1], 'base64')
    assert.equal(snapshot.readUInt32BE(16), 1080)
    assert.equal(snapshot.readUInt32BE(20), 760)
    await writeFile(join(folder, project), bytes)
    await writeFile(join(folder, image), snapshot)
    await writeFile(join(folder, compact), file)
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        cli,
        project,
        '--locale',
        lang,
        '--zoom',
        '--max-gif-mb',
        '3',
        '--width',
        '800',
        '--delay',
        '1600',
        '-o',
        movie,
        '-o',
        guide,
        '--force',
      ],
      { cwd: folder, windowsHide: true, timeout: 90000 },
    )
    assert.match(stdout, /6 steps/)
    const animated = await readFile(join(folder, movie))
    assert.ok(animated.length > 10000 && animated.length <= 3_000_000)
    assert.equal(animated.toString('ascii', 0, 3), 'GIF')
    await page.goto(pathToFileURL(join(folder, guide)).href)
    const sections = page.locator('main section')
    assert.equal(await sections.count(), 6)
    for (let i = 1; i < 6; i++) {
      await page.locator('section:visible .pin b').click({ timeout: 4500 })
      assert.ok(page.url().endsWith('#step-' + (i + 1)))
    }
    await page
      .locator('section:visible img')
      .first()
      .evaluate((img) => img.decode())
    assert.deepEqual(problems, [])
    return { compact, project, image, guide, movie, bytes: file.length, width: file.readUInt16LE(6) }
  } finally {
    await page.close()
  }
}
