import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { escape, lessonStyle, recordingHead } from './lesson-theme.mjs'
import { makeSamples } from './motion-samples.mjs'

const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/readme-svg/'

// A static first step, download links and the full measurements also work
// without JavaScript. Controls only change the fragment on the same file.
function viewer() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let image = document.querySelector('#movie')
  const file = image.getAttribute('src').split('#')[0]
  const buttons = Array.from(document.querySelectorAll('.switch button'))
  const link = document.querySelector('#embed')
  const copy = document.querySelector('#copy')
  const examples = Array.from(document.querySelectorAll('template'))
  const zh = document.documentElement.lang === 'zh-CN'
  let revision = 0
  function select(index) {
    revision++
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
    const suffix = index ? '#step-' + index : ''
    // WebKit can keep painting the previous frame after an HTTP URL
    // changes only its fragment. Create a new element for the selected view.
    if (image.getAttribute('src') !== file + suffix) {
      const fresh = new Image(Number(image.getAttribute('width')), Number(image.getAttribute('height')))
      fresh.id = 'movie'
      fresh.alt = buttons[index].title
      fresh.src = file + suffix
      image.replaceWith(fresh)
      image = fresh
    }
    document.querySelector('#path').textContent = file + suffix
    link.value = examples[index].content.textContent
    copy.textContent = zh ? '复制引用' : 'Copy embed'
    document.querySelector('#status').textContent = ''
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => select(i)))
  select(reduce.matches ? 1 : 0)
  reduce.addEventListener('change', (e) => {
    if (e.matches) select(1)
  })
  link.addEventListener('focus', () => link.select())
  copy.addEventListener('click', async () => {
    const id = revision
    try {
      await navigator.clipboard.writeText(link.value)
      if (id === revision) copy.textContent = zh ? '已复制' : 'Copied'
    } catch {
      if (id !== revision) return
      document.querySelector('#code').open = true
      link.focus()
      link.select()
      document.querySelector('#status').textContent = zh
        ? '已选中下方的引用，请手动复制。'
        : 'The embed code is selected. Copy it manually.'
    }
  })
  for (const node of document.querySelectorAll('[data-controls]')) node.hidden = false
}

function size(bytes) {
  return bytes < 1_000_000 ? Math.round(bytes / 1000) + ' kB' : (bytes / 1_000_000).toFixed(2) + ' MB'
}

export function motionPage({ lang, source, titles, samples }, style) {
  const t = (en, zh) => (lang === 'zh' ? zh : en)
  const suffix = t('', '.zh'),
    other = t('index.html', 'zh.html')
  const [svg, gif, three, one, cutsSvg, cutsGif] = samples
  const ratio = Math.round(100 * (1 - svg.bytes / gif.bytes))
  const title = t('One SVG for your README demo and six screenshots', '一张 SVG，六张截图和一段 README 演示')
  const description = t(
    'See how an animated SVG and a GIF compare at 800 pixels wide. Copy individual screenshots from the same file and reproduce the measurements with Playwright.',
    '同一段演示以 800 像素宽导出 SVG 和 GIF，比较实际体积。每一步都能单独引用，附原始文件、命令和 Playwright 用例。',
  )
  const alt = t(
    'Six steps to export a GIF under 1 MB with Framecrumb',
    '用 Framecrumb 导出 1 MB 以内的 GIF，共六步',
  )
  const labels = [alt, ...titles]
  const snippets = labels.map((title, i) =>
    i
      ? `![${title}](./${svg.name}#step-${i})`
      : `<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="./${svg.name}#still">
  <img alt="${escape(title)}" src="./${svg.name}">
</picture>`,
  )
  const script = '(' + viewer.toString().replaceAll('\r\n', '\n') + ')()'
  const head = recordingHead({
    lang,
    style,
    site,
    repo,
    title,
    description,
    png: '../playwright/export' + suffix + '.png',
    width: 1080,
    height: 760,
    alt,
    scriptHash: createHash('sha256').update(script).digest('base64'),
  })
  const row = (item, label) =>
    `<tr><th scope="row"><a download href="${item.name}">${label} ↓</a></th><td>${item.width} × ${item.height}</td><td><span class="meter" style="--size:${((item.bytes / gif.bytes) * 100).toFixed(2)}%"></span><span title="${item.bytes} bytes">${size(item.bytes)}</span></td></tr>`
  const command = `node bin/framecrumb.mjs export${suffix}.crumb --locale ${lang} --width 800 --delay 1600`
  return (
    head +
    `<main>
<section class="lesson">
  <div class="pitch">
    <div class="kicker">${t('GitHub README · 9.6 seconds', 'GitHub README · 9.6 秒')}</div>
    <h1>${t('A demo and six screenshots in <em>one SVG</em>', '<em>一张 SVG</em>，六张截图和一段演示')}</h1>
    <p>${t(`This export menu walkthrough takes <strong>${size(svg.bytes)}</strong> as an animated SVG and <strong>${size(gif.bytes)}</strong> as a GIF. Pick a number to see a single step from the same SVG.`, `这段演示记录了导出菜单的操作。相同宽度下，SVG 动图为 <strong>${size(svg.bytes)}</strong>，GIF 为 <strong>${size(gif.bytes)}</strong>。选择数字，查看同一文件里的单步截图。`)}</p>
    <div class="launch">
      <a class="cta" href="../index.html?lang=${lang}&amp;demo=svg">${t('Try SVG export', '试用 SVG 导出')} <span aria-hidden="true">→</span></a>
      <a class="quiet" href="${svg.name}" download>${t('Download SVG', '下载 SVG')} ↓</a>
    </div>
    <p class="small">${t('The editor opens a four-step sample. No account or upload.', '编辑器将打开四步示例。无需注册或上传。')}</p>
    <p class="repo"><a href="${repo}/tree/main/examples/motion">${t('See the example on GitHub', '在 GitHub 查看示例')} ↗</a></p>
  </div>
  <div class="preview">
    <div class="switch" data-controls hidden role="group" aria-label="${t('Show the animation or a still', '选择动图或静态图')}">
      ${labels.map((text, i) => `<button type="button" aria-label="${i ? t('Step ' + i, '第 ' + i + ' 步') : t('Play animation', '播放演示')}" title="${escape(text)}">${i || t('▶ Play', '▶ 播放')}</button>`).join('')}
    </div>
    <img id="movie" src="${svg.name}#step-1" width="${svg.width}" height="${svg.height}" alt="${escape(titles[0])}">
    <div class="file-row" data-controls hidden>
      <code id="path"></code>
      <button id="copy" type="button" aria-live="polite"></button>
    </div>
    <noscript><a href="${svg.name}">${t('Open animation', '打开动图')} ↗</a></noscript>
  </div>
</section>
<section id="embed-area">
  <h2>${t('Use the same file throughout your README', '在 README 里复用这一个文件')}</h2>
  <p>${t('Save the SVG beside your README. The loop uses the first frame for readers who prefer reduced motion. Add a fragment such as <code>#step-4</code> to show a specific screenshot.', '把 SVG 和 README 放在同一目录。循环演示的引用会为偏好减少动态效果的读者显示首帧。要引用单独的截图，在文件名后加上 <code>#step-4</code> 等标记。')}</p>
  <details id="code" data-controls hidden>
    <summary>${t('View the selected embed code', '查看当前引用代码')}</summary>
    <textarea readonly spellcheck="false" rows="5" id="embed" aria-label="${t('README code', 'README 代码')}"></textarea>
  </details>
  <div id="status" role="status"></div>
  <noscript><pre>${escape(snippets[0])}\n\n${escape(snippets[4])}</pre></noscript>
  <p class="small">${t('For apps that block SVG or strip fragments, use GIF or PNG. Include text instructions for readers who skip images.', '部分应用不支持 SVG 或会去掉文件名后的标记，请改用 GIF 或 PNG。为不便查看图片的读者保留文字说明。')} <a href="../playwright/export${suffix}.html">${t('Read all six steps', '阅读全部六步')} →</a></p>
</section>
<article class="measure">
  <div>
    <h2>${t('What changes the file size?', '什么会影响文件大小？')}</h2>
    <p>${t(`The zoom GIF contains ${gif.frames} frames. The SVG stores six raster images and lets the browser move the camera.${ratio > 0 ? ` It is ${ratio}% smaller in this comparison.` : ''}`, `放大版 GIF 有 ${gif.frames} 帧。SVG 只保存六张位图，浏览器负责缩放和平移。${ratio > 0 ? `在这组样本中，SVG 的体积小了 ${ratio}%。` : ''}`)}</p>
    <p>${t(`The 1 MB cap reduced the GIF to ${one.width} pixels wide. All six files keep the same steps and 1.6 seconds per step. Download any row to check the result.`, `设定 1 MB 上限后，GIF 宽度降到 ${one.width} 像素。六个文件来自同一组操作，每步都是 1.6 秒。点击表内链接即可下载核对。`)}</p>
    <p>${t('When the camera stays still, GIF can be smaller. It can reuse unchanged pixels between frames. Results depend on the screens, encoder and fonts.', '如果只切换步骤，GIF 可以复用未变的像素，体积可能更小。不同内容、编码器和字体会影响结果。')}</p>
  </div>
  <div class="results">
    <table>
      <caption>${t('Zoom to clicks', '放大点击位置')}</caption>
      <thead><tr><th>${t('Download', '下载')}</th><th>${t('Pixels', '像素')}</th><th>${t('File size', '文件大小')}</th></tr></thead>
      <tbody>
        ${row(svg, 'SVG')}
        ${row(gif, 'GIF')}
        ${row(three, t('GIF · 3 MB cap', 'GIF · 限 3 MB'))}
        ${row(one, t('GIF · 1 MB cap', 'GIF · 限 1 MB'))}
      </tbody>
      <tbody>
        <tr><th colspan="3">${t('Same clicks without zoom', '同样的步骤，不放大')}</th></tr>
        ${row(cutsSvg, 'SVG')}
        ${row(cutsGif, 'GIF')}
      </tbody>
    </table>
    <p class="small">${t('1 MB = 1,000,000 bytes.', '1 MB = 1,000,000 字节。')} <a href="results${suffix}.json" download>${t('Exact measurements', '完整实测数据')} ↓</a></p>
  </div>
</article>
<section class="reproduce">
  <h2>${t('Run the comparison', '自己复现实验')}</h2>
  <p>${t('The', '这份')} <a href="${repo}/tree/main/examples/capture">Playwright ${t('test', '测试')}</a> ${t('captured the six screens above. Download the editor project and run these commands in a', '记录了上方的六个画面。下载项目文件后，在')} <a href="${repo}/blob/main/docs/cli.md#first-run">${t('Framecrumb checkout', '完成安装的项目目录')}</a>${t('. Use a fresh directory for outputs.', ' 中执行以下命令。请用未占用的输出路径。')}</p>
  <div class="files"><a href="${source}" download>export${suffix}.crumb ↓</a><a href="${repo}/blob/main/docs/cli.md#use-one-svg-for-the-demo-and-its-screenshots">${t('CLI instructions', '命令行说明')}</a></div>
  <pre><code>${command} --zoom -o demo${suffix}.svg -o demo${suffix}.gif
${command} --zoom --max-gif-mb 3 -o export${suffix}.gif
${command} --zoom --max-gif-mb 1 -o limit-1mb${suffix}.gif
${command} -o cuts${suffix}.svg -o cuts${suffix}.gif</code></pre>
  <p class="small">${t('Each SVG contains every step, even when you link to just one. Redact private information on all affected screens before exporting.', '每个 SVG 都包含所有步骤，即使只引用其中一张截图也是如此。请在导出前遮挡每一步中的敏感信息。')}</p>
</section>
</main>
<footer><a href="${repo}">${t('Star Framecrumb on GitHub', '在 GitHub 收藏 Framecrumb')} ↗</a><a href="../playwright/${other}">${t('Playwright to README', '从 Playwright 制作 README')}</a><a href="../zoom/${other}">${t('Zoom to a change', '放大画面变化')}</a><a href="../index.html?lang=${lang}">${t('Open editor', '打开编辑器')} ↗</a></footer>
${snippets.map((snippet) => `<template>${escape(snippet)}</template>`).join('')}
<script>${script}</script>
</body>
</html>
`
  )
}

export async function buildMotionLesson(page, out) {
  await mkdir(out, { recursive: true })
  const style = await lessonStyle('lesson.css', 'motion-lesson.css')
  for (const lang of ['en', 'zh']) {
    const folder = lang === 'zh' ? 'zh.html' : 'index.html'
    const data = await makeSamples(page, out, lang)
    await writeFile(join(out, folder), motionPage(data, style))
    await writeFile(
      join(out, lang === 'zh' ? 'results.zh.json' : 'results.json'),
      JSON.stringify(data, null, 2) + '\n',
    )
    await page.goto(pathToFileURL(join(out, folder)).href)
    const image = page.locator('#movie')
    await image.evaluate((img) => img.decode())
    assert.equal(await image.getAttribute('src'), data.samples[0].name)
    const buttons = page.locator('.switch button')
    assert.equal(await buttons.count(), 7)
    for (const index of [1, 4, 6, 0]) {
      await buttons.nth(index).click()
      await image.evaluate((img) => img.decode())
      assert.equal(await image.getAttribute('src'), data.samples[0].name + (index ? '#step-' + index : ''))
      assert.ok((await page.locator('#embed').inputValue()).includes(index ? '#step-' + index : '#still'))
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('.switch button').nth(1).and(page.locator('[aria-pressed=true]')).waitFor()
    await image.evaluate((img) => img.decode())
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.locator('a.cta').click()
    await page.getByRole('radio', { name: 'SVG' }).waitFor()
    assert.equal(await page.getByRole('radio', { name: 'SVG' }).isChecked(), true)
    assert.equal(await page.locator('.step-row').count(), 4)
    assert.equal(await page.locator('.gif-options select').first().inputValue(), '1600')
    await page.locator('.gif-test').click()
    await page.locator('.svg-preview img').evaluate((i) => i.decode())
    console.log(lang, 'six steps', data.samples.map((s) => s.width + 'px/' + s.bytes + 'B').join(' '))
  }
}
