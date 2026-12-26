import { writeFile } from 'node:fs/promises'
import { PNG } from 'pngjs'

// Capture only the requested viewport and authored text. Never subscribe to
// browser events, enumerate the DOM or record a trace on the caller's behalf.
const MASK = '#171a21'
const MAX_PROJECT = 128 * 1024 * 1024
const MAX_FRAME = 32 * 1024 * 1024

function options(value, allowed) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  ) {
    throw new TypeError('Expected capture options: ' + allowed.join(', ') + '.')
  }
}
function text(value, kind, max) {
  if (typeof value !== 'string' || value.length > max || (kind !== 'note' && !value.trim())) {
    throw new TypeError(`Invalid ${kind}. Supply at most ${max} characters.`)
  }
  return value
}
function masks(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 128)
    throw new TypeError('mask must be a list of up to 128 locators.')
  return [...value]
}
async function measure(page, locator, name) {
  try {
    if (locator.page() !== page || (await locator.count()) !== 1 || !(await locator.isVisible()))
      throw new Error()
    const box = await locator.boundingBox({ timeout: 3000 })
    if (
      !box ||
      ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
      box.width <= 0 ||
      box.height <= 0
    )
      throw new Error()
    return box
  } catch {
    // Don't repeat selectors, URLs or page text in errors.
    throw new Error(`The ${name} must match one visible element on this page. Wait for it before capture.`)
  }
}

function position(box, width, height) {
  const x = (box.x + box.width / 2) / width,
    y = (box.y + box.height / 2) / height
  if (x < 0 || x >= 1 || y < 0 || y >= 1) throw new Error('Scroll the target into view before capture.')
  return { x, y }
}

function region(box, width, height) {
  const x = Math.max(0, Math.floor(box.x)),
    y = Math.max(0, Math.floor(box.y))
  const w = Math.min(width, Math.ceil(box.x + box.width)) - x
  const h = Math.min(height, Math.ceil(box.y + box.height)) - y
  if (w <= 0 || h <= 0)
    throw new Error('A mask is outside the captured viewport. Review the page before capture.')
  return { x: x / width, y: y / height, w: w / width, h: h / height }
}

// The browser may antialias a native mask if its box has fractional
// coordinates. Burn every pixel of the recorded rectangle into the PNG too.
// Avoid sending screenshot bytes back through the application's page.
function flatten(png, burned, width, height) {
  if (!burned.length) return png
  const image = PNG.sync.read(png)
  const color = Buffer.from(MASK.slice(1) + 'ff', 'hex')
  for (const rect of burned) {
    const left = Math.round(rect.x * width)
    const right = left + Math.round(rect.w * width)
    const top = Math.round(rect.y * height)
    const bottom = top + Math.round(rect.h * height)
    for (let y = top; y < bottom; y++) {
      image.data.fill(color, (y * width + left) * 4, (y * width + right) * 4)
    }
  }
  const result = PNG.sync.write({ width, height, data: image.data })
  if (result.length > MAX_FRAME) throw new Error('Masked screenshot exceeds 32 MiB. Reduce the viewport.')
  return result
}

function dimensions(png, viewport) {
  if (
    !Buffer.isBuffer(png) ||
    png.length < 24 ||
    png.length > MAX_FRAME ||
    !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    throw new Error('Expected a PNG screenshot under 32 MiB.')
  const w = png.readUInt32BE(16),
    h = png.readUInt32BE(20)
  if (!w || !h || w * h > 64e6 || Math.max(w, h) > 32000 || Math.max(w / h, h / w) > 30)
    throw new Error('The viewport is too large or too narrow. Use a smaller, conventional viewport.')
  if (viewport && (viewport.width !== w || viewport.height !== h))
    throw new Error(
      'The screenshot does not match the viewport. Use a fixed viewport with one CSS pixel per output pixel.',
    )
  return [w, h]
}

export function createGuide(page, settings) {
  options(settings, ['title', 'mask'])
  const title = text(settings.title, 'guide title', 140)
  const shared = masks(settings.mask)
  const frames = []
  let busy = false
  let bytes = Buffer.byteLength(JSON.stringify({ format: 'framecrumb', version: 1, title, frames }))

  async function capture(label, config = {}) {
    if (busy) throw new Error('Wait for the current capture to finish.')
    if (frames.length >= 48) throw new Error('Start another guide after 48 steps.')
    busy = true
    try {
      options(config, ['target', 'mask', 'note'])
      const name = text(label, 'step title', 140)
      const note = text(config.note === undefined ? '' : config.note, 'note', 2000)
      const mask = [...new Set([...shared, ...masks(config.mask)])]
      if (mask.length > 128) throw new Error('Use at most 128 masks per step.')
      const target = config.target
      const boxes = () =>
        Promise.all([
          ...mask.map((m, i) => measure(page, m, 'mask at position ' + (i + 1))),
          ...(target === undefined ? [] : [measure(page, target, 'target')]),
        ])
      const before = await boxes()
      const viewport = page.viewportSize()
      // Ask Playwright to mask the screenshot at capture time. A trace or a
      // separate full-page screenshot could contain different, unmasked pixels.
      const png = await page.screenshot({ type: 'png', scale: 'css', fullPage: false, mask, maskColor: MASK })
      const [width, height] = dimensions(png, viewport)
      const after = await boxes()
      if (
        after.some((box, i) =>
          ['x', 'y', 'width', 'height'].some((k) => Math.abs(box[k] - before[i][k]) > 0.25),
        )
      )
        throw new Error('A target or mask moved during capture. Wait for the page to settle and try again.')
      const pin = target === undefined ? undefined : position(before.at(-1), width, height)
      const burned = before.slice(0, mask.length).map((b, i) => {
        const end = after[i]
        const x = Math.min(b.x, end.x)
        const y = Math.min(b.y, end.y)
        return region(
          {
            x,
            y,
            width: Math.max(b.x + b.width, end.x + end.width) - x,
            height: Math.max(b.y + b.height, end.y + end.height) - y,
          },
          width,
          height,
        )
      })
      if (pin && burned.some((r) => pin.x >= r.x && pin.x <= r.x + r.w && pin.y >= r.y && pin.y <= r.y + r.h))
        throw new Error('The target is covered by a mask. Choose an uncovered target or omit it.')
      const frame = {
        title: name,
        note,
        pin,
        time: null,
        src: 'data:image/png;base64,' + flatten(png, burned, width, height).toString('base64'),
        marks: [],
        burned,
      }
      const size = Buffer.byteLength(JSON.stringify(frame)) + (frames.length ? 1 : 0)
      if (bytes + size > MAX_PROJECT)
        throw new Error('This project exceeds 128 MiB. Split it into shorter guides.')
      frames.push(frame)
      bytes += size
    } finally {
      busy = false
    }
  }

  function toBuffer() {
    if (busy) throw new Error('Wait for the current capture to finish.')
    if (!frames.length) throw new Error('Capture a step before saving the guide.')
    return Buffer.from(JSON.stringify({ format: 'framecrumb', version: 1, title, frames }))
  }

  async function save(path) {
    if (typeof path !== 'string' || !path.toLowerCase().endsWith('.crumb'))
      throw new TypeError('Choose a new .crumb file.')
    await writeFile(path, toBuffer(), { flag: 'wx', mode: 0o600 })
  }
  return { capture, toBuffer, save }
}
