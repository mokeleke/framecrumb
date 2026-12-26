import { canvasOf } from './images'
import { bilingual, uid } from './model'
import { circle, drawPostcard, label, path, round } from './postcard'
import type { Guide, Locale, Step } from './types'

export const samplePins = [
  [1150, 302],
  [1318, 475],
  [1318, 562],
  [1260, 55],
] as const

/** Draw a self-contained example, including the UI being explained. */
export function sampleFrame(n: number): string {
  const ctx = canvasOf(1400, 828)
  const ink = '#22252c',
    muted = '#6f727c',
    line = '#e5e6e9'
  round(ctx, '#fff', 0, 0, 1400, 828)
  round(ctx, '#f0f1f4', 0, 106, 971, 722)
  round(ctx, line, 0, 105, 1400, 2)
  path(ctx, ink, [
    [43, 72],
    [61, 34],
    [78, 72],
  ])
  circle(ctx, '#f3663d', 84, 44, 9)
  label(ctx, 'Postcard', 109, 55, 34, ink, 760)
  label(ctx, '/   Fuji · Japan', 302, 56, 26, muted, 510)
  round(ctx, ink, 1162, 24, 199, 61, 15)
  label(ctx, 'Export', 1242, 55, 25, 'white', 600, 'center')
  ctx.beginPath()
  ctx.moveTo(1316, 43)
  ctx.lineTo(1316, 62)
  ctx.moveTo(1306, 54)
  ctx.lineTo(1316, 64)
  ctx.lineTo(1326, 54)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.stroke()
  ctx.save()
  ctx.shadowColor = '#0c14182b'
  ctx.shadowBlur = 31
  ctx.shadowOffsetY = 12
  round(ctx, 'white', 57, 168, 856, 594)
  ctx.restore()
  ctx.save()
  ctx.translate(75, 186)
  ctx.scale(820 / 880, 557 / 600)
  ctx.beginPath()
  ctx.rect(0, 0, 880, 600)
  ctx.clip()
  drawPostcard(ctx, n > 0, n > 1, n < 3)
  ctx.restore()
  label(ctx, 'Design', 1013, 172, 34, ink, 720)
  label(ctx, 'Color palette', 1013, 245, 24, muted, 530)
  const colors = [
    ['#ffdc9d', '#ef5136', '#124659'],
    ['#6b539f', '#ef8494', '#ffc097'],
    ['#bddbc9', '#6a9f82', '#295e53'],
    ['#efe7da', '#c8b7a0', '#574437'],
  ]
  for (const [i, [a, b, c]] of colors.entries()) {
    const x = 1054 + i * 96
    if (i === (n === 0 ? 0 : 1)) circle(ctx, ink, x, 310, 43)
    circle(ctx, 'white', x, 310, 39)
    ctx.save()
    ctx.beginPath()
    ctx.arc(x, 310, 33, 0, 2 * Math.PI)
    ctx.clip()
    round(ctx, a, x - 34, 276, 68, 68)
    path(ctx, b, [
      [x - 34, 321],
      [x + 34, 281],
      [x + 34, 351],
      [x - 34, 351],
    ])
    path(ctx, c, [
      [x - 34, 344],
      [x + 34, 306],
      [x + 34, 352],
      [x - 34, 352],
    ])
    ctx.restore()
  }
  label(ctx, n === 0 ? 'Morning' : 'Twilight', 1013, 386, 23, ink, 580)
  round(ctx, line, 1013, 425, 341, 2)
  const switches = [n > 1, n < 3]
  for (const [i, checked] of switches.entries()) {
    const y = 475 + 87 * i
    label(ctx, i === 0 ? 'Postmark' : 'Lettering', 1013, y, 26, ink, 520)
    round(ctx, checked ? '#247f64' : '#d4d7dc', 1285, y - 20, 69, 40, 28)
    circle(ctx, 'white', checked ? 1333 : 1306, y, 15)
  }
  round(ctx, line, 1013, 618, 341, 2)
  label(ctx, 'Paper size', 1013, 667, 24, muted, 530)
  round(ctx, line, 1013, 706, 341, 69, 13)
  round(ctx, 'white', 1015, 708, 337, 65, 11)
  label(ctx, '6 × 4 in', 1033, 740, 25, ink, 560)
  path(ctx, ink, [
    [1305, 734],
    [1325, 734],
    [1315, 745],
  ])
  return ctx.canvas.toDataURL('image/webp', 0.93)
}

const assets: string[] = []
export function exampleImage(index: number) {
  return (assets[index] ??= sampleFrame(index))
}
export function exampleCopy(locale: Locale) {
  const t = bilingual(locale)
  return {
    title: t('Design a travel postcard', '制作一张旅行明信片'),
    captions: [
      t('Choose the twilight palette', '选择暮色配色'),
      t('Turn on the postmark', '打开邮戳'),
      t('Hide the lettering', '隐藏文字'),
      t('Export your postcard', '导出明信片'),
    ],
    notes: [
      t('Select the second swatch under Color palette.', '在色板中选择第二个颜色。'),
      t('Use the Postmark switch to give your card a stamp.', '打开 Postmark 开关，给明信片加上邮戳。'),
      t('Switch off Lettering for a clean illustration.', '关闭 Lettering 开关，只保留插画。'),
      t('Choose Export to save a copy of the finished design.', '选择 Export，保存完成的设计。'),
    ],
  }
}

export function exampleGuide(locale: Locale): Guide {
  const copy = exampleCopy(locale)
  const steps: Step[] = copy.captions.map((title, i) => ({
    id: uid(),
    src: exampleImage(i),
    width: 1400,
    height: 828,
    time: null,
    marks: [],
    title,
    note: copy.notes[i],
    pin: { x: samplePins[i][0] / 1400, y: samplePins[i][1] / 828 },
  }))
  return { title: copy.title, steps }
}
