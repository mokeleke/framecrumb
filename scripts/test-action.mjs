import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// Reuse the YAML parser bundled with the pinned Playwright test dependency.
import { yaml } from 'playwright-core/lib/utilsBundle'

const root = fileURLToPath(new URL('../', import.meta.url))
const metadata = readFileSync(join(root, 'action.yml'), 'utf8')
const action = yaml.parse(metadata)
const step = action.runs.steps[0]
const bash =
  process.env.FRAMECRUMB_BASH ||
  (process.platform === 'win32'
    ? join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git', 'bin', 'bash.exe')
    : 'bash')
const parent = realpathSync(tmpdir())
const temp = mkdtempSync(join(parent, 'framecrumb-action-'))
const consumer = join(temp, 'consumer project')

function execute(command, args, options) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 360_000,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  })
  if (result.error) throw result.error
  const log = result.stdout + result.stderr
  if (result.signal) throw new Error(result.signal + '\n' + log)
  return { status: result.status, log }
}

function lint() {
  assert.equal(action.runs.using, 'composite')
  assert.equal(action.runs.steps.length, 1)
  assert.equal(step.shell, 'bash')
  assert.equal(action.inputs.mode.default, 'check')
  assert.equal(action.inputs.input.required, true)
  assert.ok(!step.run.includes('${{'), 'Pass expressions through env, never through shell source.')
  assert.equal(step.env.FC_HOME, '${{ github.action_path }}')
  for (const input of Object.keys(action.inputs)) {
    assert.equal(step.env['FC_' + input.toUpperCase()], '${{ inputs.' + input + ' }}')
  }
  const syntax = execute(bash, ['--noprofile', '--norc', '-n', '-s'], { input: step.run })
  assert.equal(syntax.status, 0, syntax.log)

  const docs = readFileSync(join(root, 'docs/action.md'), 'utf8')
  const workflows = [...docs.matchAll(/\x60{3}yaml\r?\n([\s\S]*?)\r?\n\x60{3}/g)].map((match) => match[1])
  assert.equal(workflows.length, 3)
  // A project root lets actionlint resolve "uses: ./" and validate action.yml.
  mkdirSync(join(temp, '.git'))
  mkdirSync(join(temp, '.github/workflows'), { recursive: true })
  writeFileSync(join(temp, 'action.yml'), metadata)
  for (const [index, source] of workflows.entries()) {
    const workflow = yaml.parse(source)
    assert.deepEqual(workflow.permissions, { contents: 'read' })
    const path = '.github/workflows/example-' + index + '.yml'
    writeFileSync(join(temp, path), source)
    if (process.env.ACTIONLINT_BIN) {
      const result = execute(resolve(process.env.ACTIONLINT_BIN), [path], { cwd: temp })
      assert.equal(result.status, 0, result.log)
    }
  }
  console.log(
    'Checked metadata, Bash syntax and all three workflow examples' +
      (process.env.ACTIONLINT_BIN ? ' with actionlint.' : '.'),
  )
}

// Supply only the explicit env bindings verified above. No expression evaluator
// or interpolated shell command is needed to run the manifest's actual step.
function run(inputs, error) {
  const env = { ...process.env, GITHUB_WORKSPACE: consumer, FC_HOME: root }
  for (const [name, spec] of Object.entries(action.inputs))
    env['FC_' + name.toUpperCase()] = inputs[name] ?? spec.default ?? ''
  const result = execute(bash, ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-s'], {
    cwd: consumer,
    env,
    input: step.run,
  })
  if (error) {
    assert.notEqual(result.status, 0, 'Expected failure: ' + error)
    assert.match(result.log, error)
  } else {
    assert.equal(result.status, 0, result.log)
  }
}

function integration() {
  const file = (path) => join(consumer, path)
  const read = (path) => readFileSync(file(path), 'utf8')
  mkdirSync(file('node_modules'), { recursive: true })
  const manifest = '{"name":"independent-consumer","private":true}\n'
  writeFileSync(file('package.json'), manifest)
  writeFileSync(file('node_modules/keep.txt'), 'preserve me')
  const images = ['-first screenshot.png', 'second $(exit 9).png']
  for (const [index, name] of images.entries())
    copyFileSync(join(root, 'examples/playwright/README.assets/step-0' + (index + 1) + '.png'), file(name))
  const readme = 'Manual introduction\n<!-- framecrumb:start -->\n<!-- framecrumb:end -->\nManual footer\n'
  writeFileSync(file('README.md'), readme)
  writeFileSync(
    file('step copy.json'),
    JSON.stringify({
      version: 1,
      steps: [{ title: 'Open settings' }, { title: 'Save changes' }],
    }),
  )
  const instructions = 'check list (en).md'
  writeFileSync(file(instructions), '- [ ] Review the first step\n- [x] Confirm the second step\n')
  const inputs = {
    instructions,
    input: images.join('\r\n') + '\r\n',
    embed: 'README.md',
    config: 'step copy.json',
    output: 'docs with spaces/guide.html\n\ndocs with spaces/guide.docx\nwalkthrough.crumb\n',
    title: 'Guide $(exit 19) & "quotes"',
  }

  run({ ...inputs, input: '' }, /Supply an input/)
  run({ ...inputs, mode: 'check --force' }, /mode must be/)
  run({ ...inputs, zoom: 'yes' }, /zoom must be/)
  run({ ...inputs, zoom_changes: 'yes' }, /zoom_changes must be/)
  run({ ...inputs, zoom_changes: 'true', zoom: 'true' }, /Choose either zoom or zoom_changes/)
  for (const max_gif_mb of ['5 --force', '1.5', '0', '101'])
    run({ ...inputs, max_gif_mb }, /max_gif_mb must be/)
  run({ ...inputs, instructions: '../outside.md' }, /parent directory/)
  run({ ...inputs, instructions: 'missing.md' }, /instructions file is missing/)
  run({ ...inputs, instructions: 'package.json' }, /Use a .txt or .md list/)
  run({ ...inputs, output: '../outside.html' }, /parent directory/)
  run({ ...inputs, output: '.github/workflows/test.html' }, /Protected path/)
  run({ ...inputs, output: 'node_modules/something.html' }, /Protected path/)
  run({ ...inputs, output: '', embed: '' }, /Supply output/)
  const review = {
    ...inputs,
    output: '',
    report: 'reports/compare.html\r\nreports/summary $(exit 3).png\r\n',
  }
  run({ ...review, mode: 'write' }, /check mode with one Markdown/)
  run({ ...inputs, report: 'compare.html' }, /check mode with one Markdown/)
  run({ ...review, embed: '', output: 'guide.html' }, /check mode with one Markdown/)
  run({ ...review, report: 'guide.gif' }, /must end in/)
  run({ ...review, report: 'ok.html\n../outside.png' }, /parent directory/)
  run({ ...review, report: '.github/workflows/secret.png' }, /Protected path/)
  if (process.platform !== 'win32') {
    symlinkSync(temp, file('outside'), 'dir')
    run({ ...inputs, output: 'outside/guide.html' }, /outside the workspace/)
    run({ ...inputs, instructions: 'outside/notes.txt' }, /outside the workspace/)
    run({ ...review, report: 'outside/result.html' }, /outside the workspace/)
  }
  console.log('Rejected invalid settings and unsafe paths.')

  run(inputs, /Missing or outdated output files/)
  assert.equal(read('README.md'), readme)
  assert.ok(!existsSync(file('README.assets')))
  assert.ok(!existsSync(file('docs with spaces')))
  console.log('Default check left missing outputs untouched.')
  run({ ...inputs, mode: 'write' })
  const rendered = read('README.md')
  assert.ok(rendered.startsWith('Manual introduction\n<!-- framecrumb:start -->\n'))
  assert.ok(rendered.endsWith('<!-- framecrumb:end -->\nManual footer\n'))
  assert.ok(rendered.includes('Open settings') && rendered.includes('Save changes'))
  const project = JSON.parse(read('walkthrough.crumb'))
  assert.equal(project.title, inputs.title)
  assert.deepEqual(
    project.frames.map((f) => f.note),
    ['Review the first step', 'Confirm the second step'],
  )
  assert.match(rendered, /Review the first step/)
  for (const path of [
    'README.assets/step-01.png',
    'README.assets/step-02.png',
    'docs with spaces/guide.html',
    'docs with spaces/guide.docx',
  ])
    assert.ok(statSync(file(path)).size > 1000, path)
  const before = statSync(file('README.md')).mtimeMs
  run(inputs)
  assert.equal(statSync(file('README.md')).mtimeMs, before)
  console.log('Generated HTML, Word, project and README assets, then checked them without rewriting.')
  const stale = rendered.replace('Open settings', 'Obsolete copy')
  writeFileSync(file('README.md'), stale)
  run(inputs, /Missing or outdated output files[\s\S]*README\.md/)
  assert.equal(read('README.md'), stale)
  const baseline = readFileSync(file('README.assets/step-01.png'))
  run({ ...review, input: images.slice().reverse().join('\n') }, /Missing or outdated output files/)
  assert.equal(read('README.md'), stale)
  assert.deepEqual(readFileSync(file('README.assets/step-01.png')), baseline)
  assert.match(read('reports/compare.html'), /Screenshot changed/)
  assert.doesNotMatch(read('reports/compare.html'), /Obsolete copy|Manual introduction|<script/)
  assert.equal(readFileSync(file('reports/summary $(exit 3).png')).subarray(1, 4).toString(), 'PNG')
  console.log('Generated separate HTML and PNG reviews while failing the check on drift.')
  for (const name of ['checklist.zip', 'steps.json'])
    copyFileSync(join(root, 'examples/playwright', name), file(name))
  const demo = {
    input: 'checklist.zip',
    config: 'steps.json',
    output: 'demo.gif\ndemo.svg',
    zoom: 'true',
    max_gif_mb: '1',
  }
  run({ ...demo, mode: 'write' })
  const gif = readFileSync(file('demo.gif'))
  const svg = read('demo.svg')
  assert.match(svg, /^<svg /)
  assert.match(svg, /<animateTransform /)
  assert.match(svg, /id="step-4"/)
  assert.equal(svg.match(/<image /g)?.length, 4)
  assert.equal(gif.toString('ascii', 0, 3), 'GIF')
  assert.ok(gif.length <= 1_000_000 && gif.readUInt16LE(6) >= 320 && gif.readUInt16LE(6) < 960)
  run({ ...demo, zoom: 'false' }, /Missing or outdated output files/)
  assert.deepEqual(readFileSync(file('demo.gif')), gif)
  assert.equal(read('demo.svg'), svg)
  const changes = { ...demo, zoom: 'false', zoom_changes: 'true', output: 'changes.gif\nchanges.svg' }
  run({ ...changes, mode: 'write' })
  const auto = readFileSync(file('changes.gif'))
  assert.equal(auto.toString('ascii', 0, 3), 'GIF')
  assert.ok(auto.length <= 1_000_000)
  assert.notDeepEqual(auto, gif)
  assert.notEqual(read('changes.svg'), svg)
  assert.equal(read('changes.svg').match(/<image /g)?.length, 4)
  run(changes)
  console.log('Recreated a GIF and SVG with zoom_changes in a clean project.')
  console.log('Checked that the zoom option changes the test GIF without rewriting it in check mode.')
  assert.equal(read('package.json'), manifest)
  assert.equal(read('node_modules/keep.txt'), 'preserve me')
  assert.ok(!existsSync(file('package-lock.json')))
  console.log('Detected stale copy and preserved the consumer project and dependencies.')
}

try {
  const options = process.argv.slice(2)
  assert.ok(
    !options.length || (options.length === 1 && options[0] === '--lint-only'),
    'Usage: node scripts/test-action.mjs [--lint-only]',
  )
  lint()
  if (!options.length) integration()
} finally {
  assert.equal(dirname(temp), parent)
  assert.equal(realpathSync(temp), temp)
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
