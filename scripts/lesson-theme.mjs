import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
export async function lessonStyle(file) {
  const fontRoot = join(root, 'node_modules', '@fontsource-variable', 'inter')
  const font = (await readFile(join(fontRoot, 'files', 'inter-latin-wght-normal.woff2'))).toString('base64')
  const license = (await readFile(join(fontRoot, 'LICENSE'), 'utf8')).replaceAll('*/', '* /')
  const style =
    '/* ' +
    license +
    ' */\n@font-face{font-family:Inter;src:url(data:font/woff2;base64,' +
    font +
    ') format("woff2");font-weight:100 900;font-display:swap}\n' +
    (await readFile(join(root, 'src', file), 'utf8'))
  return style
}
export function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
