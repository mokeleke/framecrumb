import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { unzipSync, zipSync } from 'fflate'

const identity = (info) => String(info.dev) + '/' + String(info.ino)
const normalized = (path) => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path))

async function existing(path) {
  try {
    return await lstat(path, { bigint: true })
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

export async function readText(path, limit) {
  const info = await stat(path)
  if (!info.isFile() || info.size > limit) throw new Error('Expected a smaller text file at ' + path)
  const data = await readFile(path)
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
}

// Validate every target before publishing any artifacts. Temporary files live
// next to their destinations so replacements stay on the same filesystem.
export async function outputBatch(inputs, { check, force }) {
  const protectedFiles = new Set()
  const targets = new Set()
  const changes = []
  const staged = []
  for (const path of inputs) {
    const info = await stat(path, { bigint: true })
    if (!info.isFile()) throw new Error('Expected a local input file at ' + path)
    protectedFiles.add(identity(info))
  }
  async function verify(path) {
    const info = await existing(path)
    if (!info) return
    if (!info.isFile()) throw new Error('Refusing to replace a directory, link or special file at ' + path)
    if (protectedFiles.has(identity(info))) throw new Error('An output would overwrite an input at ' + path)
    if (!check && !force) throw new Error('Output already exists at ' + path + '. Use --force to replace it.')
    return info
  }
  async function add(path, data) {
    const key = normalized(path)
    if (targets.has(key)) throw new Error('Duplicate output at ' + path)
    targets.add(key)
    const info = await verify(path)
    if (check) {
      if (!info || Number(info.size) !== data.byteLength || !(await readFile(path)).equals(data))
        changes.push(path)
      return
    }
    await mkdir(dirname(path), { recursive: true })
    const tmp = join(dirname(path), '.framecrumb-' + randomUUID() + '.tmp')
    try {
      await writeFile(tmp, data, { flag: 'wx', mode: info ? Number(info.mode & 0o777n) : 0o600 })
      staged.push({ path, tmp, info })
    } catch (error) {
      if (error.code !== 'EEXIST') await unlink(tmp).catch(() => {})
      throw error
    }
  }
  async function ensureUnchanged({ path, info }) {
    const current = await existing(path)
    if (
      info
        ? !current ||
          identity(info) !== identity(current) ||
          current.mtimeNs !== info.mtimeNs ||
          current.size !== info.size
        : current
    )
      throw new Error('Output changed during rendering. Retry after checking ' + path)
  }
  async function commit() {
    if (changes.length) throw new Error('Missing or outdated output files\n' + changes.join('\n'))
    for (const item of staged) await ensureUnchanged(item)
    for (const item of staged) {
      if (item.info) {
        // On Windows a short-lived preview or indexer can lock a file.
        // Never remove the original or retry over a concurrent edit.
        for (let attempt = 0; ; attempt++) {
          try {
            await rename(item.tmp, item.path)
            break
          } catch (error) {
            if (
              process.platform !== 'win32' ||
              !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) ||
              attempt >= 3
            )
              throw error
            await delay(50 * 2 ** attempt)
            await ensureUnchanged(item)
          }
        }
        item.tmp = undefined
      } else {
        // Even a new file created by someone else during the run is protected.
        await copyFile(item.tmp, item.path, constants.COPYFILE_EXCL)
      }
    }
  }
  async function cleanup() {
    for (const { tmp } of staged) if (tmp) await unlink(tmp).catch(() => {})
  }
  return { verify, add, commit, cleanup }
}

function insertGuide(original, guide) {
  const start = '<!-- framecrumb:start -->'
  const end = '<!-- framecrumb:end -->'
  const a = original.indexOf(start),
    b = original.indexOf(end)
  const standalone = (position, marker) =>
    (position === 0 || original[position - 1] === '\n') &&
    (position + marker.length === original.length || /[\r\n]/.test(original[position + marker.length]))
  if (
    a < 0 ||
    b <= a ||
    a !== original.lastIndexOf(start) ||
    b !== original.lastIndexOf(end) ||
    !standalone(a, start) ||
    !standalone(b, end)
  )
    throw new Error('Use exactly one ordered pair of ' + start + ' and ' + end + ' in the Markdown file.')
  const newline = original.includes('\r\n') ? '\r\n' : '\n'
  // A section heading immediately before the markers already names this guide.
  // Keep the author's heading intact and nest the numbered steps beneath it.
  const previous = original.slice(0, a).trimEnd().split(/\r?\n/).at(-1)
  const section = /^ {0,3}(#{2,5})[ \t]+\S/.exec(previous)
  const content = section
    ? guide.replace(/^# [^\n]*\n+/, '').replace(/^## /gm, section[1] + '# ')
    : guide.replace(/^(#{1,2}) /gm, '#$1 ')
  const body = content.trimEnd().replace(/\n/g, newline)
  return (
    original.slice(0, a + start.length) + newline.repeat(2) + body + newline.repeat(2) + original.slice(b)
  )
}

// This ZIP is always created by the bundled exporter. User-supplied trace ZIPs
// go through the separate bounded reader inside the offline browser.
export function unpackMarkdown(archive, count) {
  const files = unzipSync(archive)
  const images = []
  for (let n = 1; n <= count; n++) {
    const name = 'step-' + String(n).padStart(2, '0') + '.png'
    const data = files['images/' + name]
    if (!data) throw new Error('Missing generated image ' + name)
    images.push({ name, data })
  }
  if (!files['README.md']) throw new Error('Missing generated Markdown.')
  return {
    images,
    text: new TextDecoder().decode(files['README.md']),
    // Keep --check stable across runs. ZIP headers otherwise contain the current time.
    zip: () => zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) }),
  }
}

export async function addMarkdown(batch, path, markdown, embed) {
  const folder = basename(path, extname(path)) + '.assets'
  const assetDir = join(dirname(path), folder)
  const dir = await existing(assetDir)
  if (dir && !dir.isDirectory()) throw new Error('Expected a normal assets directory at ' + assetDir)
  const url = encodeURIComponent(folder).replaceAll('(', '%28').replaceAll(')', '%29')
  let text = markdown.text.replace(
    /\]\(images\/(step-\d+\.png)\)$/gm,
    (_, file) => '](' + url + '/' + file + ')',
  )
  if (embed) text = insertGuide(await readText(path, 8 * 1024 * 1024), text)
  // An older, longer guide may have left extra screenshots in this folder.
  // Never assume ownership of them, even when --force is set.
  const current = new Set(markdown.images.map((image) => image.name))
  const leftovers = dir
    ? (await readdir(assetDir)).filter((name) => /^step-\d{2}\.png$/.test(name) && !current.has(name))
    : []
  for (const image of markdown.images) await batch.add(join(assetDir, image.name), image.data)
  await batch.add(path, Buffer.from(text))
  return leftovers.map((name) => join(assetDir, name))
}
