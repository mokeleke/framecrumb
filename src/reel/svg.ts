import type { Point, Rect } from '../types.ts'
import type { Box, gifLayout, ReelOptions } from './layout.ts'
import { camera } from './zoom.ts'

type Shot = { amount?: number; crop?: Rect; ms: number }
type Layout = ReturnType<typeof gifLayout>

// Embed one freshly painted slide per step. Only the screenshot rectangle
// moves. The original image, its metadata and any covered pixels stay out.
function n(value: number) {
  if (!Number.isFinite(value)) throw new RangeError('Invalid animation geometry.')
  return String(+value.toFixed(7))
}

function position(box: Box, pin: Point | undefined, { amount, crop }: Shot) {
  if (crop) {
    const k = 1 / crop.w
    return {
      k,
      x: box.x * (1 - k) - crop.x * box.w * k,
      y: box.y * (1 - k) - crop.y * box.h * k,
    }
  }
  if (pin && amount !== undefined) {
    const view = camera(box, pin, amount)
    const k = view.w / box.w
    return { k, x: view.x - box.x * k, y: view.y - box.y * k }
  }
  return { k: 1, x: 0, y: 0 }
}

// Interpolate between the GIF camera samples. Reserve the rest of each
// long exposure for reading the label at the wide or close-up endpoint.
function motion(id: number, box: Box, pin: Point | undefined, shots: Shot[], count: number, timing: string) {
  const duration = shots.reduce((total, s) => total + s.ms, 0)
  const beat = Math.min(...shots.map((s) => s.ms))
  const times: string[] = [],
    shifts: string[] = [],
    scales: string[] = []
  const add = (at: number, view: Shot) => {
    const { k, x, y } = position(box, pin, view)
    times.push(n(at))
    shifts.push(n(x) + ' ' + n(y))
    scales.push(n(k))
  }
  if (id) add(0, shots[0])
  let elapsed = 0
  for (const [j, view] of shots.entries()) {
    add((id + elapsed / duration) / count, view)
    elapsed += view.ms
    if (j < shots.length - 1 && view.ms > beat) add((id + (elapsed - beat) / duration) / count, view)
  }
  add(1, shots[shots.length - 1])
  const transform = (type: string, values: string[]) =>
    `<animateTransform attributeName="transform" type="${type}" values="${values.join(';')}" keyTimes="${times.join(';')}" ${timing}/>`
  return `<g clip-path="url(#clip${id})"><g>${transform('translate', shifts)}<g>${transform('scale', scales)}<use href="#slide${id}"/></g></g></g>`
}

function visible(i: number, count: number, timing: string) {
  if (count === 1) return ''
  const times = ['0'],
    values = [i ? '0' : '1']
  if (i) {
    times.push(n(i / count))
    values.push('1')
  }
  if (i + 1 < count) {
    times.push(n((i + 1) / count))
    values.push('0')
  }
  times.push('1')
  values.push(values[0])
  return `<animate attributeName="opacity" values="${values.join(';')}" keyTimes="${times.join(';')}" calcMode="discrete" ${timing}/>`
}

export function svgEncoder(layout: Layout, count: number, opt: ReelOptions) {
  const { w, h, width, height } = layout
  const delay = opt.delayMs ?? 2200
  if (!Number.isFinite(delay) || delay < 100 || delay > 60000)
    throw new RangeError('Invalid SVG step duration.')
  const timing = `dur="${Math.round(delay / 10) * 10 * count}ms" repeatCount="indefinite"`
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">`
  const defs: Blob[] = []
  const layers: string[] = []
  return {
    add(canvas: HTMLCanvasElement, box: Box, pin?: Point, shots?: Shot[]) {
      const i = layers.length
      // Browsers without a WebP encoder return PNG. No imported URL or
      // caller-supplied text is ever interpolated into the SVG.
      const src = canvas.toDataURL('image/webp', 0.96)
      if (!/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*$/.test(src))
        throw new Error(opt.locale === 'zh' ? '无法导出动图，请降低宽度。' : 'Try a smaller SVG width.')
      const move = shots && (shots.length > 1 || shots[0]?.crop)
      const clip = move
        ? `<clipPath id="clip${i}"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}"/></clipPath>`
        : ''
      defs.push(
        new Blob([
          `<image id="slide${i}" width="${w}" height="${h}" preserveAspectRatio="none" href="`,
          src,
          `"/>${clip}\n`,
        ]),
      )
      const moving = move ? motion(i, box, pin, shots!, count, timing) : ''
      layers.push(
        `<g opacity="${i ? 0 : 1}">${visible(i, count, timing)}<use href="#slide${i}"/>${moving}</g>`,
      )
    },
    finish() {
      // An <img> may not propagate reduced-motion preferences. A parent
      // <picture> can explicitly select the same file's #still fragment.
      const css =
        '<style>.frame{display:none}.frame:target{display:inline}.frame:target~#play,.frame:target~#still{display:none}@media(prefers-reduced-motion:reduce){#still{display:inline}#play{display:none}}</style>'
      const frames = layers.map((_, i) => `<use id="step-${i + 1}" class="frame" href="#slide${i}"/>`)
      return new Blob(
        [
          head,
          css,
          '<defs>\n',
          ...defs,
          '</defs>',
          ...frames,
          '<use id="still" class="frame" href="#slide0"/><g id="play">',
          layers.join('\n'),
          '</g></svg>\n',
        ],
        { type: 'image/svg+xml' },
      )
    },
  }
}
