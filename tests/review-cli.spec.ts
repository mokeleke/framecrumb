import { execFile } from 'node:child_process'
import { appendFile, copyFile, link, readFile, readdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

test.use({ trace: 'off' })
const root = fileURLToPath(new URL('..', import.meta.url))
const cli = join(root, 'bin/framecrumb.mjs')
const run = promisify(execFile)
const command = (info: TestInfo, ...args: string[]) =>
  run(process.execPath, [cli, ...args], { cwd: info.outputPath('.'), windowsHide: true, timeout: 45_000 })
const read = (info: TestInfo, path: string) => readFile(info.outputPath(path), 'utf8')
const image = (n: number) => join(root, 'examples/playwright/README.assets/step-0' + n + '.png')

async function captures(page: Page, info: TestInfo) {
  await page.setViewportSize({ width: 640, height: 360 })
  for (const [name, color] of [
    ['old', '#c9202d'],
    ['new', '#132ae0'],
  ]) {
    await page.setContent(`<body style="background:${color}"><h1>Settings</h1>`)
    await page.screenshot({ path: info.outputPath(name + '.png') })
  }
}

async function pixels(page: Page) {
  return page.locator('article img').evaluateAll(async (images) => {
    const ctx = document.createElement('canvas').getContext('2d')!
    return Promise.all(
      (images as HTMLImageElement[]).map(async (img) => {
        await img.decode()
        ctx.canvas.width = img.naturalWidth
        ctx.canvas.height = img.naturalHeight
        ctx.drawImage(img, 0, 0)
        const at = (p: number) =>
          [...ctx.getImageData(img.naturalWidth * p, img.naturalHeight * p, 1, 1).data].slice(0, 3)
        return { masked: at(0.5), visible: at(0.75) }
      }),
    )
  })
}

test('review pairs offline captures, covers both sides and keeps private inputs out of HTML and PNG', async ({
  page,
  browser,
}, info) => {
  await captures(page, info)
  const secret = 'OLD-METADATA-DO-NOT-PUBLISH'
  await appendFile(info.outputPath('old.png'), secret)
  await writeFile(
    info.outputPath('settings.json'),
    JSON.stringify({
      steps: [
        {
          title: 'Save <changes>',
          note: 'PRIVATE-NOTE',
          marks: [{ kind: 'mask', x: 0.4, y: 0.4, w: 0.2, h: 0.2 }],
        },
      ],
    }),
  )
  const args = [
    'new.png',
    '--before',
    'old.png',
    '--title',
    'Release <notes>',
    '--config',
    'settings.json',
    '--no-credit',
    '--report',
    'report.html',
    '--report',
    'report.png',
  ]
  const { stdout } = await command(info, ...args)
  expect(stdout).toContain('1 step to review, 0 unchanged')
  expect(stdout).not.toContain('document changed')
  const html = await read(info, 'report.html')
  expect(html).not.toMatch(/<script|https?:\/\/|PRIVATE-NOTE|old\.png|new\.png|settings\.json|OLD-METADATA/)
  expect(html).toContain('Save &lt;changes&gt;')
  expect(html).toContain('Check redactions')
  expect(html).toContain('Screenshot changed')
  expect(html).toContain('Annotations changed')
  const png = await readFile(info.outputPath('report.png'))
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.includes(Buffer.from(secret))).toBe(false)
  const context = await browser.newContext({ javaScriptEnabled: false, offline: true })
  const network: string[] = []
  context.on('request', (r) => {
    if (/^https?:/.test(r.url())) network.push(r.url())
  })
  try {
    const result = await context.newPage()
    await result.goto(pathToFileURL(info.outputPath('report.html')).href)
    await expect(result.locator('h1')).toHaveText('Release <notes>')
    const values = await pixels(result)
    expect(values).toHaveLength(2)
    expect(values.every((v) => Math.max(...v.masked) < 45)).toBeTruthy()
    expect(values[0].visible[0]).toBeGreaterThan(160)
    expect(values[1].visible[2]).toBeGreaterThan(160)
    await expect(result.locator('.region').first()).toBeVisible()
    expect(network).toEqual([])
  } finally {
    await context.close()
  }
  await command(info, ...args, '--force')
  expect((await readFile(info.outputPath('report.png'))).equals(png)).toBe(true)
  expect(await read(info, 'report.html')).toBe(html)
})

test('check writes new reports even on drift, never updates the guide and only reads expected screenshots', async ({
  page,
}, info) => {
  await captures(page, info)
  const old = 'README.assets/step-01.png'
  const generate = ['--embed', 'README.md', '--no-credit']
  await writeFile(
    info.outputPath('README.md'),
    '# Private heading\n<!-- framecrumb:start -->\n<!-- framecrumb:end -->\nPRIVATE-MARKDOWN\n',
  )
  await command(info, 'old.png', ...generate, '--force')
  await writeFile(info.outputPath('README.assets/step-02.png'), 'PRIVATE-STALE-IMAGE')
  const md = await read(info, 'README.md')
  const bytes = await readFile(info.outputPath(old))
  const check = (file: string, name: string, ...args: string[]) =>
    command(info, file, ...generate, '--check', '--report', name + '.html', ...args)
  const pass = await check('old.png', 'same')
  expect(pass.stdout).toContain('Checked README.md')
  expect(pass.stderr).toContain('step-02.png')
  expect(await read(info, 'same.html')).toContain('No changes detected')
  expect(await read(info, 'same.html')).toContain('Extra numbered images excluded: 1')
  await expect(check('new.png', 'changed', '--report', 'changed.png')).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringMatching(/outdated output files[\s\S]*step-01.png/),
  })
  expect(await read(info, 'changed.html')).toContain('Screenshot changed')
  expect(await read(info, 'changed.html')).not.toMatch(/PRIVATE-|Private heading/)
  expect((await readFile(info.outputPath('changed.png'))).subarray(1, 4).toString()).toBe('PNG')
  expect(await read(info, 'README.md')).toBe(md)
  expect((await readFile(info.outputPath(old))).equals(bytes)).toBeTruthy()
  await expect(check('old.png', 'changed')).rejects.toThrow(/already exists.*new report path/)
  expect(await read(info, 'changed.html')).toContain('Screenshot changed')
  await expect(check('old.png', 'text', '--title', 'Edited')).rejects.toThrow(/outdated output/)
  expect(await read(info, 'text.html')).toContain('Only the document changed')
  expect(await read(info, 'text.html')).not.toContain('data:image/')
  await writeFile(
    info.outputPath('masks.json'),
    JSON.stringify({
      marks: [{ kind: 'mask', x: 0.38, y: 0.38, w: 0.24, h: 0.24 }],
    }),
  )
  await expect(check('new.png', 'covered', '--config', 'masks.json')).rejects.toThrow(/outdated output/)
  await page.goto(pathToFileURL(info.outputPath('covered.html')).href)
  const both = await pixels(page)
  expect(both).toHaveLength(2)
  expect(both.every(({ masked }) => Math.max(...masked) < 45)).toBeTruthy()
  expect((await readFile(info.outputPath(old))).equals(bytes)).toBeTruthy()
  await appendFile(info.outputPath(old), 'PRIVATE-METADATA')
  await expect(check('old.png', 'bytes')).rejects.toThrow(/outdated output/)
  expect(await read(info, 'bytes.html')).toContain('File bytes differ')
  expect(await read(info, 'bytes.html')).not.toContain('PRIVATE-')
  await unlink(info.outputPath(old))
  await expect(check('old.png', 'missing')).rejects.toThrow(/outdated output/)
  expect(await read(info, 'missing.html')).toContain('Step added')
  expect(await readdir(info.outputPath('README.assets'))).toEqual(['step-02.png'])
  expect(await read(info, 'README.assets/step-02.png')).toBe('PRIVATE-STALE-IMAGE')
  expect(await read(info, 'README.md')).toBe(md)
})

test('a shorter masked project protects unmatched screenshots and preserves the remaining notes', async ({
  page,
}, info) => {
  await captures(page, info)
  const raw = await readFile(info.outputPath('old.png'))
  const project = {
    format: 'framecrumb',
    version: 1,
    title: 'Compare',
    frames: [
      {
        title: 'Visible title',
        note: 'PRIVATE',
        time: null,
        marks: [],
        burned: [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }],
        src: 'data:image/png;base64,' + raw.toString('base64'),
      },
    ],
  }
  await writeFile(info.outputPath('one.crumb'), JSON.stringify(project))
  await command(info, 'one.crumb', '--before', 'new.png', '--before', 'old.png', '--report', 'shorter.html')
  await page.goto(pathToFileURL(info.outputPath('shorter.html')).href)
  await expect(page.locator('article.removed')).toHaveCount(1)
  const all = await pixels(page)
  expect(all).toHaveLength(3)
  expect(all.every(({ masked }) => Math.max(...masked) < 45)).toBeTruthy()
  expect(await read(info, 'shorter.html')).not.toContain('PRIVATE')
  expect(await read(info, 'shorter.html')).toContain('All mask positions cover every screen')
})

test('review output validation protects source files, previous artifacts and Markdown asset folders', async ({}, info) => {
  await copyFile(image(1), info.outputPath('old.png'))
  await link(info.outputPath('old.png'), info.outputPath('hardlink.png'))
  const pair = (file: string, ...extra: string[]) =>
    command(info, image(2), '--before', 'old.png', '--report', file, '--force', ...extra)
  await expect(pair('hardlink.png')).rejects.toThrow(/overwrite an input/)
  await expect(pair('old.png')).rejects.toThrow(/overwrite an input/)
  await expect(pair('new.html', '-o', 'new.html')).rejects.toThrow(/Duplicate output/)
  await expect(pair('new.gif')).rejects.toThrow(/--report needs/)
  await expect(pair('new.html', '--report', './new.html')).rejects.toThrow(/Duplicate output/)
  await expect(command(info, 'old.png', '--report', 'new.html')).rejects.toThrow(/Use --report/)
  await expect(command(info, 'old.png', '--before', image(2), '-o', 'bad.html')).rejects.toThrow(
    /--before requires/,
  )
  const check = (...args: string[]) =>
    command(info, 'old.png', '--check', '-o', 'Guide.md', '--report', ...args)
  await expect(check('Guide.assets/step-01.png')).rejects.toThrow(/outside the Markdown assets/)
  await expect(check('review.png', '--before', image(2))).rejects.toThrow(/choose one/)
  await expect(check('review.png', '-o', 'also.html')).rejects.toThrow(/choose one/)
  await command(info, 'old.png', '-o', 'Guide.md')
  await symlink(
    info.outputPath('Guide.assets'),
    info.outputPath('alias'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  await expect(check('alias/nested/result.html')).rejects.toThrow(/outside the Markdown assets/)
  await writeFile(info.outputPath('Guide.assets/step-01.png'), 'THIS-IS-NOT-A-SCREENSHOT')
  await expect(check('invalid.html')).rejects.toThrow()
  expect((await readdir(info.outputDir)).filter((f) => /\.(html|tmp)$/.test(f))).toEqual([])
  expect(await read(info, 'Guide.assets/step-01.png')).toBe('THIS-IS-NOT-A-SCREENSHOT')
})

test('multiple baseline screenshots and local projects expose additions, removals and notes-only edits', async ({}, info) => {
  const base = ['--before', image(1), '--before', image(2)]
  await command(info, image(1), image(2), image(3), ...base, '--report', 'added.html', '-o', 'v1.crumb')
  const added = await read(info, 'added.html')
  expect(added).toContain('Step added')
  expect(added.match(/<article /g)).toHaveLength(1)
  const project = JSON.parse(await read(info, 'v1.crumb'))
  project.frames[0].note = 'REMOVED-PRIVATE-NOTE'
  project.frames[2].title = 'REMOVED-PRIVATE-TITLE'
  await writeFile(info.outputPath('annotated.crumb'), JSON.stringify(project))
  await command(info, 'v1.crumb', '--before', 'annotated.crumb', '--report', 'notes.html')
  expect(await read(info, 'notes.html')).toContain('Instructions changed')
  expect(await read(info, 'notes.html')).not.toMatch(/REMOVED-PRIVATE-|Screenshot changed/)
  await command(
    info,
    image(1),
    image(2),
    '--before',
    'annotated.crumb',
    '--report',
    'removed.html',
    '--locale',
    'zh',
  )
  const removed = await read(info, 'removed.html')
  expect(removed).toContain('已删除步骤')
  expect(removed).not.toContain('REMOVED-PRIVATE-')
})

test('real recording and Playwright trace can each serve as a review baseline', async ({ browser }, info) => {
  const video = join(root, 'examples/recording/sample.webm')
  const replay = await command(
    info,
    video,
    '--before',
    video,
    '--report',
    'recording.html',
    '--title',
    'Checklist',
  )
  expect(replay.stdout).toContain('0 steps to review, 5 unchanged')
  expect(await read(info, 'recording.html')).toContain('No changes detected')
  const context = await browser.newContext({ offline: true, viewport: { width: 640, height: 400 } })
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
    const page = await context.newPage()
    await page.setContent('<button onclick="document.body.style.background=\'#092273\'">Next</button>')
    await page.waitForTimeout(350)
    await page.getByRole('button').click()
    await page.waitForTimeout(350)
    await context.tracing.stop({ path: info.outputPath('PRIVATE-TRACE.zip') })
  } finally {
    await context.close()
  }
  await command(info, 'PRIVATE-TRACE.zip', '--before', 'PRIVATE-TRACE.zip', '--report', 'trace.html')
  expect(await read(info, 'trace.html')).toContain('No changes detected')
  await command(info, image(1), '--before', 'PRIVATE-TRACE.zip', '--report', 'new.html')
  expect(await read(info, 'new.html')).not.toContain('PRIVATE-TRACE')
  expect(await read(info, 'new.html')).toContain('Original image dimensions changed')
})

test('a local checklist supplies only the new guide and mismatches never replace outputs', async ({}, info) => {
  const src = 'my steps.md'
  const steps = ['Choose Open', 'Check Record the walkthrough']
  const list = '- [ ] ' + steps[0] + '\r\n\r\n- [x] ' + steps[1] + '\r\n'
  await writeFile(info.outputPath(src), list)
  const base = [image(1), image(2), '--instructions', src]
  const guide = [...base, '-o', 'guide.md']
  await command(
    info,
    ...guide,
    '--write-config',
    'steps.json',
    '--before',
    image(1),
    '--before',
    image(2),
    '--report',
    'diff.html',
  )
  const config = JSON.parse(await read(info, 'steps.json'))
  expect(config.steps.map((s: { note: string }) => s.note)).toEqual(steps)
  const review = await read(info, 'diff.html')
  expect(review).toContain('Instructions changed')
  expect(review).not.toMatch(/Check Record the walkthrough|Screenshot changed/)
  const saved = await read(info, 'guide.md')
  expect(saved).toContain('Choose Open')
  expect(saved).not.toContain('- [ ]')
  await command(info, ...guide, '--check')
  await expect(command(info, ...base, '-o', src, '--force')).rejects.toThrow(/overwrite an input/)
  expect(await read(info, src)).toBe(list)
  await writeFile(info.outputPath(src), 'One line\n')
  await expect(command(info, ...guide, '--force')).rejects.toThrow(/Found 1 for 2 steps/)
  await writeFile(info.outputPath(src), 'First\nSecond\n')
  await expect(command(info, ...guide, '--config', 'steps.json', '--force')).rejects.toThrow(
    /Step 1 already has different/,
  )
  await expect(command(info, ...guide, '--check')).rejects.toThrow(/outdated output/i)
  expect(await read(info, 'guide.md')).toBe(saved)
})
