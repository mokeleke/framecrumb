import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lessonStyle } from './lesson-theme.mjs'

const repo = 'https://github.com/mokeleke/framecrumb'
const site = 'https://mokeleke.github.io/framecrumb/pull-request/'
const root = fileURLToPath(new URL('../', import.meta.url))

// Use the actual exported checklist pair, controls and CSS. This template is
// built only from the two public PNG fixtures. No visitor files enter the site.
function preview(doc, fallback) {
  assert.doesNotMatch(doc, /<script\b|<link\b|src="https?:/i)
  const css = doc.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  const card = doc.match(/<main>([\s\S]*?)<\/main>/)?.[1]
  assert.ok(css?.includes('html{'))
  assert.equal(card?.match(/<article /g)?.length, 1)
  assert.equal(card.match(/<img /g)?.length, 2)
  assert.equal(card.match(/type="radio"/g)?.length, 2)
  return `<div class="actual-report">
    <template shadowrootmode="open">
     <style>${css.replace('html{', ':host{display:block;')}
article{margin-bottom:0}</style>
     ${card}
    </template>
    <p>${fallback}</p>
   </div>`
}

export async function buildReviewLesson(out) {
  await mkdir(out, { recursive: true })
  for (const name of ['before.png', 'after.png', 'at-720px.html']) {
    await copyFile(join(root, 'examples/compare', name), join(out, name))
  }
  const css =
    (await lessonStyle('lesson.css')) + '\n' + (await readFile(join(root, 'src/review-lesson.css'), 'utf8'))
  for (const [lang, suffix, page] of [
    ['en', '', 'index.html'],
    ['zh', '.zh', 'zh.html'],
  ]) {
    const doc = await readFile(join(out, '..', 'examples', 'review' + suffix + '.html'), 'utf8')
    await writeFile(join(out, page), lesson(lang, suffix, css, doc))
  }
}

function lesson(lang, suffix, css, doc) {
  const t = (en, zh) => (lang === 'zh' ? zh : en)
  const here = t('', 'zh.html')
  const other = t('zh.html', 'index.html')
  const more = t('index.html', 'zh.html')
  const html = '../examples/review' + suffix + '.html'
  const png = '../examples/review' + suffix + '.png'
  const title = t(
    'Before and after screenshots for a GitHub pull request',
    '在 GitHub PR 中对照界面改动前后的截图',
  )
  const summary = t(
    'Compare two screenshots locally. Zoom to the same change on both sides, then share a PNG or a self-contained HTML report in a pull request.',
    '在本地对比两张截图，同步放大前后两版的变化区域，再将 PNG 或独立 HTML 报告用于代码审查。',
  )
  const bytes = Buffer.byteLength(doc).toLocaleString(t('en-US', 'zh-CN'))
  return `<!doctype html>
<html lang="${t('en', 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; font-src data:; img-src 'self' data: file:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${title} · Framecrumb</title>
<meta name="description" content="${summary}">
<link rel="canonical" href="${site}${here}">
<link rel="alternate" hreflang="en" href="${site}">
<link rel="alternate" hreflang="zh-CN" href="${site}zh.html">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${summary}">
<meta property="og:type" content="article">
<meta property="og:url" content="${site}${here}">
<meta property="og:image" content="https://mokeleke.github.io/framecrumb/examples/review${suffix}.png">
<meta property="og:image:alt" content="${t('The new checklist has an Add task button and a Due today label.', '更新后的清单多了 Add task 按钮和 Due today 标签。')}">
<meta name="twitter:card" content="summary_large_image">
<style>${css}</style>
</head>
<body>
<header>
 <a class="brand" href="../index.html?lang=${lang}"><svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#f34d2f"/><path d="M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z" fill="#fff"/></svg>Framecrumb</a>
 <nav><a href="${other}" lang="${t('zh-CN', 'en')}">${t('中文', 'English')}</a><a href="${repo}">GitHub ↗</a></nav>
</header>
<main>
 <section class="lesson">
   <div class="pitch">
     <span class="kicker">${t('Pull request review', 'GitHub · 代码审查')}</span>
     <h1>${t('What changed <em>in this PR?</em>', '<em>这个 PR</em><br>改了哪里？')}</h1>
     <p>${t('Two things changed on this checklist. Select <strong>Zoom to changes</strong> to see the new button and due date at the same scale on both sides.', '清单里改了两处。选择「放大变化」，前后两张图会同时对准新增按钮和到期标签的位置。')}</p>
     <div class="launch">
       <a class="cta" href="../index.html?lang=${lang}&amp;demo=compare">${t('Compare screenshots', '对比我的截图')} <span aria-hidden="true">→</span></a>
       <a class="quiet" href="${html}">${t('Open full report', '打开完整报告')} ↗</a>
     </div>
     <p class="small">${t('Local comparison. No sign-in or upload.', '本地对比，无需登录或上传。')}</p>
   </div>
   <div class="showcase">
    ${preview(doc, t('Open the full report to try the controls.', '打开完整报告即可试用这些控件。'))}
    <div class="file-row">
     <a href="${html}" download="changes.html">HTML · ${bytes} ${t('bytes', '字节')} ↓</a>
     <a href="${png}" download="changes.png">${t('Save as PNG', '保存 PNG')} ↓</a>
    </div>
   </div>
 </section>
 <article>
   <h2>${t('Give a reviewer the before and after', '把界面变化交给审查者核对')}</h2>
   <div class="steps">
    <section><b>01</b><h3>${t('Take the same shot twice', '截取同一处界面')}</h3><p>${t('Use the same window size, data and scroll position in both versions. Check the old screenshot for private fields too.', '用相同的窗口大小、示例数据和滚动位置截取前后两版。旧截图里的敏感信息也要检查。')}</p></section>
    <section><b>02</b><h3>${t('Check the outlines', '核对变化区域')}</h3><p>${t('Drop the original on the left and the revision on the right. Open the preview, switch off the outlines and inspect the text.', '左边放旧图，右边放新图。预览后可以关闭高亮，查看下面的文字。')}</p></section>
    <section><b>03</b><h3>${t('Choose a format', '选择分享格式')}</h3><p>${t('Attach a PNG to a PR description or send the complete HTML file to a reviewer. The HTML includes both images and works without scripts.', 'PR 描述里可以附 PNG，也能将完整 HTML 文件交给审查者。两张图都在文件里，关闭脚本也能查看。')}</p></section>
   </div>
   <h2>${t('Reproduce this report locally', '在本机重现这份报告')}</h2>
   <p>${t('Download the two original screenshots. After', '下载两张原始截图。按说明')} <a href="${repo}/blob/main/docs/install-cli.md">${t('installing the CLI and Chromium', '安装命令行工具和 Chromium')}</a>${t(', run the command from the folder containing both images.', '，再到截图所在目录运行命令。')}</p>
   <div class="files">
    <a href="before.png" download>before.png ↓</a>
    <a href="after.png" download>after.png ↓</a>
    <a href="${repo}/tree/main/examples/compare">${t('View source images', '查看原图来源')} ↗</a>
   </div>
   <pre><code>npm exec --offline -- framecrumb after.png --before before.png --title "${t('Launch checklist', '发布清单')}" --locale ${lang} --report changes.html --report changes.png</code></pre>
   <p class="small">${t('Small differences in fonts or image dimensions can change the result. A visual comparison still needs human review.', '字体和图片尺寸差异会影响结果。变化区域只供参考，仍需人工判断。')}</p>
   <section class="native">
    <span class="kicker">GitHub · Pull Request Artifacts</span>
    <h2>${t('Keep the report with the PR', '让报告跟随这次代码改动')}</h2>
    <p>${t('We used this workflow for', '我们在')} <a href="${repo}/pull/1">PR #1</a>${t('. At a 720 px viewport the outline around “Due today” grew from 47 × 17 to 118 × 42 CSS pixels. ', ' 中用这套方法核对了放大效果。窗口宽 720 像素时，“Due today” 外框从 47 × 17 放大到 118 × 42 个 CSS 像素。')}<a href="at-720px.html">${t('Open the exact PR report without signing in', '免登录查看当时附到 PR 上的英文报告')} ↗</a></p>
    <p>${t('If you have access to', '如果你能使用')} <a href="https://docs.github.com/en/pull-requests/reference/pull-request-artifacts">${t('GitHub’s public preview', 'GitHub 的公开预览功能')}</a>${t(', you can publish the reviewed HTML as a pull request artifact. Check the PR, commit and both screenshots first. People with access to the PR may see the report.', '，可将核对过的 HTML 作为报告附到 PR 上。请先确认目标 PR、提交版本和两张截图。有权查看 PR 的人可能会看到这份报告。')}</p>
    <a class="instructions" href="${repo}/blob/main/docs/pr-artifacts.md">${t('Read the publishing steps', '查看发布前的检查项和命令')} →</a>
    <p class="small">${t('Framecrumb creates local files. Publishing is a separate action. If your viewer cannot display the embedded controls, use the PNG or open the HTML locally.', 'Framecrumb 只生成本地文件，发布需要单独操作。如果预览中无法使用控件，可以改用 PNG，或在本地打开 HTML。')}</p>
   </section>
 </article>
</main>
<footer><a href="../zoom/${more}">${t('Animate the change', '动图展示改动')}</a><a href="../playwright/${more}">${t('Playwright test to README GIF', '用 Playwright 制作演示动图')}</a><a href="../bug-report/${more}">${t('Report a fleeting bug', '记录短暂故障')}</a><a href="${repo}/blob/main/docs/review.md">${t('Comparison limits and privacy', '对比限制与隐私')} ↗</a></footer>
</body>
</html>`
}
