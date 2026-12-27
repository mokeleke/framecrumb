import { bilingual, cleanTitle, clamp } from '../model'
import { rasterSize } from '../raster'
import { focusWindows, windowInsets, MAX_DETAILS } from './focus'
import { htmlEscape as escape } from '../tour'
import { REPOSITORY, type Rect } from '../types'
import type { ReviewItem, ReviewReason, ReviewReport, ReviewShot } from './types'

// Everything except the optional repository link stays inside the file. A
// strict data URL and a raster signature check also reject mislabeled SVGs.
function embeddedImage({ src, width, height }: ReviewShot) {
  const prefix = /^data:(image\/(?:png|webp));base64,/.exec(src)
  const body = prefix && src.slice(prefix[0].length)
  if (
    body &&
    src.length <= 32 * 1024 * 1024 &&
    body.length % 4 === 0 &&
    /^[a-zA-Z0-9+/]+={0,2}$/.test(body)
  ) {
    const header = Uint8Array.from(atob(body.slice(0, 44)), (c) => c.charCodeAt(0))
    const info = rasterSize(header)
    if (
      info &&
      info.type === prefix[1] &&
      info.width === width &&
      info.height === height &&
      Math.max(width, height) <= 8192 &&
      width * height <= 16_000_000
    )
      return src
  }
  throw new Error('Expected an embedded PNG or WebP image.')
}

function count(n: number, min = 0) {
  if (!Number.isSafeInteger(n) || n < min) throw new Error('Invalid review dimensions or step count.')
  return n
}

function region({ x, y, w, h }: Rect) {
  if (![x, y, w, h].every(Number.isFinite)) return ''
  const left = clamp(x),
    top = clamp(y)
  const width = clamp(x + w) - left,
    height = clamp(y + h) - top
  if (width <= 0 || height <= 0) return ''
  const pct = (value: number) => Number((value * 100).toFixed(4)) + '%'
  return `<span class="region" aria-hidden="true" style="left:${pct(left)};top:${pct(top)};width:${pct(width)};height:${pct(height)}"></span>`
}

export function reviewDocument(report: ReviewReport): string {
  const { locale, items, documentChanged } = report
  const t = bilingual(locale)
  const title = escape(cleanTitle(report.title, locale))
  const heading = t('Guide review', '指南变更报告')
  const step = (n: number) => t(`Step ${n}`, `第 ${n} 步`)
  const reason: Record<ReviewReason, string> = {
    visual: t('Screenshot changed', '截图有变化'),
    size: t('Original image dimensions changed', '原图尺寸有变化'),
    instructions: t('Instructions changed', '步骤说明有变化'),
    annotations: t('Annotations changed', '标记或遮挡有变化'),
    bytes: t('File bytes differ. No clear visual change detected.', '文件字节不同，未检测到明显的画面变化。'),
    added: t('Step added', '新增步骤'),
    removed: t('Step removed', '已删除步骤'),
  }
  const before = count(report.beforeCount)
  const after = count(report.afterCount)
  const added = items.filter((item) => !item.before).length
  const removed = items.filter((item) => !item.after).length
  const changed = items.length - added - removed
  const unchanged = count(report.unchangedCount)
  const total = (n: number) => t(`${n} ${n === 1 ? 'step' : 'steps'}`, `${n} 步`)
  const summary = [
    [changed, t('Changed', '修改')],
    [added, t('Added', '新增')],
    [removed, t('Removed', '删除')],
    [unchanged, t('Unchanged', '未变')],
  ]
    .map(([n, label]) => `<div><dt>${label}</dt><dd>${n}</dd></div>`)
    .join('')

  function figure(shot: ReviewShot, side: 'before' | 'after', name: string, boxes = '') {
    const { width, height } = shot
    const index = step(count(shot.index, 1))
    const label = side === 'before' ? t('Before', '更新前') : t('After', '更新后')
    const aspect = count(width, 1) / count(height, 1)
    return `<figure class="${side}">
      <figcaption><b>${label}</b><span>${index}</span><small>${t('Preview', '预览图')} ${width} × ${height}</small></figcaption>
      <div class="mat"><div class="screen" style="--ratio:${aspect}"><div class="crop">
        <img width="${width}" height="${height}" alt="${label} · ${index} · ${name}" src="${embeddedImage(shot)}">${boxes}
      </div></div></div>
    </figure>`
  }

  const jumps: string[] = []
  function entry(item: ReviewItem, i: number) {
    const { before, after, reasons, regions, masked } = item
    const active = after ?? before
    if (!active) throw new Error('A review step needs at least one screenshot.')
    const n = count(active.index, 1)
    const name = escape(item.title.trim() || step(n))
    const id = `change-${i + 1}`
    const state = !before ? 'added' : !after ? 'removed' : 'changed'
    const sign = !before ? '+' : !after ? '−' : ''
    const description = reasons
      .map((key) => {
        if (!Object.hasOwn(reason, key)) throw new Error('Invalid review reason.')
        return `<span>${reason[key]}</span>`
      })
      .join('')
    const badge = sign + String(n).padStart(2, '0')
    const detail = name === step(n) ? name : step(n) + ' · ' + name
    const jumpLabel = `${badge} · ${detail}${state === 'changed' ? '' : ' · ' + reason[state]}`
    jumps.push(
      `<a class="${state}" href="#${id}" aria-label="${jumpLabel}" title="${jumpLabel}">${badge}</a>`,
    )
    const outlines = before && after ? regions.map(region).filter(Boolean) : []
    const boxes = outlines.join('')
    const windows = boxes ? focusWindows(regions) : []
    const insets = windows.length
      ? ' style="' + windows.map((box, n) => '--window-' + n + ':' + windowInsets(box)).join(';') + '"'
      : ''
    const focus = windows.length
      ? `<div class="focus" role="radiogroup" aria-label="${t('Compare both screenshots', '两侧截图的查看范围')} · ${detail}">
          <label><input type="radio" name="focus-${i}" aria-controls="shots-${i}" checked><span>${t('Full view', '全图')}</span></label>
          ${windows
            .map((box, n) => {
              const detail =
                windows.length === 1
                  ? t('Zoom to changes', '放大变化')
                  : t('Detail ' + (n + 1), '局部 ' + (n + 1))
              return `<label><input type="radio" name="focus-${i}" aria-controls="shots-${i}" class="view-${n}"><span>${detail} <small>${Number((1 / box.w).toFixed(1))}×</small></span></label>`
            })
            .join('')}
        </div>`
      : ''
    // After a layout shift the outlines themselves can obscure the controls.
    // Keep them one click away without covering a busy comparison by default.
    const showOutlines = outlines.length <= 8
    const toggle = boxes
      ? `<input id="show-${i}" type="checkbox"${showOutlines ? ' checked' : ''} aria-controls="shots-${i}">
      <label for="show-${i}">${t('Highlight changes', '高亮变化区域')}</label>`
      : ''
    const warning = masked
      ? `<p class="caution"><strong>${t('Check redactions', '复核遮挡')}</strong>
      ${t('Private details may have moved. Check each image before sharing.', '敏感信息的位置可能已改变，分享前请逐张检查。')}</p>`
      : ''
    return `<article class="${state}" id="${id}" tabindex="-1" aria-labelledby="name-${i}">
      <header>${name === step(n) ? '' : `<div class="num">${step(n)}</div>`}<h2 id="name-${i}">${name}</h2>
        <p class="reasons">${description}</p></header>
      ${toggle}${focus}
      <div id="shots-${i}" class="pair${before && after ? '' : ' single'}"${insets}>
        ${before ? figure(before, 'before', name) : ''}
        ${after ? figure(after, 'after', name, boxes) : ''}
      </div>
      ${warning}
    </article>`
  }

  const entries = items.map(entry).join('')
  const jump = t('Jump to step', '跳转至步骤')
  const links = `<div class="links">${jumps.join('')}</div>`
  const nav =
    jumps.length > 8
      ? `<details><summary>${jump} (${jumps.length})</summary>${links}</details>`
      : `<span>${jump}</span>${links}`
  const note = t('Check the guide title or Markdown for edits.', '请检查指南标题或 Markdown 正文的改动。')
  const notice =
    documentChanged && items.length
      ? `<p class="notice"><strong>${t('Document changed', '文档有变化')}</strong> ${note}</p>`
      : ''
  const exclusions = report.extraFiles
    ? `<p class="notice">${t(`Extra numbered images excluded: ${count(report.extraFiles)}. Review the assets folder separately.`, `另有 ${count(report.extraFiles)} 张未使用的编号图片未参与对比，请单独检查配图目录。`)}</p>`
    : ''
  const coverage = report.sharedMasks
    ? `<p class="notice">${t('Step counts differ. All mask positions cover every screen and steps are paired by position.', '两版步数不同。已按序对比，并将所有遮挡位置应用于每张截图。')}</p>`
    : ''
  const empty = documentChanged
    ? `<h2>${t('Only the document changed', '仅文档有变化')}</h2><p>${note}</p>`
    : `<h2>${t('No changes detected', '未检测到变化')}</h2><p>${t('The comparison found no changes to the steps or document.', '本次对照未发现步骤或文档变化。')}</p>`
  const credit = report.credit
    ? `<a href="${REPOSITORY}" target="_blank" rel="noreferrer">Framecrumb ↗</a>`
    : ''
  const top = t('Back to overview', '返回概览')

  return `<!doctype html>
<html lang="${locale === 'zh' ? 'zh-CN' : 'en'}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${heading}</title>
<style>${style}</style>
</head>
<body>
<header id="overview" tabindex="-1">
  <div class="intro"><span class="eyebrow">${heading}</span><span class="count">${t(`${total(before)} before → ${total(after)} after`, `更新前 ${total(before)} → 更新后 ${total(after)}`)}</span></div>
  <h1>${title}</h1><dl>${summary}</dl>${notice}${exclusions}${coverage}
  ${items.length ? `<nav aria-label="${jump}">${nav}</nav>` : ''}
</header>
<main>${entries || `<section class="empty">${empty}</section>`}</main>
<footer>${items.length ? `<a href="#overview">↑ ${top}</a>` : ''}${credit}</footer>
</body></html>`
}

// The checkbox and its sibling are native controls even inside a no-script
// preview. The percentage overlays share the rendered image's own bounds.
const style = `
*{box-sizing:border-box}
html{background:#f8f8f5;color:#1c1e21;font:15px/1.5 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;--muted:#5b616a;--line:#ddded9;--accent:#b43319;--orange:#f34d2f;--mono:ui-monospace,Consolas,"Liberation Mono",monospace}
body{width:min(1240px,92%);margin:0 auto;padding:clamp(20px,3vw,42px) 0;overflow-wrap:anywhere}
h1,h2,p,figure,dl,dd{margin:0}
h1,h2{line-height:1.2;letter-spacing:-.035em;text-wrap:pretty}
h1{font-size:clamp(28px,3.5vw,44px);margin:13px 0 21px}
h2{font-size:clamp(19px,1.9vw,25px)}
:lang(zh) h1,:lang(zh) h2{letter-spacing:0}
a{color:inherit;text-underline-offset:4px}
a:hover,summary:hover,label:hover{color:var(--accent)}
:focus-visible{outline:3px solid #1767b6;outline-offset:4px}
#overview:focus,article:focus{outline:none}
.intro,.eyebrow,nav,.links,figcaption,footer{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.intro,footer{justify-content:space-between;color:var(--muted);font-size:13px}
.eyebrow,.num{color:var(--accent);font:700 12px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.09em}
.eyebrow:before{content:"";width:11px;height:15px;border:2px solid var(--orange);border-radius:3px;box-shadow:4px 3px 0 -1px #f8f8f5,5px 4px 0 var(--orange);margin:0 5px 3px 0}
.count,dd,figcaption{font-variant-numeric:tabular-nums}
dl{display:grid;grid-template-columns:repeat(4,1fr);padding:17px 0;border-block:1px solid var(--line)}
dl div{display:flex;align-items:center;gap:12px;padding:0 clamp(18px,3vw,44px);border-left:1px solid var(--line)}
dl div:first-child{padding-left:0;border-left:0}
dt{color:var(--muted);font-weight:500;font-size:14px}
dd{order:-1;font-size:27px;font-weight:690;line-height:1.2;letter-spacing:-.04em}
dl div:first-child dd{color:var(--accent)}
nav{margin-top:17px;font-size:13px;font-weight:600;color:#4b5158;gap:12px}
.links{gap:6px}
.links a{display:grid;place-items:center;min-width:37px;min-height:32px;padding:0 8px;font:600 13px var(--mono);border-radius:7px;background:#fff;text-decoration:none;border:1px solid var(--line)}
.links a:hover{background:#fff0e9;border-color:#f6a18e}
.added{--accent:#11664e}
.removed{--accent:#a62b47}
.links .added,.links .removed{color:var(--accent)}
summary,label,input{cursor:pointer}
summary{padding:6px 0}
main{margin-top:22px}
article,.empty{padding:clamp(17px,2vw,27px);border:1px solid var(--line);border-radius:15px;background:white;box-shadow:0 3px 10px #1c201a05;margin-bottom:20px;scroll-margin-top:15px}
article{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center}
article:target{outline:2px solid var(--orange);outline-offset:2px}
article header{min-width:0;padding-right:12px}
.num{margin-bottom:4px}
.reasons,.notice,.caution,.empty p{color:var(--muted);font-size:14px;margin-top:7px}
.reasons{display:flex;flex-wrap:wrap;gap:5px 18px}
.reasons span{position:relative}
.reasons span:not(:last-child):after{content:"·";position:absolute;right:-11px}
input{width:18px;height:18px;margin:0;accent-color:#ce3e23}
label{font-weight:600;font-size:14px;padding:10px 0 10px 8px}
input[type=checkbox]:not(:checked)~.pair .region{display:none}
.focus{display:none}
@supports selector(:has(*)){
  @media screen{
    .focus{display:flex;flex-wrap:wrap;gap:5px;grid-column:1/-1;margin-top:16px}
    .focus label{position:relative;padding:0;font-size:13px}
    .focus span{display:flex;align-items:center;gap:6px;justify-content:center;border:1px solid var(--line);border-radius:7px;min-height:36px;padding:6px 12px}
    .focus small{font:600 12px var(--mono);font-variant-numeric:tabular-nums}
    .focus input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0}
    .focus input:checked+span{color:white;background:#252a2d;border-color:#252a2d}
    .focus input:focus-visible+span{outline:3px solid #1767b6;outline-offset:2px}
    .focus label:hover span{border-color:currentColor}
    .focus+.pair{margin-top:13px}
    ${Array.from({ length: MAX_DETAILS }, (_, i) => `.focus:has(.view-${i}:checked)~.pair{--inset:var(--window-${i})}`).join('\n')}
  }
}
@media (forced-colors:active){.focus input:checked+span{outline:2px solid Highlight;text-decoration:underline}}
.pair{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(14px,1.6vw,22px);margin-top:20px}
.single{grid-template-columns:minmax(0,820px);justify-content:center}
figure{display:flex;flex-direction:column;min-width:0}
figcaption{gap:8px;color:var(--muted);font-size:13px;margin-bottom:8px}
figcaption b{color:#272b31;font-size:14px}
.after figcaption b{color:var(--accent)}
figcaption small{margin-left:auto;font:12px var(--mono)}
.mat{flex:1;display:grid;place-items:center;padding:8px;background:#f1f2ef;border:1px solid #e3e5e0;border-radius:11px}
.screen{position:relative;overflow:hidden;aspect-ratio:var(--ratio);width:min(100%,calc(var(--ratio) * max(360px,66vh)));box-shadow:0 0 0 1px #1c1e2112}
.crop{position:absolute;inset:var(--inset,0)}
img{display:block;width:100%;height:100%}
.region{position:absolute;pointer-events:none;border-radius:3px;outline:2px solid #ea3c19;outline-offset:-2px;box-shadow:0 0 0 1px #fffc,inset 0 0 0 3px #fffa;background:#ff622318}
.notice{margin-top:14px}
.caution{grid-column:1/-1;margin-top:16px}
.notice strong,.caution strong{color:var(--accent);margin-right:5px}
.empty{padding-block:36px;text-align:center}
footer a:last-child:not([href^="#"]){margin-left:auto}
@media screen and (max-width:820px){
  dl div{padding-inline:14px;gap:7px}
  dd{font-size:23px}
  dt{font-size:13px}
}
@media screen and (max-width:700px){
  body{width:94%}
  dl{padding:14px 0}
  dl div{padding:0 3px;border:0;align-items:flex-start;flex-direction:column;gap:3px}
  dt{font-size:clamp(11px,3vw,13px)}
  .intro{font-size:12px;gap:8px}
  article{grid-template-columns:auto minmax(0,1fr);margin-bottom:12px;padding:15px}
  article header{grid-column:1/-1;padding:0}
  .pair{grid-template-columns:minmax(0,1fr);margin-top:10px}
  input{margin-top:5px}
  label{padding:12px 0 7px 8px}
  .mat{padding:5px}
  figcaption{gap:6px;margin-bottom:5px}
  figcaption small{font-size:11px}
  .links a{min-height:36px}
  main{margin-top:16px}
}
@media (forced-colors:active){.region{outline:3px solid Highlight;background:transparent}}
@page{margin:13mm}
@media print{
  html{background:white;print-color-adjust:exact}
  body{width:100%;padding:0}
  nav,input,label,footer a[href^="#"]{display:none}
  h1{font-size:22pt;margin:9px 0}
  h2{font-size:14pt}
  dl{padding:9px 0}
  dl div{padding:0 10px;gap:6px}
  dt,.reasons,.caution,.notice{font-size:10pt}
  dd{font-size:15pt}
  article,article:target{display:block;break-inside:avoid;outline:none;padding:12px;box-shadow:none;border-radius:8px;margin-bottom:14px}
  .pair{margin-top:12px;gap:10px}
  .screen{width:min(100%,calc(var(--ratio) * 116mm))}
  .single .screen{width:min(100%,calc(var(--ratio) * 84mm))}
  .single{grid-template-columns:minmax(0,145mm)}
  footer{break-before:avoid}
  .mat{padding:4px}
  .caution{margin-top:10px}
}
`
