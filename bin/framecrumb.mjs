#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { withRenderer } from '../src/cli/renderer.mjs'

const installed = typeof FRAMECRUMB_RELEASE !== 'undefined'
const command = installed ? 'framecrumb' : 'node bin/framecrumb.mjs'
const help = [
  'Framecrumb · Turn a recording, Playwright trace or screenshots into a guide.',
  '',
  '  ' + command + ' INPUT... -o guide.html [-o guide.gif]',
  '  ' + command + ' trace.zip --write-config guide.json',
  '  ' + command + ' trace.zip --config guide.json --embed README.md --force',
  '',
  'Inputs: one trace.zip, video or .crumb project, or ordered PNG/JPEG/WebP files.',
  '',
  '  -o, --output FILE       .html, .md + assets, .zip (Markdown), .gif, .png or .crumb',
  '                          Repeat -o to export several formats in one run.',
  '  --embed FILE.md         Replace only a marked section in an existing Markdown file.',
  '  --config FILE.json      Apply step titles, notes, masks, pins and video timestamps.',
  '  --captions FILE         Match local SRT or WebVTT instructions to a video.',
  '  --write-config FILE.json  Write editable copy for the detected steps.',
  '  --title TEXT            Override the guide title.',
  '  --locale en|zh          Language for generated text (default en).',
  '  --detail few|balanced|more  Video scene detection (default balanced).',
  '  --max-steps N           Limit detected steps to 1–48 (default 48).',
  '  --width PIXELS          Target GIF or PNG width, subject to canvas limits.',
  '  --delay MS              GIF delay per step, 100–60000 (default 2200).',
  '  --no-credit             Omit the optional credit.',
  '  --no-pins               Omit all pins while retaining masks and marks.',
  '  --no-timestamps         Omit variable recording times from published files.',
  '  --force                 Replace existing output files. Inputs remain protected.',
  '  --check                 Compare generated files for CI without writing them.',
  '  -h, --help              Show usage.  -v, --version  Show version.',
  '',
  'Rendering runs in an offline Chromium instance. Review screenshots before sharing.',
  installed
    ? 'See https://github.com/mokeleke/framecrumb/blob/main/docs/cli.md for JSON examples and README markers.'
    : 'See docs/cli.md for setup, JSON examples and README markers.',
].join('\n')

const formats = new Map([
  ['.html', 'html'],
  ['.gif', 'gif'],
  ['.png', 'sheet'],
  ['.crumb', 'project'],
  ['.md', 'markdown'],
  ['.zip', 'markdown'],
])

function inputKind(inputs) {
  if (!inputs.length) throw new Error('Provide an input. Run with --help for usage.')
  const suffixes = inputs.map((file) => extname(file).toLowerCase())
  if (suffixes.every((ext) => ['.png', '.jpg', '.jpeg', '.webp'].includes(ext))) return 'images'
  if (inputs.length !== 1)
    throw new Error('Only screenshot inputs can be combined. List PNG, JPEG or WebP files in order.')
  if (suffixes[0] === '.zip') return 'trace'
  if (suffixes[0] === '.crumb') return 'project'
  if (['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.ogg', '.avi'].includes(suffixes[0])) return 'video'
  throw new Error('Choose a Playwright ZIP, video, .crumb project or screenshots.')
}

function integer(value, name, min, max) {
  if (value === undefined) return
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new Error('--' + name + ' must be an integer from ' + min + ' to ' + max + '.')
  return Number(value)
}

async function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      output: { type: 'string', short: 'o', multiple: true },
      embed: { type: 'string' },
      config: { type: 'string' },
      'write-config': { type: 'string' },
      title: { type: 'string' },
      captions: { type: 'string' },
      locale: { type: 'string', default: 'en' },
      detail: { type: 'string', default: 'balanced' },
      'max-steps': { type: 'string', default: '48' },
      delay: { type: 'string' },
      width: { type: 'string' },
      'no-credit': { type: 'boolean' },
      'no-pins': { type: 'boolean' },
      'no-timestamps': { type: 'boolean' },
      force: { type: 'boolean' },
      check: { type: 'boolean' },
    },
  })
  if (v.help) return console.log(help)
  if (v.version)
    return console.log(
      JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version,
    )
  const kind = inputKind(positionals)
  if (v.captions !== undefined && (kind !== 'video' || !/\.(srt|vtt)$/i.test(v.captions)))
    throw new Error('--captions needs one video input and a local .srt or .vtt file.')
  const inputs = positionals.map((file) => resolve(file))
  const configPath = v['write-config']
  const outputs = (v.output ?? []).map((path) => {
    const extension = extname(path).toLowerCase()
    const type = formats.get(extension)
    if (!type) throw new Error('Output must end in .html, .md, .zip, .gif, .png or .crumb.')
    return { path, type, extension }
  })
  if (v.embed) {
    if (extname(v.embed).toLowerCase() !== '.md') throw new Error('--embed needs an existing .md file.')
    outputs.push({ path: v.embed, type: 'markdown', extension: '.md', embed: true })
  }
  if (!outputs.length && !configPath)
    throw new Error('Choose -o FILE, --embed FILE.md or --write-config FILE.json.')
  if (configPath && extname(configPath).toLowerCase() !== '.json')
    throw new Error('--write-config needs a .json path.')
  if (v.force && v.check) throw new Error('Use either --force or --check.')
  if (!['en', 'zh'].includes(v.locale)) throw new Error('--locale must be en or zh.')
  if (!['few', 'balanced', 'more'].includes(v.detail))
    throw new Error('--detail must be few, balanced or more.')
  if (v.title?.length > 140) throw new Error('--title can contain up to 140 characters.')
  const settings = {
    locale: v.locale,
    detail: v.detail,
    title: v.title,
    credit: !v['no-credit'],
    hidePins: !!v['no-pins'],
    hideTimes: !!v['no-timestamps'],
    maxSteps: integer(v['max-steps'], 'max-steps', 1, 48),
    delayMs: integer(v.delay, 'delay', 100, 60000),
    width: integer(v.width, 'width', 320, 6400),
  }
  if (inputs.length > settings.maxSteps) throw new Error('Too many screenshots for the selected step limit.')
  const { outputBatch, readText, unpackMarkdown, addMarkdown } = await import('../src/cli/files.mjs')
  const batch = await outputBatch([...inputs, ...[v.config, v.captions].filter(Boolean)], v)
  if (v.captions) settings.captions = await readText(v.captions, 4 * 1024 * 1024)
  const paths = [...outputs.map((out) => out.path), ...(configPath ? [configPath] : [])]
  for (const path of paths) await batch.verify(path)
  let recipe = {}
  if (v.config) {
    const raw = await readText(v.config, 1024 * 1024)
    try {
      recipe = JSON.parse(raw.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('Could not parse --config. Use a UTF-8 JSON object.')
    }
  }
  try {
    let steps
    await withRenderer(
      inputs,
      kind,
      settings,
      recipe,
      async ({ count, config, captions, review }, render) => {
        steps = count
        if (review) console.warn('Framecrumb · ' + review)
        if (captions) {
          const { applied, overridden, unmatched, truncated } = captions
          console.log('Captions · steps filled: ' + applied + ', notes kept from config: ' + overridden)
          if (unmatched || truncated)
            console.warn(
              'Review captions · unmatched cues: ' + unmatched + ', clipped instructions: ' + truncated,
            )
        }
        if (configPath) await batch.add(configPath, Buffer.from(JSON.stringify(config, null, 2) + '\n'))
        for (const type of new Set(outputs.map((out) => out.type))) {
          const data = await render(type)
          const markdown = type === 'markdown' ? unpackMarkdown(data, count) : undefined
          for (const out of outputs.filter((out) => out.type === type)) {
            if (out.extension === '.md') {
              const unused = await addMarkdown(batch, out.path, markdown, out.embed)
              if (unused.length)
                console.warn(
                  'Framecrumb · Review unused screenshots before sharing. Left untouched:\n' +
                    unused.join('\n'),
                )
            } else await batch.add(out.path, markdown ? markdown.zip() : data)
          }
        }
      },
    )
    await batch.commit()
    console.log('Framecrumb · ' + steps + (steps === 1 ? ' step' : ' steps'))
    for (const path of paths) console.log((v.check ? 'Checked ' : 'Wrote ') + path)
  } finally {
    await batch.cleanup()
  }
}

main().catch((error) => {
  const message =
    error.code === 'ERR_MODULE_NOT_FOUND'
      ? installed
        ? 'Missing dependencies. Reinstall the Framecrumb release tarball.'
        : 'Missing dependencies. Run npm ci in the Framecrumb checkout.'
      : error.message.replace(/^page\.evaluate: (?:Error: )?/, '').split('\n    at ')[0]
  console.error('Framecrumb · ' + message)
  process.exitCode = 1
})
