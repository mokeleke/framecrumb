import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'
import { checklistFixture } from './fixture.mjs'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '../..')
const work = join(directory, '.recordings')
const trace = join(work, 'trace.zip')
const readme = join(directory, 'README.md')

async function record(target = trace, snapshots = true) {
  // Embed the installed font so the example needs neither a web server nor a CDN.
  const font = '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'
  const bytes = await readFile(resolve(directory, font))
  const source = await readFile(join(directory, 'index.html'), 'utf8')
  const html = source.replace(font, 'data:font/woff2;base64,' + bytes.toString('base64'))
  const browser = await chromium.launch({
    args: ['--disable-lcd-text', '--font-render-hinting=none', '--force-color-profile=srgb'],
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 800, height: 500 },
      deviceScaleFactor: 1,
      locale: 'en-US',
      colorScheme: 'light',
      reducedMotion: 'reduce',
      offline: true,
    })
    const page = await context.newPage()
    await page.setContent(html)
    await page.evaluate(async () => {
      await document.fonts.ready
      if (!document.fonts.check('14px Inter')) throw new Error('The local Inter font did not load.')
    })
    const tab = (name) => page.getByRole('tab', { name, exact: true })
    // Click each tab's icon so the exported number leaves the label readable.
    const icon = { position: { x: 22, y: 20 } }
    const task = page.getByRole('checkbox', { name: 'Record the walkthrough' })
    const items = page.getByRole('checkbox')
    // Assertions establish app state. Give Playwright's sampled filmstrip time
    // to record it before the next interaction changes the screen.
    const paint = () => page.waitForTimeout(350)
    await expect(items).toHaveCount(4)
    await context.tracing.start({ screenshots: true, snapshots, sources: false })
    await paint()

    await tab('Open').click(icon)
    await expect(items).toHaveCount(3)
    await expect(task).not.toBeChecked()
    await paint()

    await task.click()
    await expect(items).toHaveCount(2)
    await expect(task).toHaveCount(0)
    await expect(page.locator('#total')).toHaveText('2 of 4')
    await paint()

    await tab('Done').click(icon)
    await expect(items).toHaveCount(2)
    await expect(task).toBeChecked()
    await paint()
    await context.tracing.stop({ path: target })
  } finally {
    await browser.close()
  }
}

async function run(target, check) {
  await record()
  execFileSync(
    process.execPath,
    [
      'bin/framecrumb.mjs',
      relative(root, trace),
      '--config',
      relative(root, join(directory, 'steps.json')),
      '--no-timestamps',
      '--no-credit',
      '--embed',
      relative(root, target),
      check ? '--check' : '--force',
    ],
    { cwd: root, stdio: 'inherit', windowsHide: true },
  )
}

async function main() {
  const flags = process.argv.slice(2)
  if (flags.length > 1 || (flags.length && !['--check', '--verify', '--fixture'].includes(flags[0])))
    throw new Error('Usage: node examples/playwright/run.mjs [--check | --verify | --fixture]')
  await mkdir(work, { recursive: true })
  if (flags[0] === '--fixture') {
    const path = join(work, 'for-fixture.zip')
    await record(path, false)
    const bytes = checklistFixture(await readFile(path))
    await writeFile(join(directory, 'checklist.zip'), bytes)
    console.log('Wrote a minimal checklist example. Review the four screenshots before committing it.')
    return
  }
  if (flags[0] === '--verify') {
    // A portable CI smoke test, including on systems that rasterize fonts
    // differently from the machine that produced the checked-in PNGs.
    const scratch = join(work, 'README.md')
    await writeFile(scratch, await readFile(readme))
    await run(scratch, false)
    await run(scratch, true)
  } else {
    await run(readme, flags[0] === '--check')
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
