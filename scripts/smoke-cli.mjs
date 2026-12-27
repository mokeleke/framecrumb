import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const archive = resolve(process.argv[2] ?? join(root, 'dist/release/framecrumb-cli.tgz'))
if (process.argv.length > 3 || !statSync(archive).isFile())
  throw new Error('Usage: node scripts/smoke-cli.mjs [path/to/framecrumb-cli.tgz]')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const parent = realpathSync(tmpdir())
const temp = mkdtempSync(join(parent, 'framecrumb-release-'))
const consumer = join(temp, 'consumer project')
const file = (path) => join(consumer, path)
const read = (path) => readFileSync(file(path), 'utf8')
const windows = process.platform === 'win32'
// Avoid a shell and its quoting rules for the path to the tarball. npm.cmd on
// Windows is a wrapper around the same Node program.
const npmCli = process.env.npm_execpath?.endsWith('npm-cli.js')
  ? process.env.npm_execpath
  : join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
const npm = windows ? [process.execPath, npmCli] : ['npm']
const env = {
  ...process.env,
  PATH: dirname(process.execPath) + delimiter + process.env.PATH,
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  npm_config_userconfig: join(temp, 'user.npmrc'),
  npm_config_globalconfig: join(temp, 'global.npmrc'),
  npm_config_cache: process.env.FRAMECRUMB_SMOKE_NPM_CACHE || join(temp, 'cache'),
  npm_config_update_notifier: 'false',
}
delete env.NODE_PATH

function run([command, ...args], { error, extraEnv } = {}) {
  const result = spawnSync(command, args, {
    cwd: consumer,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...env, ...extraEnv },
    timeout: 300_000,
  })
  if (result.error) throw result.error
  const log = result.stdout + result.stderr
  if (error) {
    assert.notEqual(result.status, 0)
    assert.match(log, error)
  } else {
    assert.equal(result.status, 0, log)
  }
  return result.stdout.trim()
}

try {
  mkdirSync(consumer)
  for (const path of [env.npm_config_userconfig, env.npm_config_globalconfig]) writeFileSync(path, '')
  const original = '{"name":"test-consumer","private":true}\n'
  writeFileSync(file('package.json'), original)
  run([
    ...npm,
    'install',
    '--prefix',
    consumer,
    '--no-save',
    '--no-package-lock',
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    archive,
  ])
  const installed = JSON.parse(read('node_modules/framecrumb/package.json'))
  assert.equal(installed.version, pkg.version)
  assert.equal(installed.scripts, undefined)
  assert.deepEqual(installed.dependencies, {
    fflate: pkg.dependencies.fflate,
    playwright: pkg.devDependencies.playwright,
    pngjs: pkg.devDependencies.pngjs,
  })
  assert.ok(!existsSync(file('node_modules/esbuild')))
  const bin = file('node_modules/.bin/framecrumb')
  if (windows) {
    accessSync(bin + '.cmd')
    accessSync(bin + '.ps1')
  } else {
    accessSync(bin, constants.X_OK)
    assert.equal(run([bin, '--version']), pkg.version)
  }
  const cli = [...npm, 'exec', '--offline', '--', 'framecrumb']
  assert.equal(run([...cli, '--version']), pkg.version)
  assert.match(run([...cli, '--help']), /framecrumb INPUT/)
  console.log('Installed framecrumb ' + pkg.version + ' in a clean consumer project.')

  const image = 'first step.png'
  copyFileSync(join(root, 'examples/playwright/README.assets/step-01.png'), file(image))
  const command = [...cli, image, '--title', 'Quick start', '-o', 'guide.md', '-o', 'guide.html']
  const missing = join(temp, 'missing browsers')
  run(command, {
    extraEnv: { PLAYWRIGHT_BROWSERS_PATH: missing },
    error: /Chromium is missing\. Run npx playwright@[\d.]+ install --only-shell chromium/,
  })
  assert.ok(!existsSync(missing) && !existsSync(file('guide.md')))
  console.log('Missing Chromium reports a manual installation command without downloading anything.')

  assert.match(run(command), /Wrote guide\.html/)
  assert.match(read('guide.md'), /^# Quick start/)
  assert.ok(statSync(file('guide.assets/step-01.png')).size > 1000)
  const check = [...command, '--check']
  assert.match(run(check), /Checked guide\.md/)
  writeFileSync(file('guide.md'), 'manual change')
  run(check, { error: /Missing or outdated output files[\s\S]*guide\.md/ })
  run([...cli, image, '--title', 'Quick start', '-o', 'guide.md', '--check', '--report', 'copy.html'], {
    error: /Missing or outdated output files[\s\S]*guide\.md/,
  })
  assert.match(read('copy.html'), /Only the document changed/)
  assert.doesNotMatch(read('copy.html'), /manual change/)
  for (const name of ['before.png', 'after.png'])
    copyFileSync(join(root, 'examples/compare', name), file(name))
  assert.match(
    run([...cli, 'after.png', '--before', 'before.png', '--report', 'ui.html', '--report', 'ui.png']),
    /1 step to review/,
  )
  assert.match(read('ui.html'), /Screenshot changed/)
  assert.doesNotMatch(read('ui.html'), /<script\b/i)
  assert.equal(readFileSync(file('ui.png')).subarray(1, 4).toString(), 'PNG')
  console.log('Verified direct comparisons and separate reports on a failing Markdown check.')
  copyFileSync(join(root, 'examples/moment/reset.webm'), file('reset.webm'))
  const issue = ['--strip', 'issue.png', '-o', 'issue.md']
  run([...cli, 'reset.webm', '--moment', '1.25', '--write-config', 'cuts.json', ...issue])
  assert.equal(JSON.parse(read('cuts.json')).steps.length, 3)
  assert.match(read('issue.md'), /00:01\.250/)
  assert.equal(readFileSync(file('issue.png')).readUInt32BE(16), 1664)
  run([...cli, 'reset.webm', '--config', 'cuts.json', '--check', ...issue])
  console.log('Captured a short switch reset and reproduced its PNG and Markdown from saved times.')
  copyFileSync(join(root, 'examples/flash/inbox.webm'), file('inbox.webm'))
  run([
    ...cli,
    'inbox.webm',
    '--find-flash',
    '--flash-index',
    '2',
    '--write-config',
    'badge.json',
    '--strip',
    'badge.png',
  ])
  const picked = JSON.parse(read('badge.json')).steps
  assert.equal(picked.length, 3)
  assert.ok(picked[1].at > 1.2 && picked[1].at < 1.45)
  assert.ok(readFileSync(file('badge.png')).readUInt32BE(20) > 650)
  run([...cli, 'inbox.webm', '--config', 'badge.json', '--strip', 'badge.png', '--check'])
  console.log('Found the second-ranked chat flash without a timestamp and verified its saved frames.')
  assert.equal(read('guide.md'), 'manual change')
  for (const name of ['checklist.zip', 'steps.json'])
    copyFileSync(join(root, 'examples/playwright', name), file(name))
  copyFileSync(join(root, 'examples/outline/tasks.zh.md'), file('中文清单.md'))
  const listCommand = [
    ...cli,
    'checklist.zip',
    '--instructions',
    '中文清单.md',
    '--locale',
    'zh',
    '-o',
    'list.md',
    '-o',
    'list.docx',
  ]
  run(listCommand)
  const handout = readFileSync(file('list.docx'))
  assert.equal(handout.readUInt32LE(0), 0x04034b50)
  assert.ok(handout.includes('word/document.xml'))
  assert.ok(handout.includes('word/media/step-04.png'))
  const listGuide = read('list.md')
  for (const line of read('中文清单.md').trim().split(/\r?\n/)) {
    assert.ok(listGuide.includes(line.replace(/^\d+、/, '')))
    assert.ok(!listGuide.includes(line))
  }
  run([...listCommand, '--check'])
  console.log('Matched four Chinese instructions to the trace, then rechecked Word and Markdown.')
  const gifCommand = [
    ...cli,
    'checklist.zip',
    '--config',
    'steps.json',
    '--no-timestamps',
    '--width',
    '640',
    '--zoom',
    '-o',
    'demo.gif',
  ]
  run(gifCommand)
  const gif = readFileSync(file('demo.gif'))
  assert.equal(gif.toString('ascii', 0, 3), 'GIF')
  assert.equal(gif.readUInt16LE(6), 640)
  assert.equal(gif.at(-1), 0x3b)
  run([...gifCommand, '--check'])
  console.log('Rendered and rechecked the four-step trace as a zoom GIF.')
  writeFileSync(
    file('capture.mjs'),
    `
    import { chromium } from 'playwright'
    import { createGuide } from 'framecrumb/playwright'
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ offline: true, viewport: { width: 800, height: 500 } })
      await page.setContent('<div>Sample account</div><button onclick="this.textContent=42">Start</button>')
      const guide = createGuide(page,{title:'Save an example', mask:[page.locator('div')]})
      const button = page.getByRole('button')
      await guide.capture('Press Start',{target:button})
      await button.click()
      await guide.capture('Check the new value')
      await guide.save('demo.crumb')
    } finally {
      await browser.close()
    }
  `,
  )
  run([process.execPath, 'capture.mjs'])
  const frames = JSON.parse(read('demo.crumb')).frames
  assert.equal(frames.length, 2)
  assert.ok(frames[0].pin && !frames[1].pin)
  assert.ok(frames.every((f) => f.burned.length === 1))
  const direct = [
    ...cli,
    'demo.crumb',
    '--zoom',
    '--max-gif-mb',
    '1',
    '-o',
    'capture.gif',
    '-o',
    'captured.md',
  ]
  run(direct)
  assert.ok(statSync(file('capture.gif')).size <= 1_000_000)
  assert.match(read('captured.md'), /Press Start/)
  run([...direct, '--check'])
  console.log(
    'Used framecrumb/playwright in an offline consumer, rendered the captured project and checked both outputs.',
  )
  assert.equal(read('package.json'), original)
  assert.ok(!existsSync(file('package-lock.json')))
  console.log('Rendered HTML and Markdown with the installed command and detected drift without rewriting.')
} finally {
  assert.equal(dirname(temp), parent)
  assert.equal(realpathSync(temp), temp)
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
