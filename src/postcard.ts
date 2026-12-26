// Original procedural postcard for the built-in walkthrough. It needs no remote assets.
type Context = CanvasRenderingContext2D
type XY = [number, number]

function randomSequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}

export function path(ctx: Context, color: string, points: XY[]) {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

export function round(ctx: Context, color: string, x: number, y: number, w: number, h: number, r = 0) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

export function circle(ctx: Context, color: string, x: number, y: number, radius: number) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fill()
}

export function label(
  ctx: Context,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 500,
  align: CanvasTextAlign = 'left',
) {
  ctx.fillStyle = color
  ctx.font = `${weight} ${size}px Inter, Arial, sans-serif`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

export function drawPostcard(ctx: Context, dusk: boolean, stamp: boolean, lettering: boolean) {
  const random = randomSequence(7305)
  const red = dusk ? '#ffb78b' : '#f04a28'
  const snow = dusk ? '#f8dce0' : '#fff4d7'
  const sky = ctx.createLinearGradient(0, 0, 0, 398)
  sky.addColorStop(0, dusk ? '#54468c' : '#8dcdcf')
  sky.addColorStop(0.61, dusk ? '#ee8c8a' : '#f8d4a4')
  sky.addColorStop(1, dusk ? '#fcc596' : '#ffe7b3')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 880, 600)
  circle(ctx, red, 592, 167, 116)
  if (dusk) {
    for (let i = 0; i < 54; i++) circle(ctx, '#fff2e2c0', random() * 880, random() * 134, 0.7 + random())
  }
  for (const [x, y, w] of [
    [-30, 106, 232],
    [50, 123, 285],
    [677, 133, 216],
    [545, 178, 275],
    [155, 202, 193],
    [43, 245, 220],
    [630, 253, 327],
  ]) {
    for (let j = 0; j < 5; j++) {
      round(
        ctx,
        '#ffebccbf',
        x + random() * w * 0.43,
        y + random() * 14,
        w * (0.35 + random() * 0.6),
        1 + random() * 6,
        20,
      )
    }
  }
  const rock = dusk ? '#53456e' : '#245368'
  const rockFace = dusk ? '#846089' : '#427d8c'
  const mountain: XY[] = [
    [-56, 391],
    [94, 347],
    [218, 287],
    [275, 253],
    [330, 207],
    [365, 173],
    [391, 147],
    [412, 145],
    [422, 148],
    [453, 145],
    [491, 182],
    [541, 224],
    [628, 282],
    [770, 350],
    [939, 398],
  ]
  path(ctx, rock, mountain)
  path(ctx, rockFace, [
    [411, 149],
    [445, 151],
    [506, 204],
    [540, 225],
    [633, 283],
    [770, 350],
    [923, 389],
    [189, 370],
    [348, 310],
    [427, 210],
  ])
  for (let j = 0; j < 50; j++) {
    const fx = 365 + random() * 134
    const sign = fx < 417 ? -1 : 1
    const sy = 180 + random() * 48
    const ex = fx + sign * (27 + random() * 164)
    path(ctx, random() > 0.48 ? rock + '99' : snow + '38', [
      [fx, sy],
      [fx + random() * 12, sy - 8],
      [ex, 324 + random() * 26],
      [fx + sign * 23, sy + 45],
    ])
  }
  path(ctx, snow, [
    [275, 253],
    [330, 207],
    [365, 173],
    [391, 147],
    [412, 145],
    [422, 148],
    [453, 145],
    [491, 182],
    [541, 224],
    [584, 253],
    [512, 225],
    [482, 195],
    [495, 218],
    [456, 190],
    [458, 207],
    [429, 176],
    [411, 213],
    [402, 197],
    [381, 227],
    [365, 217],
    [329, 240],
    [348, 211],
  ])
  path(ctx, dusk ? '#cb9cb2' : '#92b9bb', [
    [417, 148],
    [392, 170],
    [389, 188],
    [377, 184],
    [353, 209],
    [392, 155],
  ])
  const haze = dusk ? '#b0748d' : '#719ca1'
  const navy = dusk ? '#222143' : '#103848'
  function ridge(heights: number[], color: string, bottom: number, jagged: number) {
    const points: XY[] = [[0, bottom]]
    for (let x = 0; x < 880; x += 2) {
      const s = (x / 880) * (heights.length - 1),
        k = Math.floor(s)
      const y = heights[k] + (heights[k + 1] - heights[k]) * (s - k)
      points.push([x, y - random() * jagged - 2 * Math.sin(x * 0.17)])
    }
    points.push([880, bottom])
    path(ctx, color, points)
  }
  ridge([302, 320, 336, 325, 350, 362, 335, 347, 312, 276], haze, 393, 11)
  ridge([272, 298, 336, 356, 375, 367, 342, 315, 326, 311], dusk ? '#684b78' : '#326676', 393, 7)
  ridge([314, 366, 350, 373, 385, 377, 379, 368, 340, 294], navy, 392, 13)
  const water = ctx.createLinearGradient(0, 383, 0, 600)
  water.addColorStop(0, dusk ? '#ffc499' : '#f4d5a5')
  water.addColorStop(0.35, dusk ? '#aa789e' : '#72abaf')
  water.addColorStop(1, dusk ? '#53446e' : '#256879')
  ctx.fillStyle = water
  ctx.fillRect(0, 383, 880, 217)
  for (let i = 0; i < 880; i++) {
    const y = 383 + random() * 217,
      x = random() * 880
    const lit = Math.abs(x - 594) < (y - 323) * random() * 0.67
    round(
      ctx,
      lit ? red + 'ba' : random() > 0.65 ? snow + '88' : navy + '42',
      x,
      y,
      3 + random() * 64,
      0.6 + random() * 2.2,
      3,
    )
  }
  for (const [x, y, r] of [
    [239, 98, 1],
    [267, 92, 0.71],
    [282, 110, 0.54],
    [208, 118, 0.67],
    [319, 78, 0.48],
  ]) {
    ctx.beginPath()
    ctx.moveTo(x - 14 * r, y - 5 * r)
    ctx.quadraticCurveTo(x - 5 * r, y - 6 * r, x, y)
    ctx.quadraticCurveTo(x + 5 * r, y - 8 * r, x + 14 * r, y - 8 * r)
    ctx.strokeStyle = navy
    ctx.lineWidth = 2.6 * r
    ctx.stroke()
  }
  // Sail and reflection.
  const bx = 520
  path(ctx, navy, [
    [bx - 38, 445],
    [bx + 31, 445],
    [bx + 20, 453],
    [bx - 22, 453],
  ])
  path(ctx, snow, [
    [bx - 2, 393],
    [bx - 25, 440],
    [bx, 440],
  ])
  path(ctx, '#f48253', [
    [bx + 4, 401],
    [bx + 19, 440],
    [bx + 4, 440],
  ])
  round(ctx, navy, bx, 391, 2, 55)
  round(ctx, navy + '88', bx - 18, 459, 40, 2)
  round(ctx, navy + '65', bx - 26, 467, 28, 2)
  const ink = dusk ? '#1d1939' : '#0b2a37'
  function tree(x: number, y: number, h: number) {
    round(ctx, ink, x - h * 0.018, y - h, h * 0.036, h)
    for (let j = 0; j < 9; j++) {
      const b = y - h + h * (j * 0.083)
      const w = h * (0.061 + j * 0.018)
      path(ctx, ink, [
        [x, b - 10],
        [x - w * 0.65, b + h * 0.139],
        [x - w, b + h * 0.19],
        [x - w * 0.24, b + h * 0.166],
        [x, b + h * 0.183],
        [x + w, b + h * 0.19],
        [x + w * 0.5, b + h * 0.095],
      ])
    }
  }
  path(ctx, ink, [
    [0, 396],
    [88, 412],
    [172, 451],
    [253, 503],
    [400, 555],
    [494, 576],
    [571, 594],
    [691, 570],
    [766, 526],
    [825, 492],
    [880, 467],
    [880, 600],
    [0, 600],
  ])
  for (let i = 0; i < 62; i++) {
    const x = random() * 350
    tree(x, 453 + x * 0.38, (1 - x / 360) * (42 + random() * 168))
  }
  for (let i = 0; i < 48; i++) {
    const x = random() * 200
    tree(880 - x, 487 + x * 0.49, (1 - x / 215) * (40 + random() * 165))
  }
  if (lettering) {
    ctx.save()
    ctx.translate(47, 54)
    ctx.scale(0.94, 1)
    ctx.fillStyle = ink
    ctx.textBaseline = 'top'
    ctx.textAlign = 'left'
    ctx.font = '900 64px "Arial Black",Arial,sans-serif'
    ctx.fillText('FUJI', 0, 0)
    ctx.font = 'bold 14px Arial,sans-serif'
    ctx.fillText('J A P A N     /     3 7 7 6  M', 3, 72)
    ctx.restore()
  }
  if (stamp) {
    ctx.save()
    ctx.translate(789, 76)
    ctx.rotate(0.16)
    ctx.strokeStyle = ink
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, 0, 46, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, 39, 0, Math.PI * 2)
    ctx.stroke()
    label(ctx, '☀', 0, -13, 22, ink, 700, 'center')
    label(ctx, 'POST', 0, 9, 17, ink, 850, 'center')
    label(ctx, '2026', 0, 23, 10, ink, 720, 'center')
    ctx.restore()
  }
  // Fine print grain, seeded for consistent captures.
  for (let i = 0; i < 42000; i++) {
    ctx.fillStyle = random() > 0.45 ? '#fff4dc2e' : '#1613211c'
    ctx.fillRect(random() * 880, random() * 600, 1 + random() * 0.8, 1 + random() * 0.5)
  }
}
