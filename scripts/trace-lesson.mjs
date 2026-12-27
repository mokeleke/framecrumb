import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { escape, lessonStyle } from './lesson-theme.mjs'
import { captureLesson } from './capture-lesson.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/playwright/'
const run = promisify(execFile)
const input = (name) => join(root, 'examples', 'playwright', name)

export async function buildTraceLesson(browserPage, folder, app) {
  await mkdir(folder, { recursive: true })
  const snippet = (await readFile(join(root, 'tests/readme-tour.spec.ts'), 'utf8')).trim()
  await copyFile(input('checklist.zip'), join(folder, 'checklist.zip'))
  const style =
    (await lessonStyle('lesson.css')) + '\n' + (await readFile(join(root, 'src/trace-lesson.css'), 'utf8'))
  for (const lang of ['en', 'zh']) {
    const suffix = lang === 'zh' ? '.zh' : ''
    const config = 'steps' + suffix + '.json',
      gif = 'demo' + suffix + '.gif',
      poster = 'poster' + suffix + '.png',
      html = 'guide' + suffix + '.html'
    const cli = [
      'checklist.zip',
      '--config',
      config,
      '--locale',
      lang,
      '--zoom',
      '--no-timestamps',
      '--width',
      '800',
      '-o',
      gif,
      '-o',
      html,
    ]
    await copyFile(input(config), join(folder, config))
    const copy = JSON.parse(await readFile(input(config), 'utf8'))
    const { stdout } = await run(process.execPath, [join(root, 'bin', 'framecrumb.mjs'), ...cli, '--force'], {
      cwd: folder,
      windowsHide: true,
      timeout: 90000,
    })
    assert.match(stdout, /4 steps/)
    const bytes = await readFile(join(folder, gif))
    assert.ok(bytes.length < 5 * 1024 * 1024)
    // Decode the actual CLI output. A visitor with reduced motion or no
    // JavaScript sees the first frame, with an ordinary link to the animation.
    const { png, width, height, ms, frames } = await browserPage.evaluate(async (text) => {
      const input = Uint8Array.from(atob(text), (v) => v.charCodeAt(0))
      const decoder = new ImageDecoder({ data: input, type: 'image/gif' })
      await decoder.tracks.ready
      const frames = decoder.tracks.selectedTrack.frameCount
      let ms = 0
      const canvas = document.createElement('canvas')
      for (let i = 0; i < frames; i++) {
        const { image } = await decoder.decode({ frameIndex: i })
        ms += image.duration / 1000
        if (i === 0) {
          canvas.width = image.displayWidth
          canvas.height = image.displayHeight
          canvas.getContext('2d').drawImage(image, 0, 0)
        }
        image.close()
      }
      decoder.close()
      return { png: canvas.toDataURL().split(',')[1], width: canvas.width, height: canvas.height, ms, frames }
    }, bytes.toString('base64'))
    assert.equal(width, 800)
    assert.ok(height > 580 && frames > 25)
    assert.equal(ms, 8800)
    await writeFile(join(folder, poster), Buffer.from(png, 'base64'))
    const capture = await captureLesson(browserPage.context(), app, folder, lang)
    await writeFile(
      join(folder, lang === 'zh' ? 'zh.html' : 'index.html'),
      lesson({
        lang,
        style,
        copy,
        gif,
        poster,
        width,
        height,
        html,
        config,
        cli,
        size: (bytes.length / 1e6).toFixed(1),
        capture,
        snippet,
      }),
    )
  }
}

function lesson({
  lang,
  style,
  copy,
  gif,
  poster,
  width,
  height,
  html,
  config,
  cli,
  size,
  capture,
  snippet,
}) {
  const t = (en, zh) => (lang === 'zh' ? zh : en)
  const more = t('index.html', 'zh.html')
  const title = t(
    'Turn a Playwright trace into a GIF for your README',
    '把 Playwright 跟踪文件变成 README 演示动图',
  )
  const summary = t(
    'Use a passing test to make a zoomable walkthrough and an animated GIF. Try a real checklist trace in your browser or run the same command in CI.',
    '用一次通过的自动化测试生成交互指南和放大点击位置的 GIF。可以直接在浏览器里试用示例，也能在 CI 里重复生成。',
  )
  const alt = t(
    'The checklist switches to Open, completes Record the walkthrough, then shows it under Done.',
    '任务清单切换到 Open，勾选 Record the walkthrough，然后在 Done 下找到它。',
  )
  return `<!doctype html>
<html lang="${t('en', 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; font-src data:; img-src 'self' data: file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${title} · Framecrumb</title>
<meta name="description" content="${summary}">
<link rel="canonical" href="${site}${t('', 'zh.html')}">
<link rel="alternate" hreflang="en" href="${site}">
<link rel="alternate" hreflang="zh-CN" href="${site}zh.html">
<meta property="og:title" content="${title}">
<meta property="og:type" content="article">
<meta property="og:url" content="${site}${t('', 'zh.html')}">
<meta property="og:description" content="${summary}">
<meta property="og:image" content="${site}${poster}">
<meta property="og:image:alt" content="${alt}">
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
     <span class="kicker">${t('Playwright · trace.zip', 'Playwright · 测试录制')}</span>
     <h1>${t('Turn a passing test into a <em>README GIF.</em>', '用测试生成<br><em>README 演示动图。</em>')}</h1>
     <p>${t('Playwright captured three clicks and the result. Framecrumb zooms in on each target and turns the screenshots into a loop. No screen recorder needed.', 'Playwright 记下三次点击和最后的结果。Framecrumb 在截图上逐一放大点击位置，生成循环播放的 GIF。全程不用单独录屏。')}</p>
     <div class="launch">
       <a class="cta" href="../index.html?lang=${lang}&amp;demo=trace">${t('Edit this trace', '编辑这个示例')} <span aria-hidden="true">→</span></a>
       <a class="quiet" href="${html}">${t('Click through the guide', '试用交互指南')}</a>
     </div>
     <p class="small">${t('Runs in your browser. No account or upload.', '浏览器本地处理，无需注册或上传。')}</p>
   </div>
   <div class="preview">
     <div class="switch">
       <button hidden type="button" id="motion" aria-controls="movie">${t('Play GIF', '播放动图')}</button>
       <noscript><a href="${gif}">${t('Open GIF', '查看动图')}</a></noscript>
       <span>8.8 s · ${width} × ${height}</span>
       <a href="${gif}" download>${t('Download GIF', '下载 GIF')} ↓</a>
     </div>
     <img id="movie" width="${width}" height="${height}" src="${poster}" alt="${alt}">
   </div>
 </section>
 <article>
   <h2>${t('Try the same test in your browser', '在浏览器里试试同一个测试')}</h2>
   <p>${t('Open the example above. It reads a reduced trace from a local checklist test. The click positions come from Playwright. The wording comes from a small JSON file.', '点上面的“编辑这个示例”，即可打开一次任务清单测试留下的精简跟踪文件。点击位置来自 Playwright，说明文字来自示例 JSON。')}</p>
   <div class="steps">
     <section><b>01</b><h3>${t('Check the clicks', '核对点击位置')}</h3><p>${t('Select step two. The hotspot points to a checkbox just before the test clicks it. The last step has no target, so the whole result stays visible.', '选择第二步。点击点指向被勾选前的方框。最后一步没有点击点，会保留完整的结果画面。')}</p></section>
     <section><b>02</b><h3>${t('Preview the loop', '预览放大效果')}</h3><p>${t('Choose Export → Animated GIF. Turn on Zoom in on hotspots, then choose Preview GIF. Adjust the timing and width before downloading.', '选择“导出 → GIF 动图”，勾选“放大点击位置”，点击“预览 GIF”。下载前可以调整每步的时长和动图宽度。')}</p></section>
     <section><b>03</b><h3>${t('Add it to a README', '插入 README')}</h3><p>${t('Save the GIF beside your Markdown file. Include a text description so readers can follow without motion.', '将动图放在 Markdown 文件旁边，写上替代文字。不看动画的人也能知道发生了什么。')}</p></section>
   </div>
   <pre><code>![${alt}](${gif})</code></pre>
   <details><summary>${t('Read all four steps', '阅读完整的四个步骤')}</summary><ol>${copy.steps.map((step) => '<li><strong>' + escape(step.title) + '</strong> · ' + escape(step.note) + '</li>').join('')}</ol></details>
 <section class="capture-test" id="capture">
   <div>
    <span class="kicker">framecrumb/playwright</span>
    <h2>${t('A test that documents itself', '让测试为自己生成教程')}</h2>
    <p>${t('This test opened the editor, set a 1 MB limit and downloaded the result. It also captured six screenshots along the way. Open the guide to follow the same steps.', '这条测试打开编辑器，设置 1 MB 上限，再下载成品。运行时，它还记录了六个操作画面。打开交互指南，可以跟着做一遍。')}</p>
    <p class="actual">${t('Test download', '测试实际下载')} · ${capture.width} px · ${capture.bytes.toLocaleString(t('en-US', 'zh-CN'))} ${t('bytes', '字节')}</p>
    <div class="files">
      <a href="${capture.compact}" download>${t('Get the small GIF', '下载小动图')} ↓</a>
      <a href="${repo}/blob/main/examples/capture/walkthrough.mjs">${t('Read the test', '阅读测试代码')} ↗</a>
    </div>
   </div>
   <div class="capture-sample">
    <a class="capture-link" href="${capture.guide}">
      <img loading="lazy" width="1080" height="760" src="${capture.image}" alt="${t('Framecrumb export settings with a 1 MB limit', '已选中 1 MB 体积上限的导出设置')}">
      <span>${t('Follow the six steps', '跟着做这六步')} <b aria-hidden="true">→</b></span>
    </a>
    <div class="files">
      <a href="${capture.movie}">${t('Watch as a GIF', '看教程动图')}</a>
      <a href="${capture.project}" download>${t('Edit the .crumb file', '下载可编辑的 .crumb 文件')} ↓</a>
    </div>
   </div>
 </section>
 <h2>${t('Regenerate the demo from a terminal', '用命令行重新生成演示')}</h2>
   <p>${t('Download the two inputs. After', '下载这两个输入文件。按说明')} <a href="${repo}/blob/main/docs/install-cli.md">${t('installing the CLI and Chromium', '安装命令行工具和 Chromium')}</a>${t(', run this command in their folder. It writes both the GIF and the interactive guide.', '，然后在文件所在目录执行下面的命令，可同时生成动图和交互指南。')}</p>
   <div class="files"><a href="checklist.zip" download>checklist.zip ↓</a><a href="${config}" download>${config} ↓</a><a href="${repo}/tree/main/examples/playwright">${t('Read the test and README', '查看测试脚本和 README')} ↗</a></div>
   <pre><code>${escape(['npm exec --offline -- framecrumb', ...cli].join(' '))}</code></pre>
   <p class="small">${t('This build produced a ' + size + ' MB GIF. Font rendering can change the file size. The animation follows click targets in screenshots. It doesn’t reconstruct the pointer path.', '这份 GIF 约 ' + size + ' MB，字体渲染差异可能影响文件大小。动效来自截图的缩放，不能还原鼠标的实际移动轨迹。')}</p>
   <h2>${t('Use your own Playwright test', '换成自己的 Playwright 测试')}</h2>
   <p>${t('Use sample data and run one test with tracing enabled. Drop the resulting', '使用示例数据，开启跟踪并运行一条测试。把生成的')} <code>trace.zip</code> ${t('into', '拖入')} <a href="../index.html?lang=${lang}">Framecrumb</a>${t('. Review every step and cover private details. Keep the original ZIP private. It may contain cookies, page content and network traffic.', '，核对每步并遮挡隐私信息。原始跟踪包可能包含 Cookie、网页内容与网络请求，请勿公开。')}</p>
   <pre><code>npx playwright test tests/onboarding.spec.ts --trace on --workers=1</code></pre>
   <p>${t('Replace the path with your test. Choose Export → CLI config to save your wording. Reuse it with a new trace of the same flow, then recheck positions and masks.', '请将路径替换成自己的测试。选择“导出 → 命令行配置”保存文案。用同一流程的新跟踪文件重新生成后，再检查点击位置与遮挡。')} <a href="${repo}/blob/main/docs/traces.md">${t('Trace requirements and limits', '跟踪文件要求与限制')} ↗</a></p>
   <p>${t('If a fast test skips a screen in the trace, use', '如果测试太快，跟踪文件里缺少画面，可以用')} <a href="${repo}/tree/main/examples/capture">framecrumb/playwright</a> ${t('to capture the control right before a click. Include only the screens you want to share.', '在点击前直接记录控件。只选择打算分享的页面。')}</p>
   <p class="small">${t('This test opens the', '下面的测试打开')} <a href="${repo}/blob/main/examples/playwright/index.html">${t('sample checklist', '示例清单')}</a>${t(' from the repository root. Keep the All tab selected so the task stays visible after the click.', '。请从仓库根目录运行，保留 All 视图，勾选后仍能看到这项任务。')}</p>
   <pre><code>${escape(snippet)}</code></pre>
   <p class="small">${t('The test prints the project path in its output directory. Replace the path below with that value before running the CLI.', '测试会在自己的输出目录里保存项目，并打印完整路径。请将下面的示例路径替换成打印出的路径，再执行命令。')}</p>
   <pre><code>npm exec --offline -- framecrumb "path/to/tour.crumb" --zoom --max-gif-mb 1 -o demo.gif</code></pre>
 </article>
</main>
<footer><a href="../readme-svg/${more}">${t('Use one SVG for the demo and stills', '用一张 SVG 分享动画与截图')}</a><a href="../playwright-video/${more}">${t('Check the first video frame', '检查录屏的起始画面')}</a><a href="../pull-request/${more}">${t('Before and after in a PR', '在 PR 中对比截图')}</a><a href="../learn/${more}">${t('Recording to guide', '从录屏制作操作指南')}</a><a href="../bug-report/${more}">${t('Video to bug report', '从录屏提取问题画面')}</a><a href="${repo}/blob/main/docs/privacy.md">${t('Privacy and file handling', '隐私与文件处理')} ↗</a></footer>
<script>
const button=document.getElementById('motion'), image=document.getElementById('movie')
const still=image.getAttribute('src')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
function show(play){
 image.src=play?'${gif}':still
 button.textContent=play?'${t('Show still', '查看静帧')}':'${t('Play GIF', '播放动图')}'
}
button.hidden=false
button.addEventListener('click',()=>show(image.getAttribute('src')===still))
reduced.addEventListener('change',e=>{if(e.matches)show(false)})
if(!reduced.matches)show(true)
</script>
</body>
</html>`
}
