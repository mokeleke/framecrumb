import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

// Use the same local FFmpeg installation as Playwright's recorder.
export async function playwrightFfmpeg() {
  const metadata = new URL('browsers.json', import.meta.resolve('playwright-core/package.json'))
  const { browsers } = JSON.parse(await readFile(metadata, 'utf8'))
  const { revision } = browsers.find((entry) => entry.name === 'ffmpeg')
  const cache = chromium.executablePath().split(/[\\/]chromium-\d+[\\/]/)[0]
  const binary = { win32: 'ffmpeg-win64.exe', darwin: 'ffmpeg-mac', linux: 'ffmpeg-linux' }[process.platform]
  return join(cache, 'ffmpeg-' + revision, binary)
}

// A second VP9 pass makes static parts of a recording cheaper to store
// and removes the original container's capture date.
export async function compact(source, target, keyframeInterval = 75) {
  const ffmpeg = await playwrightFfmpeg()
  execFileSync(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-i',
      source,
      '-map_metadata',
      '-1',
      '-an',
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '0',
      '-crf',
      '22',
      '-deadline',
      'good',
      '-cpu-used',
      '3',
      '-threads',
      '2',
      '-g',
      String(keyframeInterval),
      '-y',
      target,
    ],
    { windowsHide: true },
  )
}
