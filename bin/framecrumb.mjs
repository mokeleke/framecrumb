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
  '  ' + command + ' after.png --before before.png --report review.html --report review.png',
  '  ' + command + ' trace.zip --embed README.md --check --report drift.html',
  '  ' + command + ' bug.webm --find-flash --strip evidence.png --write-config times.json',
  '  ' + command + ' bug.webm --moment 4.5 --strip issue.png -o frames.md',
  '',
  'Inputs: one trace.zip, video or .crumb project, or ordered PNG/JPEG/WebP files.',
  '',
  '  -o, --output FILE       .html, .docx, .md + assets, .zip (Markdown), .gif, .svg, .png or .crumb',
  '                          Repeat -o to export several formats in one run.',
  '  --embed FILE.md         Replace only a marked section in an existing Markdown file.',
  '  --config FILE.json      Apply step titles, notes, masks, pins and video timestamps.',
  '  --captions FILE         Match local SRT or WebVTT instructions to a video.',
  '  --instructions FILE     One instruction per step from a local .txt or .md list.',
  '  --write-config FILE.json  Write editable copy for the detected steps.',
  '  --title TEXT            Override the guide title.',
  '  --locale en|zh          Language for generated text (default en).',
  '  --detail few|balanced|more  Video scene detection (default balanced).',
  '  --find-flash            Scan a video for a brief change that reverts. Select three frames.',
  '  --flash-index N         Choose a match by rank (1 to 6, default 1). Requires --find-flash.',
  '  --moment SECONDS        Inspect a brief change around this video time (up to 6 frames).',
  '  --span SECONDS          Total window for --moment, 0.25 to 6 seconds (default 2).',
  '  --strip FILE.png        Compact timeline with 1–6 frames and a detail view when possible.',
  '  --max-steps N           Limit detected steps to 1–48 (default 48).',
  '  --width PIXELS          Target GIF, SVG or step sheet width, subject to canvas limits.',
  '  --delay MS              GIF/SVG delay per step, 100–60000 (default 2200).',
  '  --zoom                  Zoom GIFs and SVGs to hotspots. Needs at least 1000 ms per step.',
  '  --zoom-changes          Match close-ups across steps. No hotspots required. Minimum 1000 ms.',
  '  --max-gif-mb N          Fit GIFs within 1–100 MB (decimal), or fail without saving.',
  '  --no-credit             Omit the optional credit.',
  '  --no-pins               Omit all pins while retaining masks and marks.',
  '  --no-timestamps         Omit variable recording times from published files.',
  '  --force                 Replace existing output files. Inputs remain protected.',
  '  --check                 Compare generated files for CI without writing them.',
  '  --before FILE           Baseline recording, trace, project or repeated screenshots.',
  '  --report FILE           Write a separate review (.html or .png). Use --before or',
  '                          --check with one Markdown target. Repeat for both formats.',
  '  -h, --help              Show usage.  -v, --version  Show version.',
  '',
  'Rendering runs in an offline Chromium instance. Review screenshots before sharing.',
  installed
    ? 'See https://github.com/mokeleke/framecrumb/blob/main/docs/cli.md for JSON examples and README markers.'
    : 'See docs/cli.md for setup, JSON examples and README markers.',
].join('\n')

const formats = new Map([
  ['.html', 'html'],
  ['.docx', 'docx'],
  ['.gif', 'gif'],
  ['.svg', 'svg'],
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

function seconds(raw, name) {
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) || !Number.isFinite(Number(raw)))
    throw new Error('--' + name + ' needs a nonnegative time in seconds.')
  return Number(raw)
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
      instructions: { type: 'string' },
      locale: { type: 'string', default: 'en' },
      detail: { type: 'string' },
      'find-flash': { type: 'boolean' },
      'flash-index': { type: 'string' },
      moment: { type: 'string' },
      span: { type: 'string' },
      strip: { type: 'string' },
      'max-steps': { type: 'string', default: '48' },
      delay: { type: 'string' },
      zoom: { type: 'boolean' },
      'zoom-changes': { type: 'boolean' },
      'max-gif-mb': { type: 'string' },
      width: { type: 'string' },
      'no-credit': { type: 'boolean' },
      'no-pins': { type: 'boolean' },
      'no-timestamps': { type: 'boolean' },
      force: { type: 'boolean' },
      check: { type: 'boolean' },
      before: { type: 'string', multiple: true },
      report: { type: 'string', multiple: true },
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
  if (v.instructions !== undefined) {
    if (!/\.(txt|md)$/i.test(v.instructions))
      throw new Error('--instructions needs a local .txt or .md file.')
    if (v.captions !== undefined) throw new Error('Choose either --instructions or --captions.')
  }
  const inputs = positionals.map((file) => resolve(file))
  const configPath = v['write-config']
  const outputs = (v.output ?? []).map((path) => {
    const extension = extname(path).toLowerCase()
    const type = formats.get(extension)
    if (!type) throw new Error('Output must end in .html, .docx, .md, .zip, .gif, .svg, .png or .crumb.')
    return { path, type, extension }
  })
  if (v.strip !== undefined) {
    if (extname(v.strip).toLowerCase() !== '.png') throw new Error('--strip needs a .png file.')
    outputs.push({ path: v.strip, type: 'strip', extension: '.png' })
  }
  if (v.embed) {
    if (extname(v.embed).toLowerCase() !== '.md') throw new Error('--embed needs an existing .md file.')
    outputs.push({ path: v.embed, type: 'markdown', extension: '.md', embed: true })
  }
  const reports = v.report ?? []
  const before = v.before && { kind: inputKind(v.before), files: v.before.map((f) => resolve(f)) }
  if (before && !reports.length) throw new Error('--before requires --report review.html or review.png.')
  if (reports.some((p) => !/\.(html|png)$/i.test(p))) throw new Error('--report needs an .html or .png path.')
  if (reports.length && v.check) {
    if (before || outputs.length !== 1 || outputs[0].extension !== '.md' || configPath)
      throw new Error(
        'With --check and --report, choose one -o guide.md or --embed README.md as the baseline.',
      )
  } else if (reports.length && !before) {
    throw new Error('Use --report with --before or with --check on a Markdown guide.')
  }
  if (!outputs.length && !configPath && !reports.length)
    throw new Error('Choose -o FILE, --embed FILE.md or --write-config FILE.json.')
  if (configPath && extname(configPath).toLowerCase() !== '.json')
    throw new Error('--write-config needs a .json path.')
  if (v.force && v.check) throw new Error('Use either --force or --check.')
  if (!['en', 'zh'].includes(v.locale)) throw new Error('--locale must be en or zh.')
  if (v.detail !== undefined && !['few', 'balanced', 'more'].includes(v.detail))
    throw new Error('--detail must be few, balanced or more.')
  if (v.span !== undefined && v.moment === undefined) throw new Error('--span requires --moment.')
  let flashIndex
  if (v['flash-index'] !== undefined && !v['find-flash'])
    throw new Error('--flash-index requires --find-flash.')
  if (v['find-flash']) {
    if (kind !== 'video' || before) throw new Error('--find-flash needs one video without --before.')
    if (v.moment !== undefined || v.detail !== undefined)
      throw new Error('Use --find-flash on its own, without --moment or --detail.')
    if (Number(v['max-steps']) < 3) throw new Error('--find-flash needs a step limit of at least 3.')
    flashIndex = integer(v['flash-index'] ?? '1', 'flash-index', 1, 6)
  }
  let moment
  if (v.moment !== undefined) {
    if (kind !== 'video' || before) throw new Error('--moment needs one video without --before.')
    if (v.detail !== undefined) throw new Error('Choose --moment or --detail, not both.')
    const time = seconds(v.moment, 'moment')
    const span = seconds(v.span ?? '2', 'span')
    if (span < 0.25 || span > 6) throw new Error('--span must be between 0.25 and 6 seconds.')
    if (Number(v['max-steps']) < 3) throw new Error('--moment needs a step limit of at least 3.')
    moment = { time, span }
  }
  if (v.title?.length > 140) throw new Error('--title can contain up to 140 characters.')
  const settings = {
    locale: v.locale,
    detail: v.detail ?? 'balanced',
    moment,
    flashIndex,
    preciseTimes: !!flashIndex || !!moment || v.strip !== undefined,
    title: v.title,
    credit: !v['no-credit'],
    hidePins: !!v['no-pins'],
    hideTimes: !!v['no-timestamps'],
    maxSteps: integer(v['max-steps'], 'max-steps', 1, 48),
    delayMs: integer(v.delay, 'delay', 100, 60000),
    zoom: !!v.zoom,
    zoomChanges: !!v['zoom-changes'],
    maxGifBytes:
      v['max-gif-mb'] === undefined ? undefined : integer(v['max-gif-mb'], 'max-gif-mb', 1, 100) * 1_000_000,
    width: integer(v.width, 'width', 320, 6400),
  }
  if (settings.maxGifBytes !== undefined && !outputs.some((out) => out.type === 'gif'))
    throw new Error('--max-gif-mb requires a .gif output.')
  if (v.zoom && settings.zoomChanges) throw new Error('Choose either --zoom or --zoom-changes.')
  if (v.zoom || settings.zoomChanges) {
    const option = v.zoom ? '--zoom' : '--zoom-changes'
    if (!outputs.some((out) => out.type === 'gif' || out.type === 'svg'))
      throw new Error(option + ' requires a .gif or .svg output.')
    if (v.zoom && v['no-pins']) throw new Error('--zoom needs hotspots. Remove --no-pins.')
    if (settings.delayMs !== undefined && settings.delayMs < 1000)
      throw new Error(option + ' needs at least 1000 ms per step.')
  }
  if (inputs.length > settings.maxSteps) throw new Error('Too many screenshots for the selected step limit.')
  const { outputBatch, readText, unpackMarkdown, addMarkdown, verifyReportPaths } =
    await import('../src/cli/files.mjs')
  if (before && before.files.length > settings.maxSteps) throw new Error('Too many baseline screenshots.')
  const sources = [
    ...inputs,
    ...(before?.files ?? []),
    ...[v.config, v.captions, v.instructions].filter(Boolean),
  ]
  const batch = await outputBatch(sources, v)
  // Check mode never replaces a guide. Only explicitly named new report
  // files can be written, and must survive a nonzero result on drift.
  const reviewBatch = v.check && reports.length ? await outputBatch(sources, { freshReport: true }) : batch
  if (reports.length) {
    await verifyReportPaths(reports, outputs)
    for (const file of reports) await reviewBatch.verify(file)
  }
  if (v.captions) settings.captions = await readText(v.captions, 4 * 1024 * 1024)
  if (v.instructions) settings.instructions = await readText(v.instructions, 1024 * 1024)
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
      async ({ count, config, captions, review }, render, compare) => {
        steps = count
        let baseline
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
              const { unused, comparison } = await addMarkdown(batch, out.path, markdown, out.embed)
              if (v.check && reports.length) baseline = comparison
              if (unused.length)
                console.warn(
                  'Framecrumb · Review unused screenshots before sharing. Left untouched:\n' +
                    unused.join('\n'),
                )
            } else await batch.add(out.path, markdown ? markdown.zip() : data)
          }
        }
        if (reports.length) {
          const summary = await compare(baseline)
          for (const path of reports) {
            const data = await render(/\.png$/i.test(path) ? 'review-png' : 'review-html')
            await reviewBatch.add(path, data)
          }
          console.log(
            'Review · ' +
              summary.changed +
              (summary.changed === 1 ? ' step' : ' steps') +
              ' to review, ' +
              summary.unchanged +
              ' unchanged' +
              (summary.documentChanged ? ', document changed' : ''),
          )
        }
      },
      before,
    )
    if (reviewBatch !== batch) {
      await reviewBatch.commit()
      for (const path of reports) console.log('Wrote ' + path)
    }
    await batch.commit()
    if (reviewBatch === batch) for (const path of reports) console.log('Wrote ' + path)
    console.log('Framecrumb · ' + steps + (steps === 1 ? ' step' : ' steps'))
    for (const path of paths) console.log((v.check ? 'Checked ' : 'Wrote ') + path)
  } finally {
    await batch.cleanup()
    if (reviewBatch !== batch) await reviewBatch.cleanup()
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
