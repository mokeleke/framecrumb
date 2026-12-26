import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const sample = (file) => join(root, 'examples', 'recording', file)
const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/learn/'
const cliArgs = (lang) => [
  'sample.webm',
  '--captions',
  lang === 'zh' ? 'sample.zh.vtt' : 'sample.vtt',
  '--config',
  'steps.json',
  '--locale',
  lang,
  '--no-timestamps',
  '--title',
  lang === 'zh' ? '核对发布清单' : 'Review a launch checklist',
  '-o',
  lang === 'zh' ? 'guide.zh.html' : 'guide.html',
]

/** Generate the public worked example via the exact CLI invocation shown to readers. */
export async function buildLesson(folder) {
  await mkdir(folder, { recursive: true })
  await Promise.all(['sample.webm', 'steps.json'].map((file) => copyFile(sample(file), join(folder, file))))
  const fontRoot = join(root, 'node_modules', '@fontsource-variable', 'inter')
  const font = (await readFile(join(fontRoot, 'files', 'inter-latin-wght-normal.woff2'))).toString('base64')
  const license = (await readFile(join(fontRoot, 'LICENSE'), 'utf8')).replaceAll('*/', '* /')
  const style =
    '/* ' +
    license +
    ' */\n@font-face{font-family:Inter;src:url(data:font/woff2;base64,' +
    font +
    ') format("woff2");font-weight:100 900;font-display:swap}\n' +
    (await readFile(join(root, 'src', 'lesson.css'), 'utf8'))
  for (const lang of ['en', 'zh']) {
    const suffix = lang === 'zh' ? '.zh' : ''
    const srt = (await readFile(sample('sample' + suffix + '.srt'), 'utf8')).replaceAll('\r\n', '\n')
    // The sample is a fixed set of hand-written numbered SubRip cues.
    const vtt =
      'WEBVTT\n\n' +
      srt.replace(/^(\d\d:\d\d:\d\d),(\d\d\d) --> (\d\d:\d\d:\d\d),(\d\d\d)$/gm, '$1.$2 --> $3.$4')
    const lines = srt
      .trim()
      .split(/\n\n+/)
      .map((block) => block.split('\n').slice(2).join(' '))
    assert.equal(lines.length, 5)
    await writeFile(join(folder, 'sample' + suffix + '.vtt'), vtt)
    const { stdout, stderr } = await run(
      process.execPath,
      [join(root, 'bin', 'framecrumb.mjs'), ...cliArgs(lang), '--force'],
      { cwd: folder, windowsHide: true },
    )
    assert.match(stdout, /steps filled: 5/)
    assert.doesNotMatch(stderr, /Review captions/)
    await writeFile(join(folder, lang === 'zh' ? 'zh.html' : 'index.html'), page(lang, style, lines))
  }
}
function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
function page(lang, style, lines) {
  const zh = lang === 'zh'
  const t = (en, cn) => (zh ? cn : en)
  const guide = t('guide.html', 'guide.zh.html')
  const track = t('sample.vtt', 'sample.zh.vtt')
  const title = t('Turn a screen recording into a step-by-step guide', '把一段屏幕录制变成可点击的操作指南')
  const summary = t(
    'Compare a ten-second video with its five-step HTML guide. Try the original recording, captions and click targets in Framecrumb.',
    '对比 10 秒原始录屏和五步交互指南。下载录屏、字幕和点击位置，直接在浏览器里动手试。',
  )
  const command = [
    'npm exec --offline -- framecrumb',
    ...cliArgs(lang).map((v) => (v.includes(' ') ? '"' + v + '"' : v)),
  ].join(' ')
  return `<!doctype html>
<html lang="${t('en', 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'self' file:; media-src 'self' file:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${title} · Framecrumb</title>
<meta name="description" content="${summary}">
<link rel="canonical" href="${site}${zh ? 'zh.html' : ''}">
<link rel="alternate" hreflang="en" href="${site}">
<link rel="alternate" hreflang="zh-CN" href="${site}zh.html">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${summary}">
<meta property="og:image" content="https://mokeleke.github.io/framecrumb/social.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='11' fill='%23f34d2f'/%3E%3Cpath d='M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z' fill='white'/%3E%3C/svg%3E">
<style>${style}</style>
</head>
<body>
<header>
  <a class="brand" href="../index.html?lang=${lang}"><svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#f34d2f"/><path d="M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z" fill="#fff"/></svg>Framecrumb</a>
  <nav><a href="${t('zh.html', 'index.html')}" lang="${t('zh-CN', 'en')}">${t('中文', 'English')}</a><a href="${repo}">GitHub ↗</a></nav>
</header>
<main>
  <section class="lesson">
    <div class="pitch">
      <span class="kicker">${t('Worked example', '实操示例')}</span>
      <h1>${t('Ten seconds of video.<br><em>Five clickable steps.</em>', '10 秒录屏，<br>做成<em>五步指南。</em>')}</h1>
      <p>${t('Follow the orange dots to finish a task. Switch to the original recording to see what changed.', '跟着橙色圆点完成一项任务。切换到原始录屏，对比原片和导出的交互指南。')}</p>
      <div class="launch"><a class="cta" href="../index.html?lang=${lang}&amp;demo=recording">${t('Try this recording', '用这段录屏试试')} <span>→</span></a>
      <a class="quiet" href="${guide}" download>${t('Download the guide', '下载交互指南')} ↓</a></div>
      <p class="small">${t('The guide is one HTML file. Open it in a browser, even offline.', '指南只有一个 HTML 文件，断网后也能用浏览器打开。')}</p>
    </div>
    <div class="preview">
      <div class="switch" role="group" aria-label="${t('Choose a view', '选择视图')}">
        <button data-panel="after" aria-controls="after" aria-pressed="true">${t('Clickable guide', '交互指南')}</button>
        <button data-panel="before" aria-controls="before" aria-pressed="false">${t('Original video', '原始录屏')}</button>
        <a href="${guide}" target="_blank" rel="noreferrer">${t('Open guide', '单独打开')} ↗</a>
      </div>
      <div id="after"><iframe title="${t('Interactive five-step launch checklist', '五步发布清单交互示例')}" src="${guide}"></iframe></div>
      <div id="before" hidden><video controls muted playsinline preload="metadata" src="sample.webm">
        <track kind="captions" label="${t('English', '中文')}" src="${track}" srclang="${lang}" default></video>
        <p>${t('A silent WebM of a sample app. If it won’t play here, download the clip or use the guide.', '示例应用的无声 WebM 录屏。如果无法播放，可以下载原片或查看交互指南。')}</p>
      </div>
    </div>
  </section>
  <article>
    <h2>${t('How this guide was made', '这份指南是怎么做的')}</h2>
    <div class="steps">
      <section><b>01</b><h3>${t('Find the pauses', '从停顿中选帧')}</h3><p>${t('Framecrumb scanned a local WebM and chose five views after the interface settled. Fast menus sometimes need a manual frame.', 'Framecrumb 在本地扫描 WebM，挑出五个画面稳定的时刻。一闪而过的菜单可以手动补帧。')}</p></section>
      <section><b>02</b><h3>${t('Add the words', '用字幕写说明')}</h3><p>${t('Five hand-written subtitles became the instructions. Each cue goes to the nearest selected frame by its midpoint.', '五条手写字幕变成了操作说明。每条字幕按时间中点匹配到最近的画面。')}</p></section>
      <section><b>03</b><h3>${t('Mark each click', '添加点击点和遮挡')}</h3><p>${t('We placed four hotspots and covered the sample project name in each image. Always check the final pixels and text before sharing.', '我们标出四个点击点，并在每一帧遮住示例项目名。分享前要逐步检查最终图片和文字。')}</p></section>
    </div>
    <details><summary>${t('Read the five instructions', '阅读五条操作说明')}</summary><ol>${lines.map((v) => '<li>' + escape(v) + '</li>').join('')}</ol></details>
    <h2>${t('Make your own version', '用同一套素材自己试')}</h2>
    <p>${t('Follow the', '先看')} <a href="../examples/first-guide${zh ? '.zh' : ''}.html">${t('clickable editor tutorial', '可点击的新手教程')}</a>${t(', or download the three source files to reproduce this guide from a terminal.', '，也可以下载下面三个源文件，在命令行复现这份指南。')}</p>
    <div class="files"><a download href="sample.webm">${t('Recording', '录屏')} · WebM ↓</a><a download href="${track}">${t('Captions', '字幕')} · VTT ↓</a><a download href="steps.json">${t('Hotspots & mask', '点击点与遮挡')} · JSON ↓</a></div>
    <p>${t('After', '按说明')} <a href="${repo}/blob/main/docs/install-cli.md">${t('installing the CLI and Chromium', '安装命令行工具和 Chromium')}</a>${t(', run this in the folder with all three files.', '，在三个文件所在目录运行下面的命令。')}</p>
    <pre><code>${escape(command)}</code></pre>
    <p class="small">${t('The JSON describes this specific layout. Recheck click positions and masks if the layout changes.', 'JSON 里的坐标只适用于这个示例。界面改版后，请重新检查点击位置与遮挡范围。')}</p>
  </article>
</main>
<footer><a href="${repo}/tree/main/examples/recording">${t('View the recording script', '查看录制脚本')} ↗</a><a href="${repo}/blob/main/docs/privacy.md">${t('Privacy and file handling', '隐私与文件处理')} ↗</a></footer>
<script>
const controls=document.querySelectorAll('button[data-panel]')
for (const button of controls) button.addEventListener('click',()=>{
  const before=button.dataset.panel==='before'
  document.querySelector('#after').hidden=before
  document.querySelector('#before').hidden=!before
  if(!before)document.querySelector('video').pause()
  for(const item of controls)item.setAttribute('aria-pressed',String(button===item))
})
</script>
</body></html>`
}
