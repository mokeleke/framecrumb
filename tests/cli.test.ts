import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { applyRecipe, template, validateRecipe } from '../src/cli/recipe'
import type { Guide } from '../src/types'

const cli = fileURLToPath(new URL('../bin/framecrumb.mjs', import.meta.url))
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: 'utf-8', windowsHide: true })
const original: Guide = {
  title: 'A guide',
  steps: [
    {
      id: 'a',
      title: 'Click the button',
      note: '',
      marks: [],
      width: 100,
      height: 60,
      pin: { x: 0.6, y: 0.8 },
      time: 4.1,
      src: 'pixels-must-stay-out-of-the-config',
    },
  ],
}

test('config keeps source pixels and inferred positions out of editable copy', () => {
  const recipe = validateRecipe(
    {
      title: 'Save time',
      marks: [{ kind: 'mask', x: 0, y: 0, w: 0.1, h: 0.2 }],
      steps: [
        {
          title: 'Save',
          note: 'Check the result',
          marks: [{ kind: 'arrow', x: 0.5, y: 0.4, end: { x: 0.2, y: 0.2 } }],
        },
      ],
    },
    'trace',
    48,
  )
  const edited = applyRecipe(original, recipe)
  assert.equal(edited.title, 'Save time')
  assert.equal(edited.steps[0].marks.length, 2)
  assert.deepEqual(edited.steps[0].pin, original.steps[0].pin)
  const config = template(original, edited, 'trace', recipe)
  assert.equal(config.steps?.[0].expect, 'Click the button')
  assert.doesNotMatch(JSON.stringify(config), /pixels-must|pin|src|time":/)
  assert.equal(applyRecipe(original, { steps: [{ pin: null }] }).steps[0].pin, undefined)
  assert.deepEqual(applyRecipe(original, config), edited)
  assert.equal(original.steps[0].marks.length, 0)
})

test('config rejects stale actions, typos, missing video timestamps and invalid geometry', () => {
  assert.throws(() => applyRecipe(original, { steps: [{ expect: 'Other' }] }), /Step 1 changed/)
  assert.throws(() => applyRecipe(original, { steps: [{}, {}] }), /input produced 1/)
  assert.throws(() => validateRecipe({ steps: [{ mask: [] }] }, 'images', 48), /Unknown field/)
  assert.throws(() => validateRecipe({ steps: [{ pin: { x: 2, y: 0 } }] }, 'images', 48), /coordinates/)
  assert.throws(() => validateRecipe({ steps: [{ at: 0 }] }, 'images', 48), /Only a video/)
  assert.throws(() => validateRecipe({ steps: [{ at: 0 }, {}] }, 'video', 48), /increasing/)
  assert.throws(() => validateRecipe({ steps: [{ at: 1 }, { at: 1 }] }, 'video', 48), /increasing/)
  assert.throws(
    () => validateRecipe({ marks: [{ kind: 'mask', x: 0.9, y: 0, w: 0.2, h: 0.5 }] }, 'video', 48),
    /valid mask/,
  )
  assert.throws(() => validateRecipe({ steps: [{ title: 'a'.repeat(141) }] }, 'trace', 48), /140/)
  assert.deepEqual(
    validateRecipe({ steps: [{ at: 0 }, { at: 1 }] }, 'video', 48).steps?.map((s) => s.at),
    [0, 1],
  )
})

test('CLI documents formats and reports usage errors before launching a browser', () => {
  assert.match(run('--help').stdout, /--write-config/)
  assert.match(run('--version').stdout, /^\d+\.\d+\.\d+/)
  assert.match(run('a.png', 'b.mp4', '-o', 'out.html').stderr, /Only screenshot inputs/)
  assert.match(run('a.png', '-o', 'out.csv').stderr, /Output must end/)
  assert.match(run('a.png', '-o', 'out.png', '--check', '--force').stderr, /either --force or --check/)
  assert.match(run('trace.zip', '-o', 'out.png', '--max-steps', '49').stderr, /1 to 48/)
  assert.match(run('a.png', '--moment', '1', '--strip', 'out.png').stderr, /needs one video/)
  assert.match(run('a.mp4', '--moment', 'NaN', '--strip', 'out.png').stderr, /time in seconds/)
  assert.match(run('a.mp4', '--moment', '2', '--strip', 'out.md').stderr, /needs a .png/)
  assert.match(run('a.mp4', '--span', '1', '--strip', 'out.png').stderr, /requires --moment/)
  assert.match(run('a.mp4', '--moment', '2', '--span', '7', '--strip', 'out.png').stderr, /0.25 and 6/)
  assert.match(
    run('a.mp4', '--moment', '2', '--detail', 'more', '--strip', 'out.png').stderr,
    /--moment or --detail/,
  )
  assert.match(run('a.mp4', '--moment', '2', '--max-steps', '2', '--strip', 'out.png').stderr, /at least 3/)
})

test('even --force cannot overwrite source files or the configuration', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'framecrumb-guard-'))
  const original = join(dir, 'original.png')
  const output = join(dir, 'guide.html')
  const config = join(dir, 'copy.json')
  t.after(async () => {
    await Promise.all([original, output, config].map((path) => unlink(path)))
    await rmdir(dir)
  })
  await writeFile(original, 'source')
  await writeFile(output, 'untouched')
  await writeFile(config, '{}')
  const denied = run(original, '-o', output)
  assert.equal(denied.status, 1)
  assert.match(denied.stderr, /already exists/)
  assert.match(run(original, '-o', original, '--force').stderr, /overwrite an input/)
  assert.match(
    run(original, '--config', config, '--write-config', config, '--force').stderr,
    /overwrite an input/,
  )
  assert.equal(await readFile(original, 'utf8'), 'source')
  assert.equal(await readFile(output, 'utf8'), 'untouched')
  assert.equal(await readFile(config, 'utf8'), '{}')
})
