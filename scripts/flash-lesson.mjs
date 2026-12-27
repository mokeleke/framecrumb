import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { lessonStyle, recordingHead } from './lesson-theme.mjs'

const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/find-flash/'
const video = new URL('../examples/flash/inbox.webm', import.meta.url)

// Both answers come from the built app. Do not substitute a screenshot
// of the original page for evidence extracted from the compressed video.
export async function buildFlashLesson(page, app, out) {
  await mkdir(out, { recursive: true })
  await copyFile(video, join(out, 'inbox.webm'))
  const style =
    (await lessonStyle('bug-report.css')) +
    '\n' +
    (await readFile(new URL('../src/flash-lesson.css', import.meta.url), 'utf8'))
  for (const lang of ['en', 'zh']) {
    const t = (en, zh) => (lang === 'en' ? en : zh)
    const suffix = t('', '.zh')
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.goto(pathToFileURL(app).href + '?lang=' + lang + '&demo=flash')
    const scan = button(t('Scan for flashes', '自动查找闪烁'))
    await page.locator('.moment-scan button:enabled').waitFor()
    if (lang === 'en') {
      const poster = await page.locator('.moment-body video').evaluate((v) => {
        if (
          v.videoWidth !== 1024 ||
          v.videoHeight !== 640 ||
          Math.abs(v.duration - 5.7) > 0.01 ||
          v.readyState < 2
        )
          throw Error('Check the source recording.')
        const canvas = document.createElement('canvas')
        canvas.width = v.videoWidth
        canvas.height = v.videoHeight
        canvas.getContext('2d').drawImage(v, 0, 0)
        return canvas.toDataURL().split(',')[1]
      })
      await writeFile(join(out, 'poster.png'), Buffer.from(poster, 'base64'))
    }
    await scan.click()
    const options = page.locator('.flash-matches button')
    await options.first().waitFor()
    assert.equal(await options.count(), 2)
    const cases = [
      {
        key: 'badge',
        second: '00:01.',
        title: t('A badge flashes in another channel', '另一个频道闪出未读标记'),
        detail: t(
          'The message stays in #launch. A yellow New badge appears beside #design and disappears again.',
          '消息留在 #launch 频道。#design 旁短暂出现黄色的 New 标记，随后消失。',
        ),
        alt: t(
          'Three views of the same sidebar. Only the middle frame shows the yellow New badge.',
          '同一侧栏的三个画面，只有中间一帧有黄色 New 标记。',
        ),
      },
      {
        key: 'status',
        second: '00:03.',
        title: t('Sent changes to Failed and back', '发送状态短暂显示 Failed'),
        detail: t(
          'The message stays on screen while its status changes from Sent to Failed and back to Sent. The pictures cannot tell us what happened on a server.',
          '消息一直在，下面的状态从 Sent 变为 Failed，随即恢复为 Sent。仅凭画面无法判断服务器是否收到了消息。',
        ),
        alt: t(
          'The same message across three frames with the status enlarged below. Green Sent, red Failed, then green Sent again.',
          '同一条消息下方的状态依次是绿色 Sent、红色 Failed 和绿色 Sent。下排同步放大状态标签。',
        ),
      },
    ]
    for (const item of cases) {
      const choice = options.filter({ hasText: item.second })
      item.time = (await choice.innerText()).trim()
      assert.match(item.time, /^00:0[13]\.\d{3}$/)
      await choice.click()
      const frames = page.locator('.report-select button')
      await frames.nth(1).waitFor()
      assert.equal(await frames.count(), 3)
      assert.ok((await frames.nth(1).innerText()).includes(item.time))
      await page.locator('.report-fields input').first().fill(item.title)
      const [download] = await Promise.all([page.waitForEvent('download'), button('PNG').click()])
      item.png = item.key + suffix + '.png'
      await download.saveAs(join(out, item.png))
      const bytes = await readFile(join(out, item.png))
      assert.equal(bytes.readUInt32BE(0), 0x89504e47)
      assert.equal(bytes.readUInt32BE(16), 1664)
      item.height = bytes.readUInt32BE(20)
      assert.ok(item.height > 650, 'Missing enlarged area')
      await button(t('Adjust time', '调整时间')).click()
    }
    const file = t('index.html', 'zh.html')
    const paste = 'paste' + suffix + '.gif'
    await copyFile(new URL('../docs/assets/' + paste, import.meta.url), join(out, paste))
    await writeFile(join(out, file), lesson(lang, t, style, cases, paste))
  }
}

function lesson(lang, t, style, cases, paste) {
  const title = t(
    'Find a brief UI flash in a screen recording without a timestamp',
    '不知道第几秒，怎么找出录屏里一闪而过的界面变化？',
  )
  const description = t(
    'A 5.7-second challenge. Spot the two changes or find them locally in Framecrumb. Download the WebM, zoom into the three-frame reports and repeat with your own video.',
    '在 5.7 秒的聊天录屏中找出两处短暂变化。下载原片、放大三帧对照图，也可以在浏览器里扫描自己的录屏，无需上传。',
  )
  const { png, height, alt } = cases[1]
  const file = t('index.html', 'zh.html')
  const editor = '../index.html?lang=' + lang + '&amp;demo=flash'
  const reports = cases
    .map(
      (item, i) => `
   <article class="answer">
    <div class="bar">
      <h3><span>0${i + 1}</span> ${item.title}</h3>
      <a href="${item.png}" download>PNG ↓</a>
    </div>
    <p><time>${item.time}</time> ${item.detail}</p>
    <a class="print" href="${item.png}"><img src="${item.png}" width="1664" height="${item.height}" alt="${item.alt}"></a>
   </article>`,
    )
    .join('')
  return `${recordingHead({ lang, style, site, repo, title, description, png, height, alt })}<main class="flash-lesson">
  <div class="hero">
    <div class="pitch">
      <div class="eyebrow"><i></i> ${t('5.7 seconds · Find the bug', '5.7 秒 · 录屏找错')}</div>
      <h1>${t('One message. <em>Two flashes.</em>', '发一条消息，<em>两处一闪而过的变化</em>')}</h1>
      <p>${t('Play this chat recording once. Can you spot both things that change and then go back? Open the clip in Framecrumb to find them without scrubbing.', '播放一次这段聊天录屏。你能看出哪两处短暂变化后又复原了吗？在 Framecrumb 里打开同一段录屏，不用来回拖动进度条就能找。')}</p>
      <div class="actions"><a class="cta" href="${editor}">${t('Open this clip', '打开这段录屏')} <span aria-hidden="true">→</span></a><a href="#answers">${t('Check my answers', '核对答案')} ↓</a></div>
      <small>${t('Choose “Scan for flashes” in the editor. No sign-up or upload.', '打开后点“自动查找闪烁”。本机处理，无需注册或上传。')}</small>
    </div>
    <figure class="source">
      <div class="bar"><span>${t('Original recording', '原始录屏')}</span><a href="inbox.webm" download>WebM ↓</a></div>
      <video controls playsinline muted preload="metadata" poster="poster.png" src="inbox.webm" aria-label="${t('Sending one chat message', '发送一条聊天消息')}" aria-describedby="scene"></video>
      <figcaption id="scene">${t('A staged chat with one click on Send. Both visual glitches are intentional. The text and stills below describe the whole clip.', '本地模拟的聊天页面，只有一次发送操作。两处异常是特意设计的，下面有文字说明和静态对照图。')}</figcaption>
    </figure>
  </div>
  <section class="result" id="answers">
    <h2>${t('Did you catch both?', '你发现了几处？')}</h2>
    <p>${t('Framecrumb selected the pictures. We added the titles. The times mark samples, not the exact length of a glitch.', 'Framecrumb 选出画面，我们补上标题。时间表示采样位置，无法精确测量闪动持续了多久。')}</p>
    ${reports}
    <details id="paste">
      <summary>${t('Watch the scan and paste in 8.7 seconds', '用 8.7 秒看完从扫描到粘贴的过程')}</summary>
      <p>${t('This Playwright test uses the same clip. It copies the PNG, pastes it into a local draft and checks every pixel against the download. Nothing is sent.', '这次 Playwright 测试用的就是上面的录屏。它复制 PNG，粘贴到本地草稿，再逐像素对比下载的图片。草稿没有发出。')} <a href="${repo}/blob/main/examples/flash/paste.mjs">${t('Read the test', '查看测试代码')} ↗</a></p>
      <img loading="lazy" src="${paste}" width="960" height="784" alt="${t('Scan for flashes, choose the result near 3.1 seconds, enlarge the frames and copy the image of the delivery status into a local draft.', '扫描闪烁，选择 3.1 秒附近的结果，放大核对发送状态，将图片复制并粘贴到本地草稿。')}">
    </details>
    <a href="${repo}/tree/main/examples/flash">${t('See how we recorded this example', '查看示例页面和录制代码')} ↗</a>
  </section>
  <section class="instructions">
    <div>
      <h2>${t('Try your own recording', '试试自己的录屏')}</h2>
      <ol>
        <li><a href="${editor}">${t('Open the editor', '打开编辑器')}</a>${t(' and choose a short local recording that your browser can play.', '，选择一段浏览器可以播放的本地录屏。')}</li>
        <li>${t('Select <strong>Scan for flashes</strong>. If several times appear, use the red dots to locate the area and choose one to review.', '点<strong>自动查找闪烁</strong>。如果列出多个时间，参考红点标出的大致位置，选择一处核对。')}</li>
        <li>${t('Use <strong>Edit &amp; redact</strong> to cover private details. Check all three frames, then choose <strong>Copy image</strong> and paste it into your report. You can also download the PNG.', '用<strong>编辑和遮挡</strong>盖住隐私信息。核对全部三个画面，点<strong>复制图片</strong>并粘贴到报告里，也可以下载 PNG。')}</li>
      </ol>
      <p>${t('When recording, pause briefly before the action and after the screen settles. The scanner needs both views. It can pick up ordinary animations or miss tiny, fast changes.', '录屏时，操作前停一会儿，画面恢复后再多录一会儿，让扫描器能对照前后画面。正常动画可能被选中，太小或过快的变化也可能漏掉。')} <a href="../bug-report/${file}">${t('Choose a time manually', '手动选时间')} →</a></p>
    </div>
    <div>
      <h2>${t('From the terminal', '用命令行找闪烁')}</h2>
      <p><a href="${repo}/blob/main/docs/install-cli.md">${t('Install the CLI and Chromium', '安装命令行工具和 Chromium')}</a>${t(', then run this beside the ', '，再到')}<a href="inbox.webm" download>${t('sample video', '示例录屏')}</a>${t('.', '所在的目录运行。')}</p>
      <pre><code>npm exec --offline -- framecrumb inbox.webm --find-flash --strip frames.png --write-config times.json</code></pre>
      <p>${t('The first result is the highest-ranked one. Add <code>--flash-index 2</code> and choose fresh filenames to inspect the other. Keep the JSON to reproduce the same samples.', '默认导出排名第一的候选。加上 <code>--flash-index 2</code> 并更换输出文件名，可以查看另一处。保留 JSON 文件就能复现这次取帧。')}</p>
      <a href="${repo}/blob/main/docs/bug-reports.md">${t('Commands and limits', '命令参数与限制')} ↗</a>
    </div>
  </section>
</main>
<footer><a href="../zoom/${file}">${t('Turn the flash into a GIF', '把闪烁做成动图')}</a><a href="../playwright-video/${file}">${t('When a video misses the starting state', '录屏漏掉了操作前的画面？')}</a><a href="../learn/${file}">${t('Make a guide from a recording', '用录屏制作指南')}</a><a href="../pull-request/${file}">${t('Compare two screenshots', '对比两张截图')}</a><a href="${repo}">GitHub ↗</a></footer>
</body></html>`
}
