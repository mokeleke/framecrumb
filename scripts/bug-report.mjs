import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { escape, lessonStyle } from './lesson-theme.mjs'

const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/bug-report/'
const video = fileURLToPath(new URL('../examples/moment/reset.webm', import.meta.url))

/** Derive the image, words and archive from the actual offline editor. */
export async function buildBugReports(page, app, dir) {
  await mkdir(dir, { recursive: true })
  await copyFile(video, join(dir, 'reset.webm'))
  const style = await lessonStyle('bug-report.css')
  for (const lang of ['en', 'zh']) {
    const suffix = lang === 'en' ? '' : '.zh'
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.goto(pathToFileURL(app).href + '?lang=' + lang + '&demo=moment')
    await button(lang === 'en' ? 'Find changes' : '提取变化画面').click()
    await page.locator('.report-paper img').waitFor()
    assert.equal(await page.locator('.report-select button').count(), 3)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      button(lang === 'en' ? 'Save ZIP' : '保存 ZIP').click(),
    ])
    const path = join(dir, 'report' + suffix + '.zip')
    await download.saveAs(path)
    const zip = unzipSync(await readFile(path))
    assert.deepEqual(Object.keys(zip).sort(), ['frames.png', 'report.md'])
    const png = Buffer.from(zip['frames.png'])
    assert.equal(png.readUInt32BE(0), 0x89504e47)
    assert.equal(png.readUInt32BE(16), 1664)
    const height = png.readUInt32BE(20)
    assert.ok(height > 650, 'Missing close-up')
    const text = new TextDecoder().decode(zip['report.md'])
    assert.match(text, /Weekly digest/)
    assert.match(text, /00:01\.250/)
    assert.doesNotMatch(text, /\.webm|<script|file:|blob:/i)
    await writeFile(join(dir, 'frames' + suffix + '.png'), png)
    const html = lesson(lang, style, text, height)
    await writeFile(join(dir, lang === 'en' ? 'index.html' : 'zh.html'), html)
  }
}

function lesson(lang, style, markdown, height) {
  const t = (en, zh) => (lang === 'en' ? en : zh)
  const png = t('frames.png', 'frames.zh.png')
  const zip = t('report.zip', 'report.zh.zip')
  const app = '../index.html?lang=' + lang + '&amp;demo=moment'
  const title = t('Turn a screen recording into a bug report', '把屏幕录制变成带图的问题报告')
  const description = t(
    'Capture a fleeting UI bug as a timestamped PNG and Markdown for GitHub Issues or a coding assistant. Try it offline with a real switch reset recording.',
    '看一段开关自动复原的录屏。用 Framecrumb 在浏览器中提取前后画面，放大变化细节，生成带时间的 PNG 和 Markdown，供开发者或编程助手查看。',
  )
  const alt = t(
    'Three samples of Weekly digest. The switch reads Off, briefly turns On and returns to Off. The enlarged area shows the same control at all three times.',
    '三张抽样画面中，Weekly digest 开关先是 Off，短暂显示 On，随后变回 Off。每幅图下方都放大了同一位置。',
  )
  return `<!doctype html>
<html lang="${t('en', 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src 'self' file: data:; media-src 'self' file:; font-src data:; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<title>${title} · Framecrumb</title>
<meta name="description" content="${description}">
<meta property="og:type" content="article">
<meta property="og:title" content="${title} · Framecrumb">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${site}${t('', 'zh.html')}">
<meta property="og:image" content="${site}${png}">
<meta property="og:image:width" content="1664">
<meta property="og:image:height" content="${height}">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${site}${t('', 'zh.html')}">
<link rel="alternate" hreflang="en" href="${site}">
<link rel="alternate" hreflang="zh-CN" href="${site}zh.html">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='11' fill='%23f34d2f'/%3E%3Cpath d='M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z' fill='white'/%3E%3C/svg%3E">
<style>${style}</style>
</head>
<body>
<header>
  <a class="brand" href="../index.html?lang=${lang}"><svg viewBox="0 0 40 40" width="33" height="33" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#f34d2f"/><path d="M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z" fill="#fff"/></svg>Framecrumb</a>
  <nav><a lang="${t('zh-CN', 'en')}" href="${t('zh.html', 'index.html')}">${t('中文', 'English')}</a><a href="${repo}">GitHub ↗</a></nav>
</header>
<main>
  <div class="hero">
    <div class="pitch">
      <div class="eyebrow"><i></i>${t('SCREEN RECORDING → BUG REPORT', '从录屏到问题报告')}</div>
      <h1>${t('Show a bug that’s gone in a <em>blink.</em>', '一闪而过的故障，<em>怎么截图？</em>')}</h1>
      <p>${t('The first switch turns itself off before you can grab a screenshot. Pause near the glitch and turn the recording into one image for an issue or a coding assistant.', '第一个开关刚打开就自己关了。把录屏停在故障附近，让 Framecrumb 提取变化前后的画面。发一张图，开发者和编程助手都能看到发生了什么。')}</p>
      <div class="actions"><a class="cta" href="${app}">${t('Try this recording', '试用这段录屏')} <span aria-hidden="true">→</span></a><a download href="${zip}">${t('Get the report', '下载报告')} ↓</a></div>
      <small>${t('Runs in your browser. No sign-up or upload.', '在浏览器本地运行，无需注册或上传。')}</small>
    </div>
    <figure class="source" id="recording">
      <div class="bar"><span>${t('Source recording', '原始录屏')}</span><a download href="reset.webm">WebM ↓</a></div>
      <video controls muted playsinline preload="auto" src="reset.webm" aria-label="${t('Weekly digest switch resetting', '每周摘要开关自动复原')}" aria-describedby="transcript"></video>
      <figcaption id="transcript">${t('Watch Weekly digest at 1.25 s. One click turns it on, then it returns to Off without a second click.', '留意第 1.25 秒的 Weekly digest。点击一次，开关亮起，随后在没有第二次点击的情况下恢复关闭。')}</figcaption>
    </figure>
  </div>
  <section class="result">
    <div class="bar"><h2>${t('Three frames tell the story', '三个画面，复现一次闪变')}</h2><a href="${png}" download>${t('Save PNG', '保存 PNG')} ↓</a></div>
    <a class="print" href="${png}"><img alt="${alt}" width="1664" height="${height}" src="${png}"></a>
    <p>${t('These are sample times in the recording. The outlined area is enlarged below each frame. The demo page deliberately resets the switch after a 180 ms timer.', '时间表示在录屏中的抽样位置。下方放大了每一帧里方框中的区域。演示页面特意设置了一个 180 毫秒的计时器来复原开关。')} <a href="${repo}/tree/main/examples/moment">${t('Inspect the example', '查看示例源码')} ↗</a></p>
  </section>
  <section class="instructions">
    <div>
      <h2>${t('Try your own clip', '换成自己的录屏')}</h2>
      <ol>
        <li>${t('Open the example and choose a recording from your device. Pause near the problem.', '打开示例，点击“选择录屏”，在问题发生的附近暂停。')}</li>
        <li>${t('Choose a window and select <strong>Find changes</strong>. Inspect the samples. For a very brief change, try a shorter window.', '选择取帧时长，点击“提取变化画面”。如果漏掉了短暂状态，可以缩短取帧时长再试。')}</li>
        <li>${t('Hide private details, then write what you did, what happened and what you expected. Attach the PNG and paste the text.', '遮挡隐私，分别写下复现步骤、实际结果和预期结果。把 PNG 附在问题报告中，再粘贴文字。')}</li>
      </ol>
      <a class="cta" href="${app}">${t('Open Framecrumb', '打开 Framecrumb')} <span aria-hidden="true">→</span></a>
    </div>
    <div>
      <h2>${t('What to send', '可以分享的内容')}</h2>
      <p>${t('The ZIP contains the PNG and a Markdown report. The example notes were written by hand. Framecrumb samples visible changes and leaves the explanation to you.', '下载的 ZIP 包含 PNG 图片和 Markdown 报告。这里的示例说明是预先写好的。Framecrumb 负责提取可见变化，故障现象由你描述。')}</p>
      <details><summary>${t('Read the Markdown', '查看 Markdown 原文')}</summary><pre>${escape(markdown)}</pre></details>
      <p>${t('Check both files before sharing. If you send them to an agent, its own data policy applies. Keep your original recording private.', '分享前请核对两个文件。交给编程助手后，内容会按该服务的数据规则处理。请妥善保管原始录屏。')}</p>
      <a href="${repo}/blob/main/docs/bug-reports.md">${t('CLI commands and limits', '命令行用法与限制')} ↗</a>
    </div>
  </section>
</main>
<footer><a href="../playwright/${t('index.html', 'zh.html')}">${t('Make a GIF from a Playwright test', '用 Playwright 测试制作动图')}</a><a href="../learn/${t('index.html', 'zh.html')}">${t('Make a step-by-step guide', '制作交互式指南')}</a><a href="${repo}/releases/latest/download/Framecrumb.html">${t('Download offline app', '下载离线版')} ↓</a></footer>
</body></html>`
}
