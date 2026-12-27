import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { escape, lessonStyle, recordingHead } from './lesson-theme.mjs'

const site = 'https://mokeleke.github.io/framecrumb/word/'
const repo = 'https://github.com/mokeleke/framecrumb'

// Build the preview from the handout itself. A separate copy of the text or
// pictures could drift away from what a visitor actually downloads.
function paragraphs(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('Invalid document XML')
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  return Array.from(doc.getElementsByTagNameNS(ns, 'p'), (p) => ({
    style: p.getElementsByTagNameNS(ns, 'pStyle')[0]?.getAttributeNS(ns, 'val'),
    text: Array.from(p.getElementsByTagNameNS(ns, 't'), (node) => node.textContent).join(''),
    picture: p
      .getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'blip')[0]
      ?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed'),
  }))
}

async function handout(page, app, out, lang, t) {
  const suffix = t('', '.zh')
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(pathToFileURL(app).href + '?lang=' + lang + '&demo=outline')
  const dialog = page.locator('.outline-dialog')
  const source = await dialog.locator('textarea').inputValue()
  const notes = await dialog.locator('.outline-new').allTextContents()
  assert.equal(notes.length, 4)
  await dialog.locator('.primary').click()
  await button(t('Export', '导出')).click()
  await page.locator('.export-option.docx').click()
  const [download] = await Promise.all([page.waitForEvent('download'), button(t('Download', '下载')).click()])
  assert.match(download.suggestedFilename(), /\.docx$/)
  const bytes = await readFile(await download.path())
  const file = 'checklist' + suffix + '.docx'
  await writeFile(join(out, file), bytes)
  const parts = unzipSync(bytes)
  const rows = await page.evaluate(paragraphs, strFromU8(parts['word/document.xml']))
  assert.equal(rows.length, 13)
  assert.equal(rows[0].style, 'Title')
  const steps = []
  for (const [i, note] of notes.entries()) {
    const [heading, copy, image] = rows.slice(i * 3 + 1, i * 3 + 4)
    assert.equal(heading.style, 'Heading1')
    assert.equal(copy.style, 'Instruction')
    assert.equal(copy.text, note)
    assert.equal(image.picture, 'image' + (i + 1))
    const name = 'step-0' + (i + 1) + '.png'
    const png = Buffer.from(parts['word/media/' + name])
    assert.equal(png.readUInt32BE(16), 800)
    assert.equal(png.readUInt32BE(20), 500)
    if (!suffix) await writeFile(join(out, name), png)
    else assert.deepEqual(png, await readFile(join(out, name)))
    steps.push({ name, heading: heading.text, note: copy.text })
  }
  return { source, steps, file, kb: Math.round(bytes.length / 1000) }
}

export async function buildWordLesson(page, app, out) {
  await mkdir(out, { recursive: true })
  const style = await lessonStyle('lesson-layout.css', 'word-lesson.css')
  for (const lang of ['en', 'zh']) {
    const t = (en, zh) => (lang === 'en' ? en : zh)
    const sample = await handout(page, app, out, lang, t)
    await writeFile(join(out, t('index.html', 'zh.html')), lesson(lang, t, style, sample))
  }
}

function lesson(lang, t, style, { source, steps, file, kb }) {
  const title = t('Turn screenshots into an editable Word guide', '把截图做成可编辑的 Word 操作手册')
  const description = t(
    'Match a checklist to screenshots, redact private details and download a Word document. Try a four-step example without uploading files.',
    '把已有操作清单配到截图上，遮挡隐私，下载可编辑的 Word 图文手册。用四张示例截图在浏览器里试做，无需上传文件。',
  )
  const descriptions = [
    t('A red 1 points to the Open tab on a task list.', '任务清单中，红色数字 1 指向 Open 标签。'),
    t(
      'A red 2 points to the box beside Record the walkthrough.',
      '数字 2 指向 Record the walkthrough 左侧的方框。',
    ),
    t('A red 3 points to the Done tab above two open tasks.', '数字 3 指向两个待办任务上方的 Done 标签。'),
    t(
      'Two completed tasks have green checks in the Done tab.',
      'Done 标签下有两项已完成的任务，两项都带有绿色对勾。',
    ),
  ]
  const label = t('Preview a step', '预览步骤')
  const trigger = '../index.html?lang=' + lang + '&amp;demo=outline'
  return (
    recordingHead({
      lang,
      style,
      site,
      repo,
      title,
      description,
      png: steps[0].name,
      width: 800,
      height: 500,
      alt: descriptions[0],
    }) +
    `
<main>
  <section class="scene">
    <div>
      <p class="label">${t('Screenshots to DOCX', '截图转 DOCX')}</p>
      <h1>${t('Turn screenshots into a <em>Word guide</em>', '把截图做成<em>Word 操作手册</em>')}</h1>
      <p class="lead">${t('Paste a checklist and match each line to a screen. Hand over a document your team can edit, with every image inside.', '粘贴已有的操作清单，逐行配上截图。导出一份可直接修改文字的 Word 文档，图片也都在里面。')}</p>
      <div class="actions">
        <a class="cta" href="${trigger}">${t('Try four steps', '试用四步示例')} →</a>
        <a href="${file}" download="${file}">${t('Download .docx', '下载 .docx')} (${kb} KB)</a>
      </div>
      <p class="recipe">${t('Works in your browser. No account, upload or Word installation required to create the file.', '直接在浏览器内制作，不用注册、上传文件或安装 Word。')}</p>
    </div>
    <figure class="preview">
      <fieldset>
        <legend>${label}</legend>
        <div class="pager">
          <strong aria-hidden="true">${label}</strong>
          ${steps.map((_, i) => `<label><input type="radio" name="step" id="step${i + 1}" aria-label="${t('Step ' + (i + 1), '第 ' + (i + 1) + ' 步')}" ${i === 0 ? 'checked' : ''}><span>${i + 1}</span></label>`).join('\n')}
        </div>
        ${steps
          .map(
            ({ heading, note, name }, i) => `<article>
          <h2>${escape(heading)}</h2>
          <p>${escape(note)}</p>
          <img src="${name}" width="800" height="500" alt="${descriptions[i]}">
        </article>`,
          )
          .join('\n')}
      </fieldset>
      <figcaption>${t('Text and images extracted from the download. Page layout may vary.', '文字和图片均取自下载文件，分页以实际打开为准。')}</figcaption>
    </figure>
  </section>

  <section class="notes">
    <div>
      <h2>${t('Start with the text you have', '有现成清单就能开始')}</h2>
      <p>${t('This is the list in the example. A checked box counts as a step too. You can also paste numbered lines or plain text.', '示例用的是下面的清单。也可以粘贴普通文本、编号列表或 Markdown 任务列表，打勾的行也会保留。')}</p>
      <pre class="source">${escape(source)}</pre>
    </div>
    <div>
      <h2>${t('Make your own handout', '做一份自己的图文手册')}</h2>
      <ol class="steps">
        <li>${t('<a href="../index.html?lang=en">Open the editor</a> and choose several screenshots. You can also start with a recording and review the frames.', '<a href="../index.html?lang=zh">打开编辑器</a>，选中多张截图。也可以导入一段录屏，先挑好要用的画面。')}</li>
        <li>${t('Choose <strong>Paste a list</strong> beside the instructions. Check the preview and apply the text. Steps with existing notes start unchecked.', '点击说明旁的<strong>粘贴清单</strong>，核对预览后应用。默认跳过已有说明的步骤。')}</li>
        <li>${t('Cover private details with <strong>Redact</strong>. Check every image and the text before sharing.', '用<strong>遮挡</strong>盖住敏感区域。分享前请逐一检查所有画面和文字。')}</li>
        <li>${t('Choose <strong>Export → Word document → Download</strong>. Edit the headings and instructions in your word processor.', '选择<strong>导出 → Word 文档 → 下载</strong>。在文档编辑器里可以继续修改标题和说明。')}</li>
      </ol>
      <p>${t('To change annotations later, save a <strong>.crumb</strong> project too. The Word file has the marks baked into each picture.', '标记已经画进 Word 文档里的图片。如果想日后调整标记，请同时另存一份 <strong>.crumb</strong> 项目。')}</p>
    </div>
  </section>
</main>
<footer><a href="../learn/${t('', 'zh.html')}">${t('Turn a recording into a guide', '录屏转分步教程')} →</a><a href="${repo}/tree/main/examples/outline">${t('Source checklist and CLI commands', '清单源文件与命令行用法')} ↗</a></footer>
</body></html>`
  )
}
