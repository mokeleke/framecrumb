import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
export async function lessonStyle(...files) {
  const fontRoot = join(root, 'node_modules', '@fontsource-variable', 'inter')
  const font = (await readFile(join(fontRoot, 'files', 'inter-latin-wght-normal.woff2'))).toString('base64')
  const license = (await readFile(join(fontRoot, 'LICENSE'), 'utf8')).replaceAll('*/', '* /')
  const style =
    '/* ' +
    license +
    ' */\n@font-face{font-family:Inter;src:url(data:font/woff2;base64,' +
    font +
    ') format("woff2");font-weight:100 900;font-display:swap}\n' +
    (await Promise.all(files.map((file) => readFile(join(root, 'src', file), 'utf8')))).join('\n')
  return style
}
export function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function recordingHead({
  lang,
  style,
  site,
  repo,
  title,
  description,
  png,
  width = 1664,
  height,
  alt,
  scriptHash,
}) {
  const t = (en, zh) => (lang === 'en' ? en : zh)
  return `<!doctype html>
<html lang="${t('en', 'zh-CN')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src 'self' file: data:; media-src 'self' file:; font-src data:; style-src 'unsafe-inline'${scriptHash ? "; script-src 'sha256-" + scriptHash + "'" : ''}">
<meta name="referrer" content="no-referrer">
<title>${title} · Framecrumb</title>
<meta name="description" content="${description}">
<meta property="og:type" content="article">
<meta property="og:title" content="${title} · Framecrumb">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${site}${t('', 'zh.html')}">
<meta property="og:image" content="${new URL(png, site).href}">
<meta property="og:image:width" content="${width}">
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
`
}
