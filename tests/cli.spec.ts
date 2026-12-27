import { execFile } from 'node:child_process'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'

test.use({ trace: 'off' })
const cli = fileURLToPath(new URL('../bin/framecrumb.mjs', import.meta.url))
const exec = promisify(execFile)
const run = (cwd: string, ...args: string[]) =>
  exec(process.execPath, [cli, ...args], { cwd, windowsHide: true })

async function pixel(page: Page, src: string, x: number, y: number) {
  return page.evaluate(
    async ({ src, x, y }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return Array.from(ctx.getImageData(canvas.width * x, canvas.height * y, 1, 1).data).slice(0, 3)
    },
    { src, x, y },
  )
}

test('CLI generates every format, burns in masks, updates only a marked README section and detects drift', async ({
  page,
}, info) => {
  const dir = info.outputDir
  const read = (path: string) => readFile(join(dir, path), 'utf8')
  await page.setViewportSize({ width: 480, height: 320 })
  await page.setContent('<body style="background:#d61b29"><h1>One</h1>')
  await page.screenshot({ path: info.outputPath('step a.png') })
  await page.setContent('<body style="background:#2541cc"><h1>Two</h1>')
  await page.screenshot({ path: info.outputPath('step b.png') })
  const prefix = '# Existing docs\r\n\r\n<!-- framecrumb:start -->'
  const suffix = '<!-- framecrumb:end -->\r\n\r\nHandwritten text.\r\n'
  await writeFile(info.outputPath('README.md'), prefix + '\r\nold content\r\n' + suffix)
  await writeFile(
    info.outputPath('copy.json'),
    JSON.stringify({
      version: 1,
      title: 'Friendly walkthrough',
      marks: [{ kind: 'mask', x: 0.25, y: 0.25, w: 0.2, h: 0.2 }],
      steps: [
        { title: 'Open & edit', note: 'Ignore <script>bad()</script>', pin: { x: 0.8, y: 0.6 } },
        { title: 'Publish', note: 'Check the result.' },
      ],
    }),
  )
  const args = [
    'step a.png',
    'step b.png',
    '--config',
    'copy.json',
    '--no-credit',
    '--embed',
    'README.md',
    '-o',
    'tour.html',
    '-o',
    'post.gif',
    '-o',
    'steps.png',
    '-o',
    'package.zip',
    '-o',
    'walk.crumb',
    '-o',
    '截图 (new).md',
    '--width',
    '680',
    '--delay',
    '700',
  ]
  expect((await run(dir, ...args, '--force')).stdout).toContain('2 steps')
  const md = await read('README.md')
  expect(md.startsWith(prefix + '\r\n\r\n## Friendly walkthrough')).toBe(true)
  expect(md.endsWith(suffix)).toBe(true)
  expect(md).toContain('### 1. Open &amp; edit')
  expect(md).toContain('README.assets/step-01.png')
  expect(md).not.toContain('<script>')
  expect(await read('截图 (new).md')).toContain('%E6%88%AA%E5%9B%BE%20%28new%29.assets/step-02.png')
  const zip = unzipSync(await readFile(info.outputPath('package.zip')))
  expect(Object.keys(zip).sort()).toEqual(['README.md', 'images/step-01.png', 'images/step-02.png'])
  const png = Buffer.from(zip['images/step-01.png'])
  expect(await pixel(page, 'data:image/png;base64,' + png.toString('base64'), 0.35, 0.35)).toEqual([
    23, 26, 33,
  ])
  expect(await readFile(info.outputPath('README.assets/step-01.png'))).toEqual(png)
  const project = JSON.parse(await read('walk.crumb'))
  expect(project.frames[0].marks).toEqual([])
  expect((await pixel(page, project.frames[0].src, 0.35, 0.35))[0]).toBeLessThan(40)
  expect((await readFile(info.outputPath('steps.png'))).subarray(1, 4).toString()).toBe('PNG')
  expect((await readFile(info.outputPath('post.gif'))).subarray(0, 3).toString()).toBe('GIF')
  await page.setContent(await read('tour.html'))
  await expect(page.getByRole('heading', { name: 'Open & edit' })).toBeVisible()
  await page.locator('section:visible .pin').click()
  await expect(page.getByRole('heading', { name: 'Publish' })).toBeVisible()
  await run(dir, 'walk.crumb', '-o', 'restored.html', '--locale', 'zh')
  expect(await read('restored.html')).toContain('Open &amp; edit')
  expect(await read('restored.html')).toContain('下一步')
  expect((await run(dir, ...args, '--check')).stdout).toContain('Checked README.md')
  const changed = md.replace('### 2. Publish', '### 2. Stale')
  await writeFile(info.outputPath('README.md'), changed)
  await expect(run(dir, ...args, '--check')).rejects.toThrow(/outdated output files/)
  expect(await read('README.md')).toBe(changed)
  const handWritten = '# High level\n\n### Publish your work\n\n<!-- framecrumb:start -->\n'
  const end = '<!-- framecrumb:end -->\n\n## Next tasks\n'
  await writeFile(info.outputPath('README.md'), handWritten + end)
  const embed = ['step a.png', 'step b.png', '--config', 'copy.json', '--embed', 'README.md']
  await run(dir, ...embed, '--force')
  const nested = await read('README.md')
  expect(nested).not.toContain('## Friendly walkthrough')
  expect(nested.startsWith(handWritten + '\n#### 1. Open &amp; edit')).toBe(true)
  expect(nested.endsWith(end)).toBe(true)
  await writeFile(info.outputPath('README.assets/step-03.png'), 'old image')
  await writeFile(info.outputPath('README.assets/user.png'), 'unrelated content')
  for (const mode of ['--force', '--check']) {
    const { stderr } = await run(dir, ...embed, mode)
    expect(stderr).toContain('Review unused screenshots')
    expect(stderr).toContain('step-03.png')
    expect(stderr).not.toContain('user.png')
    expect(await read('README.assets/step-03.png')).toBe('old image')
    expect(await read('README.assets/user.png')).toBe('unrelated content')
  }
  await writeFile(info.outputPath('README.md'), '# Missing markers')
  await expect(
    run(dir, 'step a.png', '-o', 'should-not-exist.html', '--embed', 'README.md', '--force'),
  ).rejects.toThrow(/ordered pair/)
  expect(await read('README.md')).toBe('# Missing markers')
  expect(await readdir(dir)).not.toContain('should-not-exist.html')
  expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([])
})

test('CLI uses real local trace actions and fails safely on a changed step', async ({
  browser,
  page: editor,
}, info) => {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } })
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
    const page = await context.newPage()
    await page.setContent(
      '<body style="background:#223344"><button onclick="document.body.style.background=\'#eee\'">FAKE-PRIVATE-NAME</button>',
    )
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    // The recorder can coalesce setContent with the first blank paint. A
    // second real paint gives the filmstrip a pre-click view of the button.
    await page.waitForTimeout(175)
    await page.evaluate(() => {
      document.body.style.background = '#263748'
    })
    await page.waitForTimeout(175)
    await page.getByRole('button', { name: 'FAKE-PRIVATE-NAME' }).click()
    await page.waitForTimeout(350)
    await context.tracing.stop({ path: info.outputPath('sample.zip') })
  } finally {
    await context.close()
  }
  const dir = info.outputDir
  await editor.goto('/?lang=en')
  await editor.getByTestId('files').setInputFiles(info.outputPath('sample.zip'))
  await expect(editor.getByRole('textbox', { name: 'Step title' })).toBeVisible()
  await editor.getByRole('textbox', { name: 'Step title' }).fill('New heading')
  await editor.getByRole('button', { name: 'Duplicate step' }).click()
  await editor.getByRole('textbox', { name: 'Step title' }).fill('Follow-up')
  await editor.getByRole('button', { name: 'Export', exact: true }).click()
  await editor.getByRole('button', { name: /CLI config/ }).click()
  const [copy] = await Promise.all([
    editor.waitForEvent('download'),
    editor.getByRole('button', { name: 'Download', exact: true }).click(),
  ])
  await copy.saveAs(info.outputPath('browser.json'))
  const browserConfig = await readFile(info.outputPath('browser.json'), 'utf8')
  expect(browserConfig).not.toContain('FAKE-PRIVATE-NAME')
  expect(browserConfig).not.toContain('data:image')
  expect(
    JSON.parse(browserConfig)
      .steps.slice(0, 2)
      .map((s: { from: number }) => s.from),
  ).toEqual([1, 1])
  await run(dir, 'sample.zip', '--config', 'browser.json', '--locale', 'zh', '-o', 'copied.crumb')
  const copied = JSON.parse(await readFile(info.outputPath('copied.crumb'), 'utf8'))
  expect(copied.frames[0].title).toBe('New heading')
  expect(copied.frames[1].title).toBe('Follow-up')
  expect(copied.frames[0].src).toEqual(copied.frames[1].src)
  await run(dir, 'sample.zip', '--write-config', 'review.json')
  const template = await readFile(info.outputPath('review.json'), 'utf8')
  expect(template).not.toContain('FAKE-PRIVATE-NAME')
  expect(template).not.toContain('data:image')
  const config = JSON.parse(template)
  const i = config.steps.findIndex((s: { expect: string }) => s.expect === 'Click the button')
  const captions = config.steps.map((s: { expect: string }) => s.expect)
  expect(i, 'Trace captions: ' + JSON.stringify(captions)).toBeGreaterThanOrEqual(0)
  config.steps[i].title = 'Save the workspace'
  await writeFile(info.outputPath('review.json'), JSON.stringify(config))
  await run(dir, 'sample.zip', '--config', 'review.json', '--no-timestamps', '-o', 'guide.crumb')
  const project = JSON.parse(await readFile(info.outputPath('guide.crumb'), 'utf8'))
  expect(project.frames[i].title).toBe('Save the workspace')
  expect(project.frames[i].pin.x).toBeGreaterThan(0)
  // A pin over a blank first paint or the pale result would be misleading.
  const bg = await pixel(editor, project.frames[i].src, 0.9, 0.9)
  expect(bg[0]).toBeLessThan(65)
  expect(bg[2]).toBeGreaterThan(bg[0])
  expect(project.frames[i].time).toBeNull()
  config.steps[i].expect = 'A stale action'
  await writeFile(info.outputPath('review.json'), JSON.stringify(config))
  await expect(run(dir, 'sample.zip', '--config', 'review.json', '-o', 'guide.html')).rejects.toThrow(
    /changed/,
  )
  expect(await readdir(dir)).not.toContain('guide.html')
})

test('CLI detects a real WebM and accepts explicit timestamps for repeatable video cuts', async ({
  page,
}, info) => {
  const available = await page.evaluate(
    () => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm;codecs=vp8'),
  )
  test.skip(!available, 'The fixture browser cannot record VP8 video.')
  const webm = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(12)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const parts: Blob[] = []
    const data = new Promise<string>((resolve, reject) => {
      recorder.ondataavailable = (e) => parts.push(e.data)
      recorder.onerror = () => reject(new Error('Fixture recording failed'))
      recorder.onstop = () => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1])
        reader.readAsDataURL(new Blob(parts))
      }
    })
    recorder.start(250)
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = i < 10 ? '#cc2317' : '#1741cc'
      ctx.fillRect(0, 0, 320, 180)
      ctx.fillStyle = 'white'
      ctx.fillRect(i, 5, 4, 5)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    recorder.stop()
    for (const track of stream.getTracks()) track.stop()
    return data
  })
  const dir = info.outputDir
  await writeFile(info.outputPath('capture.webm'), Buffer.from(webm, 'base64'))
  await run(dir, 'capture.webm', '--write-config', 'auto.json')
  const auto = JSON.parse(await readFile(info.outputPath('auto.json'), 'utf8'))
  expect(auto.steps.length).toBeGreaterThanOrEqual(2)
  expect(auto.steps[0].at).toBeGreaterThanOrEqual(0)
  await writeFile(
    info.outputPath('video.json'),
    JSON.stringify({
      steps: [
        { at: 0.3, title: 'Red' },
        { at: 1.65, title: 'Blue', note: 'Edited instruction' },
      ],
    }),
  )
  await writeFile(
    info.outputPath('local.vtt'),
    'WEBVTT\n\n00:00.100 --> 00:00.500\n<i>选择红色</i>\n\n00:01.500 --> 00:01.800\nPrivate draft\n\n03:12.000 --> 03:13.000\nUnrelated track\n',
  )
  const args = [
    'capture.webm',
    '--config',
    'video.json',
    '--captions',
    'local.vtt',
    '-o',
    'cuts.crumb',
    '--write-config',
    'with-notes.json',
  ]
  const { stdout, stderr } = await run(dir, ...args)
  expect(stdout).toContain('steps filled: 1, notes kept from config: 1')
  expect(stderr).toContain('unmatched cues: 1')
  const copy = JSON.parse(await readFile(info.outputPath('with-notes.json'), 'utf8'))
  expect(copy.steps.map((s: { note: string }) => s.note)).toEqual(['选择红色', 'Edited instruction'])
  const project = JSON.parse(await readFile(info.outputPath('cuts.crumb'), 'utf8'))
  expect(project.frames.map((f: { note: string }) => f.note)).toEqual(['选择红色', 'Edited instruction'])
  await run(dir, ...args, '--check')
  await writeFile(info.outputPath('off.srt'), '1\n00:20:00,500 --> 00:20:01,000\nToo late\n')
  await expect(run(dir, 'capture.webm', '--captions', 'off.srt', '-o', 'bad.html')).rejects.toThrow(
    /No captions matched/,
  )
  await expect(run(dir, 'cuts.crumb', '--captions', 'off.srt', '-o', 'bad.html')).rejects.toThrow(
    /needs one video/,
  )
  expect(await readdir(dir)).not.toContain('bad.html')
  expect(project.frames.map((f: { time: number }) => f.time)).toEqual([0.3, 1.65])
  expect((await pixel(page, project.frames[0].src, 0.5, 0.5))[0]).toBeGreaterThan(170)
  expect((await pixel(page, project.frames[1].src, 0.5, 0.5))[2]).toBeGreaterThan(170)
})
