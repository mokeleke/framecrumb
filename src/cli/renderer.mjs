import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// Source checkouts compile on demand. Release builds call this once at pack time
// and remove the build tool from the installed program.
export async function buildBrowser() {
  const { build } = await import('esbuild')
  return build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
    entryPoints: ['src/cli/browser.ts'],
    metafile: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'FramecrumbCLI',
    bundle: true,
    write: false,
    target: 'es2022',
    minify: true,
    logLevel: 'silent',
  })
}

async function collect(page, type) {
  const { size, closeups } = await page.evaluate((type) => globalThis.FramecrumbCLI.render(type), type)
  if (closeups !== undefined)
    console.log(
      'Framecrumb · ' +
        (closeups === 0
          ? `No isolated change found. ${type.toUpperCase()} kept the full view.`
          : closeups === 1
            ? 'Zoomed in on one change.'
            : `Zoomed in on ${closeups} changes.`),
    )
  const data = Buffer.alloc(size)
  const chunk = 1024 * 1024
  for (let start = 0; start < size; start += chunk) {
    const base64 = await page.evaluate(
      ([i, length]) => globalThis.FramecrumbCLI.chunk(i, length),
      [start, chunk],
    )
    const written = data.write(base64, start, 'base64')
    if (written !== Math.min(chunk, size - start)) throw new Error('Interrupted artifact transfer.')
  }
  return data
}

export async function withRenderer(inputs, kind, settings, recipe, callback, before) {
  const { chromium } = await import('playwright')
  const content =
    typeof FRAMECRUMB_RELEASE === 'undefined'
      ? (await buildBrowser()).outputFiles[0].text
      : await readFile(new URL('../lib/browser.js', import.meta.url), 'utf8')
  const browser = await chromium.launch({ headless: true }).catch((error) => {
    if (error.message.includes("Executable doesn't exist")) {
      const { version } = createRequire(import.meta.url)('playwright/package.json')
      throw new Error(
        'Chromium is missing. Run npx playwright@' +
          version +
          ' install --only-shell chromium and try again.',
      )
    }
    throw error
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    void browser.close().catch(() => {})
  }, 300_000)
  try {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
    })
    // A local file gives Chromium a secure context for WebCodecs.
    // Keep networking blocked and load only the packaged input shell.
    const shell = typeof FRAMECRUMB_RELEASE === 'undefined' ? './shell.html' : '../lib/shell.html'
    const url = new URL(shell, import.meta.url).href
    await context.route('**/*', (route) =>
      route.request().isNavigationRequest() && route.request().url() === url
        ? route.continue()
        : route.abort(),
    )
    const page = await context.newPage()
    await page.goto(url)
    await page.addScriptTag({ content })
    if (before) {
      await page.locator('input').setInputFiles(before.files)
      const prior = await page.evaluate(
        async ({ kind, options }) => {
          const result = await globalThis.FramecrumbCLI.prepare(kind, options, {})
          globalThis.FramecrumbCLI.keepBaseline()
          return result.review
        },
        { kind: before.kind, options: { ...settings, captions: undefined, instructions: undefined } },
      )
      if (prior) console.warn('Framecrumb · Before · ' + prior)
    }
    await page.locator('input').setInputFiles(inputs)
    const result = await page.evaluate(
      ({ kind, settings, recipe }) => globalThis.FramecrumbCLI.prepare(kind, settings, recipe),
      { kind, settings, recipe },
    )
    await callback(
      result,
      (type) => collect(page, type),
      async (check) => {
        if (check) await page.locator('input').setInputFiles(check.files)
        return page.evaluate(
          (data) => globalThis.FramecrumbCLI.review(data),
          check && {
            states: check.states,
            documentChanged: check.documentChanged,
            extraFiles: check.extraFiles,
          },
        )
      },
    )
    if (timedOut) throw new Error()
  } catch (error) {
    if (timedOut) throw new Error('Rendering exceeded five minutes. Use a shorter recording or fewer steps.')
    throw error
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}
