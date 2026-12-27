import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { checkClips } from '../examples/first-frame/check.mjs'
import { lessonStyle, recordingHead } from './lesson-theme.mjs'

const repo = 'https://github.com/mokeleke/framecrumb'
const sources = repo + '/tree/main/examples/first-frame'
const site = 'https://mokeleke.github.io/framecrumb/playwright-video/'
const stamp = (frame) => (frame / 25).toFixed(3) + ' s'

export async function buildVideoLesson(page, out) {
  const clips = await checkClips(out)
  const css =
    (await lessonStyle('bug-report.css')) +
    '\n' +
    (await readFile(new URL('../src/video-lesson.css', import.meta.url), 'utf8'))
  const previous = page.viewportSize()
  try {
    // The social preview is a screenshot of the actual filmstrips.
    await page.setViewportSize({ width: 1664, height: 1060 })
    for (const lang of ['en', 'zh']) {
      const suffix = lang === 'en' ? '' : '.zh'
      const file = join(out, lang === 'en' ? 'index.html' : 'zh.html')
      const png = 'frames' + suffix + '.png'
      await writeFile(file, lesson(lang, css, clips, png, 900))
      await page.goto(pathToFileURL(file).href)
      await page.evaluate(() => document.fonts.ready)
      const frames = page.locator('.sequences img')
      assert.equal(await frames.count(), 6)
      assert.ok(
        await frames.evaluateAll((images) =>
          images.every((img) => img.naturalWidth === 800 && img.naturalHeight === 450),
        ),
      )
      const block = page.locator('.sequences')
      await block.evaluate((el) => {
        el.style.width = '1664px'
      })
      const box = await block.boundingBox()
      assert.equal(box.width, 1664)
      await block.screenshot({ path: join(out, png) })
      const bytes = await readFile(join(out, png))
      assert.equal(bytes.readUInt32BE(16), 1664)
      const height = bytes.readUInt32BE(20)
      await writeFile(file, lesson(lang, css, clips, png, height))
      await block.evaluate((el) => el.style.removeProperty('width'))
      await page.locator('#whole').check()
      const full = await frames.first().boundingBox()
      const view = await page.locator('.view').first().boundingBox()
      assert.ok(Math.abs(full.width - view.width) < 2)
    }
  } finally {
    if (previous) await page.setViewportSize(previous)
  }
}

function lesson(lang, style, clips, png, height) {
  const t = (en, zh) => (lang === 'en' ? en : zh)
  const file = t('index.html', 'zh.html')
  const title = t(
    'Did your Playwright video capture the first frame?',
    'Playwright 录屏拍到了操作前的画面吗？',
  )
  const description = t(
    'Two WebKit clips show the same badge for 240 ms. Step through six frames, download the videos and check what a passing test can leave out.',
    '两次 WebKit 录屏中，未读标记都出现了 240 毫秒。逐帧对比两次录屏，下载原片，检查自动化测试可能遗漏的画面。',
  )
  const alt = t(
    'The first recording goes from white to a badge. The second shows the same channel before the badge appears.',
    '第一段从白屏直接跳到有标记的画面，第二段先拍到了没有标记的频道。',
  )
  const rows = clips
    .map(({ name, badge }, i) => {
      const label = i ? 'B' : 'A'
      const note = i ? t('No badge at first', '起初没有标记') : t('Badge on arrival', '一开始就有标记')
      const labels = [
        i ? t('No badge', '还没有标记') : t('White frame', '白屏'),
        t('Badge visible', '标记出现'),
        t('Badge gone', '标记消失'),
      ]
      const cells = [badge[0] - 1, badge[0], badge[1]]
        .map((n, j) => {
          const link = name + '-' + n + '.png'
          const text = labels[j]
          return `<a class="cell" href="${link}" aria-label="${label} · ${stamp(n)} · ${text} · ${t('Open full frame', '查看完整画面')}">
      <div class="view"><img width="800" height="450" src="${link}" alt="${text}"></div>
      <span class="tick"><time datetime="PT${(n / 25).toFixed(3)}S">${stamp(n)}</time><span>${text}</span></span></a>`
        })
        .join('')
      return `<section class="strip"><h3><b>${label}</b>${note}</h3><div class="trio">${cells}</div></section>`
    })
    .join('')
  const films = clips
    .map(({ name, badge, chat, frames }, i) => {
      const label = (i ? 'B' : 'A') + ' · ' + name + '.webm'
      return `<figure class="source"><div class="bar"><span>${label}</span><a download href="${name}.webm" aria-label="${t('Download', '下载')} ${name}.webm">${t('Download', '下载')} ↓</a></div>
    <video muted controls playsinline preload="none" poster="${name}-${badge[0]}.png" src="${name}.webm" aria-label="${label} · ${t('silent chat recording', '无声聊天录屏')}"><a href="${name}.webm">${t('Open video', '打开录屏')}</a></video>
    <figcaption>${frames} ${t('frames', '帧')} · ${t('Chat first visible at', '首次看到聊天页')} ${stamp(chat)} · ${t('Badge from', '标记始于')} ${stamp(badge[0])}</figcaption></figure>`
    })
    .join('')
  return `${recordingHead({ lang, style, site, repo, title, description, png, height, alt })}
<main class="video-lesson">
  <div class="intro">
    <div class="eyebrow"><i></i>PLAYWRIGHT · WEBKIT · 25 FPS</div>
    <h1>${t('Did your video catch the <em>starting state?</em>', '录屏拍到了<em>操作前的画面吗？</em>')}</h1>
    <p>${t('After one click on Send, a yellow <strong>New</strong> badge flashed beside <strong>#design</strong> for 240 ms in both recordings. Which one shows that it wasn’t there before?', '点一次 Send，<strong>#design</strong> 旁边的黄色 <strong>New</strong> 标记一闪而过。两段录屏都拍到了这 240 毫秒。哪一段能看出标记之前并不存在？')}</p>
  </div>
  <fieldset class="films">
    <legend class="sr">${t('Frame view', '画面范围')}</legend>
    <div class="tools"><h2>${t('Compare the same three moments', '对比三个时间点')}</h2>
    <div class="mode"><label><input type="radio" name="area" id="close" checked>${t('Sidebar', '侧栏')}</label><label><input type="radio" name="area" id="whole">${t('Full frame', '完整画面')}</label></div></div>
    <div class="sequences">${rows}</div>
    <p class="hint">${t('The white frame is in the recording. Select any still to open the original 800 × 450 image.', '第一格的白屏来自录屏。点击任一画面即可查看 800 × 450 原图。')}</p>
  </fieldset>
  <section class="takeaway">
    <h2>${t('Why only B shows the change', '为什么只有 B 能看到变化的全过程')}</h2>
    <p>${t('In A, the first 69 frames are white. By the time the chat appears at 2.760 s, the badge is already there. In B, the chat is visible for <strong>28 frames (1.12 s)</strong> before the badge appears.', 'A 的前 69 帧是白屏。到 2.760 秒首次看见聊天页时，标记已经出现。B 在标记出现前拍到了 <strong>28 帧（1.12 秒）</strong>的正常侧栏。')}</p>
    <p>${t('Both tests observed the starting state on the page. For B we hovered over Send and paused before clicking. The recording can start showing the page later than the test sees it. A fixed delay won’t guarantee a complete video.', '两次测试在页面上都观察到了起始状态。录制 B 时，我们先把指针移到 Send 上，停顿后再点击。录屏显示页面的时间可能晚于测试看到页面的时间，固定等待也无法保证画面完整。')}</p>
  </section>
  <section class="downloads">
    <h2>${t('Check the recordings', '核对两段录屏')}</h2>
    <p>${t('Both start on white. Watch #design, then the status under the last message. It briefly reads Failed in both clips.', '两段都从白屏开始。先看 #design，再看最后一条消息下方的状态。两段中都能看到 Failed 一闪而过。')}</p>
    <p class="hint">${t('If the player won’t start, download the WebM and open it in a compatible player, or inspect the six images above.', '若播放器没有响应，可以下载 WebM 文件用本机播放器打开，或直接查看上方六张原图。')}</p>
    <div class="videos">${films}</div>
    <p class="hint">${t('Recorded on Windows with Playwright 1.65.2. We stripped container metadata and verified all 376 compressed frames and timestamps against the originals.', '使用 Windows 上的 Playwright 1.65.2 录制。仅移除容器元数据，376 帧的压缩数据和时间戳均与原片逐一核对。')} <a href="${sources}">${t('Reproduce the frame check', '复现逐帧检查')} ↗</a></p>
  </section>
  <section class="instructions">
    <div><h2>${t('Before clicking', '点击前留一张截图')}</h2>
    <p>${t('If you need proof of the starting state, assert it and save a separate screenshot before the action. Check the saved video as well.', '需要证明起始状态时，先在测试里检查画面，再单独保存一张截图。录完后也要检查视频。')}</p>
    <pre><code>await expect(send).toBeVisible()
await expect(badge).toBeHidden()
await page.screenshot({
  path: testInfo.outputPath('before.png')
})
await send.click()</code></pre>
    <a href="${sources}#what-we-recorded">${t('See the Playwright example', '查看 Playwright 示例代码')} ↗</a></div>
    <div><h2>${t('Already have a video?', '手上已经有录屏？')}</h2>
    <p>${t('Open a local video and choose <strong>Scan for flashes</strong>. Review the three stills around each candidate. A scanner can miss short changes and cannot recover a missing frame.', '选择一段本地录屏，点击<strong>自动查找闪烁</strong>，核对候选位置前、中、后三个画面。很短的变化可能漏检，原片缺少的画面也无法恢复。')}</p>
    <div class="actions"><a class="cta" href="../index.html?lang=${lang}&amp;demo=flash">${t('Open Framecrumb', '打开 Framecrumb')} <span aria-hidden="true">→</span></a>
    <a href="../find-flash/${file}">${t('Try a 5.7-second example', '试试 5.7 秒示例')}</a></div>
    <small>${t('No uploads. Check for private details before sharing.', '录屏无需上传。分享前请检查隐私信息。')}</small></div>
  </section>
</main>
<footer><a href="../playwright/${file}">${t('Playwright test to README GIF', '把测试做成 README 动图')}</a><a href="../bug-report/${file}">${t('Choose a time manually', '手动选择时间')}</a><a href="${repo}">GitHub ↗</a></footer>
</body></html>`
}
