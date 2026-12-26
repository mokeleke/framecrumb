import type { Locale, Point } from './types'
import type { pinLayout } from './pin'
import { REPOSITORY } from './types'
import { bilingual, clock } from './model'

export interface TourStep {
  src: string
  title: string
  note: string
  time: number | null
  width: number
  height: number
  pin?: Point
  layout?: ReturnType<typeof pinLayout>
}

export const htmlEscape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

function safeImage(url: string) {
  if (!/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(url))
    throw new Error('Expected an embedded image.')
  return url
}

const tourCSS = `
*{box-sizing:border-box}html{background:#f5f5f3;color:#191c20;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}body{margin:0}button,a{font:inherit;color:inherit}button{cursor:pointer;display:inline-flex;gap:9px;align-items:center;justify-content:center;border:1px solid #dbddd9;border-radius:10px;background:white;padding:11px 17px;font-size:14px;font-weight:600}button:focus-visible,a:focus-visible{outline:3px solid #fb652c;outline-offset:3px}button:hover{background:#edeeeb}button:disabled{opacity:.36;cursor:default}svg{display:block;width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}a{text-underline-offset:3px}body>header,main,footer{margin:auto;width:min(1140px,94%)}body>header{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:20px 0 16px}body>header span{display:flex;gap:6px;flex-shrink:0}h1,h2,p{overflow-wrap:anywhere}h1{font-size:clamp(16px,2vw,23px);letter-spacing:-.04em;margin:0;font-weight:670}h2{margin:0;font-size:clamp(18px,2.3vw,27px);line-height:1.25;letter-spacing:-.03em}section{background:#fff;box-shadow:0 6px 20px #24262408,0 1px 1px #2426240a;border:1px solid #dededb;border-radius:18px;overflow:hidden;margin-bottom:16px}figure{margin:0;position:relative;background:#edeeeb;display:grid;justify-items:center;align-items:center;padding:14px}figure>div{position:relative;min-width:0;max-width:100%}img{display:block;border-radius:7px;max-width:100%;width:100%;height:auto;max-height:none;box-shadow:0 1px 2px #0001}figcaption{display:none}.pin{background:#ee4829;color:white;border-radius:50%;width:clamp(26px,4vw,43px);aspect-ratio:1;transform:translate(-50%,-50%);border:2px solid white;position:absolute;font-size:clamp(12px,2vw,18px);padding:0;line-height:1;box-shadow:0 2px 9px #4e140d38,0 0 0 8px #fe4c2c3b;animation:pulse 2.2s infinite}.pin:hover{background:#ca3012}.pin:focus-visible{outline-color:#000}
@keyframes pulse{0%,100%{box-shadow:0 0 0 6px #fe4c2c40}50%{box-shadow:0 0 0 13px #fe4c2c1c}}
article{display:flex;align-items:flex-start;justify-content:space-between;padding:22px 26px 26px;gap:20px;min-height:108px}article>div{min-width:0}small{font-variant-numeric:tabular-nums;color:#a43b26;font-size:12px;letter-spacing:.06em;font-weight:680;display:flex;align-items:center;gap:8px;margin-bottom:7px}time{color:#686c74;letter-spacing:.01em;font-weight:500}p{white-space:pre-wrap;margin:8px 0 0;color:#51575f;line-height:1.55;font-size:15px}nav{display:flex;align-items:center;gap:8px;flex-shrink:0;margin-top:5px}.next{background:#1a1c20;color:white;border-color:#1a1c20}.next:hover{background:#393c3f}#bar{display:flex;gap:5px;margin-bottom:13px}#bar button{height:13px;border:0;padding:0;flex:1;position:relative;background:none;border-radius:3px}#bar button:after{content:"";width:100%;display:block;height:4px;background:#dbdcd7;border-radius:3px}#bar button:hover:after{background:#adb0ab}#bar .done:after{background:#f49e8e}#bar .here:after{background:#ef4c2d}#list{background:white;border:1px solid #dbddd9;border-radius:13px;box-shadow:0 8px 24px #0001;padding:8px;margin-bottom:14px;max-height:40vh;overflow:auto}#list button{border:0;width:100%;justify-content:flex-start;text-align:left;white-space:normal;overflow-wrap:anywhere}#list [aria-current]{background:#ffece6;color:#a83a20}footer{display:flex;justify-content:space-between;gap:12px;color:#636669;font-size:12px;padding-bottom:20px}footer a{text-decoration:none}footer a:hover{text-decoration:underline}#actions button{font-size:13px;padding:9px 13px}
@media(max-width:660px){body>header,main,footer{width:94%}body>header{padding:14px 0 10px;gap:10px}#actions button{padding:8px}#actions b,.wide{display:none}figure{padding:6px}section{border-radius:13px}article{flex-direction:column;padding:16px;gap:12px}nav{width:100%;justify-content:space-between}nav button{flex:1}footer{font-size:11px}p{font-size:14px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
@media screen {
  #bar{gap:clamp(1px,.42vw,5px)}
  #bar.dense{gap:1px;pointer-events:none}
  #bar.dense button:after{border-radius:1px}
  body>header h1{min-width:0}
  article small{flex-wrap:wrap;letter-spacing:.04em}
  nav button{white-space:nowrap}
  figure>div{container-type:inline-size;width:min(100%,calc(max(124px,100svh - 296px)*var(--ratio)))}
  .pin{width:clamp(23px,4.9cqw,42px);font-size:clamp(12px,2.35cqw,17px)}
  figure img{cursor:zoom-in}
  figure{overflow:hidden}
  figure:focus-within{overflow:visible}
  h2:focus{outline:0}
  #full{border:0;background:#181b20;color:white;max-width:none;max-height:none;width:100vw;height:100dvh;margin:0;padding:0}
  #full[open]{display:grid;grid-template-rows:auto 1fr}
  #full button{margin:8px 12px 8px auto;color:#fff;background:#272b31;border:1px solid #50535a;padding:8px 13px}
  #full div{overflow:auto;text-align:center}
  #full div:focus-visible{outline:2px solid #ff896f;outline-offset:-3px}
  #full img{height:auto;width:auto;max-width:none;max-height:none;margin:auto;border-radius:0;box-shadow:none;cursor:zoom-out}
  body:has(#full[open]){overflow:hidden}
}
@media screen and (min-width:735px) and (min-aspect-ratio:4/3){
  body>header,main,footer{width:min(1460px,95%)}
  section:not([hidden]){display:grid;grid-template-columns:minmax(0,1fr) clamp(250px,25vw,345px);align-items:stretch}
  section figure{padding:18px;min-height:min(53vh,380px)}
  section figure>div{width:min(100%,calc(max(145px,100svh - 214px)*var(--ratio)))}
  section article{flex-direction:column;align-items:stretch;padding:clamp(16px,2vw,30px);gap:20px}
  section article>div{overflow:auto;max-height:max(120px,calc(100svh - 286px));padding-right:5px}
  section article>div:focus-visible{outline:2px solid #266fc1;outline-offset:3px}
  article small{margin-bottom:12px}
  article h2{font-size:clamp(20px,2.1vw,30px)}
  article p{line-height:1.65}
  nav{justify-content:space-between;flex-wrap:wrap;gap:8px}
  nav button{padding:11px 10px;flex:1}
}
@media screen and (min-width:661px) and (max-height:599px){
  body>header{padding:10px 0}
  #bar{margin-bottom:9px}
  section{margin-bottom:10px}
  section figure>div{width:min(100%,calc(max(122px,100svh - 172px)*var(--ratio)))}
}
@media screen and (min-width:661px) and (max-width:734px) and (max-height:599px),
       screen and (min-width:735px) and (max-aspect-ratio:4/3) and (max-height:599px){
  section figure>div{width:min(100%,calc(max(100px,100svh - 270px)*var(--ratio)))}
  article{padding:12px 16px}
}
@media screen and (max-width:660px){
  body>header:has(h1.long){flex-direction:column;align-items:flex-start}
  body>header h1.long{max-height:21vh;overflow:auto}
  .pin{width:24px}
  figure>div{width:min(100%,calc(max(120px,100svh - 306px)*var(--ratio)))}
}
@media screen and (max-width:660px) and (max-height:530px){
  body>header{padding:7px 0;gap:6px}
  body>header h1{font-size:14px}
  #bar{margin-bottom:6px}
  figure>div{width:min(100%,calc(max(82px,100svh - 262px)*var(--ratio)))}
  article{padding:10px 12px;gap:8px}
  article>div{max-height:max(75px,calc(100svh - 295px));overflow:auto;width:100%}
  article h2{font-size:16px}
  article small{font-size:10px;margin-bottom:3px}
  article nav{margin-top:0}
  nav button{font-size:13px;padding:7px 10px}
  section{margin-bottom:8px}
}
@media print {#full{display:none!important}}
@page{margin:14mm}
@media print{html{background:white;print-color-adjust:exact}#bar,#list,#actions,nav,.wide{display:none!important}body>header,main,footer{width:100%}h1{font-size:21px}section,section[hidden]{display:block!important;break-inside:avoid;box-shadow:none;border:0;border-radius:0;overflow:visible;margin-bottom:24px}figure{display:flex;justify-content:center;padding:0;background:none}figure>div{max-width:100%;width:auto!important}img{width:auto;height:auto;max-width:100%;max-height:64vh}article{padding:12px 0;min-height:0}h2{font-size:17px}p{font-size:13px}.pin{animation:none;box-shadow:none;color:white;background:#c30}body>header{padding:0 0 16px}footer a{color:#666}}
`

const markerCSS = `
.target-line{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.target-line path{fill:none;stroke-linecap:round}
.target-line path:first-child{stroke:white;stroke-width:var(--border)}
.target-line path:last-child{stroke:#d63b20;stroke-width:var(--ink)}
figure .pin[data-callout]{background:transparent;animation:none;box-shadow:none;border:0;overflow:visible;min-width:28px;min-height:28px}
.pin[data-callout] b{background:#de3d20;color:#fff;display:grid;place-items:center;position:absolute;
  top:calc(50% + var(--dy));left:calc(50% + var(--dx));transform:translate(-50%,-50%);width:clamp(18px,var(--badge),42px);aspect-ratio:1;
  border-radius:50%;border:clamp(1px,.23cqw,2px) solid #fff;font-size:clamp(11px,calc(var(--badge) * .53),19px);line-height:1;
  font-weight:700;box-shadow:0 1px 4px #4e140d38,0 0 0 4px #fe4c2c32}
.pin[data-callout]:is(:hover,:focus-visible) b{background:#ad2c15;box-shadow:0 0 0 5px #fe4c2c45}
@media screen and (prefers-reduced-motion:no-preference){.pin[data-callout] b{animation:beacon 2.2s infinite}}
@keyframes beacon{0%,100%{box-shadow:0 0 0 3px #fe4c2c45}50%{box-shadow:0 0 0 7px #fe4c2c22}}
@media print{
  /* Inline-size containment needs an explicit print width, including in a flex figure. */
  figure>div{container-type:inline-size;width:min(100%,calc(64vh * var(--ratio)))!important}
  figure>div>img{width:100%;height:auto}
  .pin[data-callout] b{box-shadow:none}
}
`

// Leave the control itself legible. Both the original click area and
// its numbered badge activate the same real, keyboard-accessible button.
function marker(f: TourStep, order: number, label: string) {
  if (!f.pin || ![f.pin.x, f.pin.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return ''
  const pos = `left:${100 * f.pin.x}%;top:${100 * f.pin.y}%`
  const simple = `<button class="pin" aria-label="${label}" style="${pos}">${order}</button>`
  if (!f.layout) return simple
  const { x, y, ring, radius, gap, badge } = f.layout
  if (![x, y, ring, radius, gap, badge.x, badge.y, f.width, f.height].every(Number.isFinite)) return simple
  const num = (n: number) => Number(n.toFixed(4))
  const point = (angle: number) => num(x + Math.cos(angle) * ring) + ' ' + num(y + Math.sin(angle) * ring)
  const a = Math.atan2(badge.y - y, badge.x - x)
  const arc = (start: number) =>
    `M${point(start + gap)} A${num(ring)} ${num(ring)} 0 0 1 ${point(start + Math.PI - gap)}`
  const line = `M${point(a)} L${num(badge.x)} ${num(badge.y)} ${arc(0)} ${arc(Math.PI)}`
  const cq = (v: number) => num((v / f.width) * 100) + 'cqw'
  const offset = `--dx:${cq(badge.x - x)};--dy:${cq(badge.y - y)};--badge:${cq(2 * radius)}`
  return `<svg aria-hidden="true" class="target-line" viewBox="0 0 ${f.width} ${f.height}" style="--border:${num(radius * 0.31)};--ink:${num(radius * 0.155)}"><path d="${line}"/><path d="${line}"/></svg><button class="pin" data-callout aria-label="${label}" style="${pos};${offset}"><b>${order}</b></button>`
}

const tourJS = `
(() => {
  const steps = [...document.querySelectorAll('main section')], list = document.querySelector('#list'), bar = document.querySelector('#bar'), menu = document.querySelector('#menu')
  let current = 0
  const rootDocument=window.self===window.top
  function linkedStep(){
    const match=/^#step-([1-9][0-9]?)$/.exec(location.hash)
    return match&&Number(match[1])<=steps.length?Number(match[1])-1:0
  }
  const heading=document.querySelector('h1')
  heading.classList.toggle('long',heading.textContent.length>38)
  function fit(){
    bar.classList.toggle('dense',bar.clientWidth/steps.length<22)
    const copy=steps[current].querySelector('article>div')
    if(copy.scrollHeight>copy.clientHeight+1)copy.tabIndex=0
    else copy.removeAttribute('tabindex')
  }
  window.addEventListener('resize',fit)
  const full = document.querySelector('#full')
  const zoom = full.querySelector('img')
  full.onclick = () => full.close()
  full.onclose = () => zoom.removeAttribute('src')
  document.querySelector('#expand').onclick = () => {
    const source=steps[current].querySelector('img')
    zoom.src = source.src
    zoom.alt = source.alt
    full.showModal()
    full.querySelector('div').scrollTo(0,0)
  }
  function close() {list.hidden=true;menu.setAttribute('aria-expanded','false')}
  function show(i, focus=false) {
    current = Math.min(Math.max(i,0),steps.length-1)
    steps.forEach((s,n) => {
      s.hidden=n!==current
      bar.children[n].className=n<current?'done':n===current?'here':''
      for (const b of [list.children[n],bar.children[n]]) {
        if (n===current) b.setAttribute('aria-current','step')
        else b.removeAttribute('aria-current')
      }
    })
    close()
    const copy=steps[current].querySelector('article>div')
    copy.scrollTop=0
    fit()
    if (focus) {
      steps[current].querySelector('h2').focus({preventScroll:true})
      window.scrollTo(0,0)
      if(rootDocument)try{history.replaceState(null,'','#step-'+(current+1))}catch{}
    }
  }
  steps.forEach((s,n)=>{
    s.querySelector('img').onclick=()=>document.querySelector('#expand').click()
    const title = (n+1)+'. '+s.querySelector('h2').textContent
    for (const container of [bar,list]) {
      const item = document.createElement('button')
      if (container===list) item.textContent = title
      else {item.setAttribute('aria-label',title);item.title=title;item.tabIndex=-1}
      item.onclick=()=>show(n,true)
      container.appendChild(item)
    }
    s.querySelector('.prev').onclick=()=>show(n-1,true)
    s.querySelectorAll('.pin, .next').forEach(b=>b.onclick=()=>show((n+1)%steps.length,true))
  })
  menu.onclick = () => { list.hidden=!list.hidden;menu.setAttribute('aria-expanded',String(!list.hidden));if(!list.hidden) list.children[current].focus() }
  document.querySelector('#print').onclick=()=>window.print()
  document.addEventListener('keydown',e=>{
    if(full.open)return
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    if (e.key==='Escape' && !list.hidden) {e.preventDefault();close();menu.focus();return}
    if (!['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return
    e.preventDefault()
    show(e.key==='Home'?0:e.key==='End'?steps.length-1:current+(e.key==='ArrowRight'?1:-1),true)
  })
  let start
  document.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true})
  document.addEventListener('touchend',e=>{if(!start||!list.hidden||e.touches.length||full.open)return
    const end=e.changedTouches[0],diff=end.clientX-start.clientX
    if(Math.abs(diff)>60&&Math.abs(diff)>2*Math.abs(end.clientY-start.clientY))show(current+(diff<0?1:-1),true)
    start=null
  })
  if(rootDocument)window.addEventListener('hashchange',()=>show(linkedStep(),true))
  show(rootDocument?linkedStep():0)
})()
`

const arrow = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`

export function tourDocument(title: string, frames: TourStep[], locale: Locale, credit: boolean) {
  const t = bilingual(locale)
  const esc = htmlEscape
  const steps = frames
    .map((f, i) => {
      const last = i === frames.length - 1
      const next = last ? t('Restart', '从头查看') : t('Next', '下一步')
      const ratio = f.width / f.height
      if (!Number.isFinite(ratio) || ratio <= 0) throw new Error('Invalid dimensions.')
      const pin = marker(f, i + 1, t(`Step ${i + 1}`, `第 ${i + 1} 步`) + ' · ' + next)
      return `<section>
    <figure><div style="--ratio:${ratio.toFixed(5)}">
      <img src="${safeImage(f.src)}" width="${Number(f.width)}" height="${Number(f.height)}" alt="${esc(f.title)}">${pin}</div></figure>
    <article>
      <div><small>${t(`STEP ${i + 1} OF ${frames.length}`, `第 ${i + 1} 步 / 共 ${frames.length} 步`)}${f.time !== null ? `<time>· &nbsp;${clock(f.time)}</time>` : ''}</small>
      <h2 tabindex="-1">${esc(f.title)}</h2>${f.note ? `<p>${esc(f.note)}</p>` : ''}</div>
      <nav><button class="prev" ${i === 0 ? 'disabled' : ''}>${arrow('M20 12H4m7-7-7 7 7 7')}${t('Back', '上一步')}</button>
      <button class="next">${next}${arrow(last ? 'M3 5v6h6 M3 11a9 9 0 1 1 2 7' : 'M4 12h16m-7-7 7 7-7 7')}</button></nav>
    </article></section>`
    })
    .join('\n')
  return `<!doctype html>
<html lang="${locale === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'">
<title>${esc(title)}</title><style>${tourCSS}${markerCSS}</style></head><body>
<header><h1>${esc(title)}</h1><span id="actions">
<button id="expand" aria-label="${t('Full size', '查看原图')}">${arrow('M4 10V4h6 M14 4h6v6 M20 14v6h-6 M10 20H4v-6')}<b>${t('Full size', '原图')}</b></button>
<button id="menu" aria-controls="list" aria-expanded="false" aria-label="${t('All steps', '所有步骤')}">${arrow('M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h11')}<b>${t('Steps', '步骤')}</b></button>
<button id="print" aria-label="${t('Print or save PDF', '打印或另存为 PDF')}">${arrow('M6 9V3h12v6M6 17H3V9h18v8h-3 M6 14h12v7H6z')}<b>${t('Print', '打印')}</b></button></span></header>
<main><div id="list" hidden></div><div id="bar" aria-hidden="true"></div>${steps}</main>
<dialog id="full" aria-label="${t('Screenshot', '截图')}"><button>${t('Close', '关闭')} ×</button><div tabindex="0" role="region" aria-label="${t('Full-size image', '原尺寸图片')}"><img alt=""></div></dialog>
<footer><span class="wide">${t('Use ← and → to move between steps', '使用方向键 ← → 切换步骤')}</span>
${credit ? `<a href="${REPOSITORY}" target="_blank" rel="noreferrer">${t('Made with Framecrumb', '使用 Framecrumb 制作')} ↗</a>` : ''}</footer>
<script>${tourJS}</script></body></html>`
}
