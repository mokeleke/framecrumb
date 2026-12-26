import type { Locale } from '../types'

export type Cue = { start: number; end: number; text: string }

// Use integer milliseconds so the same boundary in SRT and VTT compares identically.
function timestamp(value: string): number | undefined {
  const match = /^(?:(\d{1,6}):)?([0-5]\d):([0-5]\d)[.,](\d{1,3})$/.exec(value)
  if (!match) return
  return (
    ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 +
    Number(match[4].padEnd(3, '0'))
  )
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lrm: '',
  rlm: '',
}

function decodeEntities(text: string) {
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|lrm|rlm|#x[\da-f]{1,6}|#\d{1,7});/gi, (_, raw: string) => {
    const key = raw.toLowerCase()
    if (key[0] !== '#') return entities[key]
    const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ''
    return String.fromCodePoint(code)
  })
}

const cjkEnd =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}。！？、，：；」』）】》]$/u
const cjkStart = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}「『（【《]/u

export function separator(previous: string, next: string, pause = false) {
  if (
    !previous ||
    !next ||
    /^[.,;:!?)\]、，。？！：；」』）】》…’”]/u.test(next) ||
    /[(\[「『（【《‘“]$/u.test(previous)
  )
    return ''
  if (
    pause ||
    /[。！？!?…][’”"」』）】》]*$/u.test(previous) ||
    /\.[’”"]*$/u.test(previous) ||
    /^[-–—]\s/u.test(next)
  )
    return '\n'
  if (cjkEnd.test(previous) && cjkStart.test(next)) return ''
  return ' '
}

const reserved = /^(?:WEBVTT|NOTE|STYLE|REGION)(?:$|[\s:])/
const metadata =
  /^(?:X-TIMESTAMP-MAP|Kind|Language|Region|NOTE|STYLE|Authorization|Cookie|Set-Cookie|Password|Api[_-]?Key|Access[_-]?Token)\s*[:=]/i

// Process strings only. Never hand imported text to an HTML parser, <track> or a URL loader.
function visibleText(payload: string) {
  let unsafe = false
  const plain = decodeEntities(payload)
    .replace(/\{\\[^{}\n]*\}/g, '') // common SubRip positioning and formatting commands
    .replace(/<rt(?:\.[^>\s]+)*>[^<]*<\/rt>/gi, '')
    .replace(/<([^<>]*)>/g, (whole: string, tag: string) => {
      if (/^br\s*\/?$/i.test(tag)) return '\n'
      if (
        timestamp(tag) !== undefined ||
        /^\/?(?:b|i|u|s|strong|em|c|v|lang|ruby|font|span)(?:\.[^\s.<>]+)*(?:[ \t]+[^\n]*)?$/i.test(tag)
      )
        return ''
      if (!/^[a-z!/?]/i.test(tag)) return whole
      unsafe = true
      return ''
    })
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,
      '',
    )
  if (unsafe || /<[!/?a-z]|<\d{2}:/i.test(plain)) return ''
  let result = '',
    last = ''
  for (const raw of plain.split(/[\r\n]/)) {
    const line = raw.trim().replace(/[ \t\u00a0]+/g, ' ')
    if (!line || line === last) continue
    // Broken block separators must never promote a trailing metadata block to a caption.
    if (reserved.test(line) || metadata.test(line) || line.includes('-->')) break
    if (/^(?:\{|\[\s*(?:["'{\[]|\d+\s*,)|::cue\b)/.test(line)) return ''
    result += separator(last, line) + line
    last = line
  }
  return result
}

export function parseCaptions(text: string, locale: Locale) {
  const message = (en: string, zh: string) => (locale === 'zh' ? zh : en)
  if (text.length > 4 * 1024 * 1024)
    throw new Error(message('Use a subtitle file up to 4 MiB.', '请使用不超过 4 MiB 的字幕文件。'))
  if (text.includes('\0') || text.includes('\ufffd')) {
    throw new Error(
      message('Save the subtitles as UTF-8 text and try again.', '请把字幕保存为 UTF-8 文本后重试。'),
    )
  }
  const cues: Cue[] = []
  const normalized = text
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  const blocks = normalized.split(/\n[ \t]*\n+/)
  const vtt = /^WEBVTT(?:\s|$)/.test(normalized)
  if (
    vtt &&
    (/^WEBVTT[ \t]+(?:-[ \t]*)?(?:metadata|chapters)\b/i.test(normalized) ||
      /^[ \t]*Kind\s*:\s*(?:metadata|chapters)\b/im.test(blocks[0]))
  ) {
    throw new Error(message('Choose a subtitle or caption track.', '请选择对白字幕轨道。'))
  }
  for (const raw of blocks) {
    const block = raw.trim()
    const arrow = block.indexOf('-->')
    // A second timestamp in an undelimited block makes its payload ambiguous.
    if (arrow < 0 || block.lastIndexOf('-->') !== arrow) continue
    const position = block.lastIndexOf('\n', arrow) + 1
    const id = block.slice(0, position).trim()
    if (
      id.includes('\n') ||
      (reserved.test(id) && id !== 'WEBVTT') ||
      metadata.test(id) ||
      (!vtt && id && !/^\d+$/.test(id))
    )
      continue
    const endOfTiming = block.indexOf('\n', arrow)
    if (endOfTiming < 0) continue
    const start = timestamp(block.slice(position, arrow).trim())
    const end = timestamp(
      block
        .slice(arrow + 3, endOfTiming)
        .trim()
        .split(/[ \t]/, 1)[0],
    )
    if (start === undefined || end === undefined || end <= start) continue
    const value = visibleText(block.slice(endOfTiming + 1))
    if (!value) continue
    cues.push({ start, end, text: value })
    if (cues.length > 50_000)
      throw new Error(message('Split this subtitle file into smaller tracks.', '请将字幕分成较短的文件。'))
  }
  if (!cues.length)
    throw new Error(
      message('No readable SRT or WebVTT captions were found.', '未找到可读取的 SRT 或 WebVTT 字幕。'),
    )
  return cues.sort((a, b) => a.start - b.start)
}
