import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { lessonStyle, recordingHead } from './lesson-theme.mjs'

const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/zoom/'

// The live controls produce the files. Decode the downloaded bytes
// independently to extract a still and verify the duration and loop.
async function takeGif(page, out, stem, t, shots) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button(t('Preview GIF', '预览 GIF')).click()
  const image = page.locator('.gif-preview img')
  await image.waitFor()
  await page
    .locator('.gif-tip')
    .filter({ hasText: t(/^Zoomed in on /, /^已放大 [1-9]/) })
    .waitFor()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(t('Download GIF', '下载 GIF')).click(),
  ])
  const gif = stem + '.gif',
    still = stem + '.png'
  await download.saveAs(join(out, gif))
  const data = await readFile(join(out, gif))
  const proof = await image.evaluate(async (img, encoded) => {
    const raw = Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0))
    await img.decode()
    if (img.naturalWidth !== 800) throw Error('Unexpected preview dimensions')
    const decoder = new ImageDecoder({ type: 'image/gif', data: raw })
    await decoder.tracks.ready
    const { frameCount, repetitionCount } = decoder.tracks.selectedTrack
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d')
    let duration = 0
    for (let i = 0; i < frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      duration += image.duration / 1000
      if (i === 0) {
        canvas.width = image.displayWidth
        canvas.height = image.displayHeight
        ctx.drawImage(img, 0, 0)
        const first = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        ctx.drawImage(image, 0, 0)
        const saved = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        if (first.some((v, j) => v !== saved[j]))
          throw Error('Preview and download have different first frames.')
      }
      if (i === Math.floor(frameCount / 2)) {
        canvas.width = image.displayWidth
        canvas.height = image.displayHeight
        ctx.drawImage(image, 0, 0)
      }
      image.close()
    }
    decoder.close()
    return {
      duration,
      frameCount,
      loop: repetitionCount === Infinity,
      width: canvas.width,
      height: canvas.height,
      poster: canvas.toDataURL().split(',')[1],
    }
  }, data.toString('base64'))
  assert.ok(proof.frameCount > shots + 6 && proof.loop && proof.width === 800)
  assert.equal(proof.duration, 1600 * shots)
  assert.ok(data.length <= 5_000_000)
  await writeFile(join(out, still), Buffer.from(proof.poster, 'base64'))
  await button(t('Back to report', '返回报告')).click()
  return {
    gif,
    still,
    width: proof.width,
    height: proof.height,
    seconds: proof.duration / 1000,
    kb: Math.round(data.length / 1000),
  }
}

export async function buildZoomLesson(page, app, out) {
  await mkdir(out, { recursive: true })
  const style = await lessonStyle('lesson-layout.css', 'zoom-lesson.css')
  const samples = pathToFileURL(app).href
  for (const lang of ['en', 'zh']) {
    const t = (en, zh) => (lang === 'en' ? en : zh)
    const suffix = t('', '.zh')
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.goto(samples + '?lang=' + lang + '&demo=flash')
    await button(t('Scan for flashes', '自动查找闪烁')).click()
    await page.locator('.flash-matches button').filter({ hasText: '00:03.' }).click()
    const frames = page.locator('.report-select button')
    await frames.nth(2).waitFor()
    const time = (await frames.nth(1).innerText()).match(/00:03\.\d{3}/)?.[0]
    assert.ok(time)
    await page.locator('.report-fields input').first().fill(t('Message status', '消息发送状态'))
    await page.locator('.report-paper img').waitFor()
    const clip = await takeGif(page, out, 'status' + suffix, t, 3)
    await page.goto(samples + '?lang=' + lang + '&demo=compare')
    for (const [i, name] of ['before', 'after'].entries()) {
      await page
        .locator('.quick-side input')
        .nth(i)
        .setInputFiles(join(out, '../pull-request', name + '.png'))
      await page.locator('.quick-side img').nth(i).waitFor()
    }
    await page.locator('.quick-title input').fill(t('Launch checklist', '上线清单'))
    await button(t('Preview report', '预览对照报告')).click()
    const pair = await takeGif(page, out, 'checklist' + suffix, t, 2)
    await writeFile(join(out, t('index.html', 'zh.html')), lesson(lang, t, style, clip, pair, time))
  }
}
function lesson(lang, t, style, clip, pair, time) {
  const title = t(
    'Auto-zoom a GIF from a screen recording or two screenshots',
    '把录屏或两张截图做成自动放大的 GIF',
  )
  const description = t(
    'Make a short GIF that zooms in on the same spot before and after a change. Try two examples in your browser with no upload or cursor data.',
    '把界面变化前后的同一位置放大，做成一张短动图。用两个实例在浏览器里试试，无需上传文件或记录鼠标轨迹。',
  )
  const alt = t(
    'A red Failed label beneath a message at ' + time + '.',
    time + ' 时，消息下方出现了红色的 Failed 标签。',
  )
  const app = '../index.html?lang=' + lang + '&amp;demo='
  const player = (info, stillAlt, action, downloadLabel) => `
    <figure>
      <details class="player">
        <summary>
          <img class="still" width="${info.width}" height="${info.height}" alt="${stillAlt}" src="${info.still}">
          <span class="control">
            <span class="play"><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 2 16 9 4 16Z" fill="currentColor"/></svg>${t('Play GIF', '播放动图')}</span>
            <span class="stop"><svg viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="3" width="12" height="12" fill="currentColor"/></svg>${t('Show still', '显示静帧')}</span>
            <span class="duration">${info.seconds} ${t('s · loop', '秒 · 循环')}</span>
          </span>
        </summary>
        <img class="movie" loading="lazy" width="${info.width}" height="${info.height}" alt="${action}" src="${info.gif}">
      </details>
      <figcaption><span>${info.width} × ${info.height} · ${info.kb} kB</span><a href="${info.gif}" aria-label="${downloadLabel}" download>${t('Download GIF', '下载 GIF')} ↓</a></figcaption>
    </figure>`
  return (
    recordingHead({
      lang,
      style,
      site,
      repo,
      title,
      description,
      png: clip.still,
      width: clip.width,
      height: clip.height,
      alt,
    }) +
    `
<main>
  <section class="scene">
    <div>
      <p class="label">01&nbsp; / &nbsp;${t('Screen recording → GIF', '录屏 → GIF')}</p>
      <h1>${t('Zoom in on <em>what changed.</em>', '自动放大<em>变化的地方。</em>')}</h1>
      <p class="lead">${t('A message flashed “Failed” and went back to “Sent”. Watch the same spot across three frames, even with no cursor data.', '消息明明显示已发送，却闪过一次 Failed。把变化前、中、后的同一处放大，无需鼠标轨迹。')}</p>
      <div class="actions"><a class="cta" href="${app}flash">${t('Try this recording', '试用这段录屏')} →</a><a download href="../find-flash/inbox.webm">${t('Source WebM', '原始 WebM')} ↓</a></div>
      <p class="recipe">${t('Choose <strong>Scan for flashes</strong>, select the match near 3.1 seconds and choose <strong>Preview GIF</strong>.', '点<strong>自动查找闪烁</strong>，选 3.1 秒附近的结果，再点<strong>预览 GIF</strong>。')}</p>
    </div>
    ${player(clip, alt, t('The status zooms into view, changes from Sent to Failed, then returns to Sent.', '放大发送状态，看它从 Sent 变为 Failed 又恢复为 Sent。'), t('Download the message status GIF', '下载消息发送状态 GIF'))}
  </section>
  <section class="scene">
    <div>
      <p class="label">02&nbsp; / &nbsp;${t('Two screenshots → GIF', '两张截图 → GIF')}</p>
      <h2>${t('Show a small change in a big screen.', '让小改动一眼可见。')}</h2>
      <p class="lead">${t('Two screenshots share a single close-up. Watch the right side of the checklist for a new button and a due date.', '前后两张截图共用同一个放大区域。看清单右侧多出来的按钮和截止日期。')}</p>
      <div class="actions"><a class="cta" href="${app}compare">${t('Compare screens', '对比截图')} →</a><a download href="../pull-request/before.png">${t('Before', '改动前')} ↓</a><a download href="../pull-request/after.png">${t('After', '改动后')} ↓</a></div>
      <p class="recipe">${t('Download both screenshots, add them in order, then choose <strong>Preview report</strong> → <strong>Preview GIF</strong>.', '下载两张截图，依次放入左右两侧，点<strong>预览对照报告</strong> → <strong>预览 GIF</strong>。')}</p>
    </div>
    ${player(pair, t('The checklist with Add task and Due today on the right.', '清单右侧有 Add task 按钮及 Due today 标签。'), t('The right side of a checklist gains an Add task button and a Due today label.', '清单右侧新增 Add task 按钮和 Due today 标签。'), t('Download the checklist GIF', '下载上线清单 GIF'))}
  </section>
  <section class="notes">
    <div>
      <h2>${t('What the GIF shows', '动图里有什么')}</h2>
      <p>${t('The browser compares visible pixels locally. It keeps a wide view when a change is too small or spread out. A close-up cannot tell you where someone clicked.', '浏览器在本机对比可见像素。变化太小或过于分散时会保留全景。放大区域无法证明用户点过哪里。')}</p>
      <p>${t('Each step gets 1.6 seconds here. Timestamps refer to the source recording. The GIF has no audio. Check every frame for private details before sharing.', '示例中每步占 1.6 秒，时间戳对应原录屏。动图没有声音。分享前请逐帧检查隐私信息。')}</p>
    </div>
    <div>
      <h2>${t('From the terminal', '用命令行生成')}</h2>
      <p><a href="${repo}/blob/main/docs/install-cli.md">${t('Install the CLI and Chromium', '安装命令行工具和 Chromium')}</a>${t(', then run these commands beside the source files above.', '，在上面下载的素材所在目录运行。')}</p>
      <pre><code>npm exec --offline -- framecrumb inbox.webm --find-flash --zoom-changes --max-gif-mb 1 -o status.gif</code></pre>
      <pre><code>npm exec --offline -- framecrumb before.png after.png --zoom-changes -o checklist.gif</code></pre>
    </div>
  </section>
</main>
<footer><a href="../find-flash/${t('', 'zh.html')}">${t('Find brief UI flashes', '查找界面闪烁')} →</a><a href="${repo}/blob/main/docs/reel.md">${t('GIF settings', '动图设置')} ↗</a></footer>
</body>
</html>
`
  )
}
