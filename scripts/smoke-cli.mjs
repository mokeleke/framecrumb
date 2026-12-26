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
  assert.equal(read('guide.md'), 'manual change')
  for (const name of ['checklist.zip', 'steps.json'])
    copyFileSync(join(root, 'examples/playwright', name), file(name))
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
  assert.equal(read('package.json'), original)
  assert.ok(!existsSync(file('package-lock.json')))
  console.log('Rendered HTML and Markdown with the installed command and detected drift without rewriting.')
} finally {
  assert.equal(dirname(temp), parent)
  assert.equal(realpathSync(temp), temp)
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
