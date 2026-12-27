import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { watch } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const portArg = process.argv.indexOf('--port')
const port = portArg === -1 ? 4265 : Number(process.argv[portArg + 1])
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webm': 'video/webm',
  '.vtt': 'text/vtt; charset=utf-8',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.xml': 'application/xml; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.zip': 'application/zip',
  '.crumb': 'application/octet-stream',
}

if (process.argv.includes('--watch')) {
  const { buildApp } = await import('./build.mjs')
  let timer
  await buildApp()
  watch(new URL('../src/', import.meta.url), { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(() => buildApp().catch(console.error), 120)
  })
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/health') return res.end('ok')
    const path = resolve(root, '.' + decodeURIComponent(url.pathname))
    if (path !== resolve(root) && !path.startsWith(resolve(root) + sep))
      throw new Error('Path outside project')
    const file = (await stat(path)).isDirectory() ? resolve(path, 'index.html') : path
    const data = await readFile(file)
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('File not found. Run npm run build first.')
  }
}).listen(port, '127.0.0.1', () => console.log(`Framecrumb at http://127.0.0.1:${port}/`))
