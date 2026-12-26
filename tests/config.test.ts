import test from 'node:test'
import assert from 'node:assert/strict'
import { reusableConfig } from '../src/config'
import { applyRecipe, template, validateRecipe } from '../src/cli/recipe'
import { createSteps } from '../src/model'

const frames = ['Enter text', 'Click the button', 'Review the page'].map((caption, i) => ({
  time: i * 2,
  caption,
  width: 100,
  height: 100,
  src: 'do-not-export-pixels-' + i,
  hint: { x: 0.2, y: 0.5 },
}))
const original = { title: '', steps: createSteps(frames, undefined, true) }
const traceSteps = original.steps.map((s, i) => ({
  ...s,
  trace: { id: 'a-private-id', position: i + 1, length: 3, locale: 'en' as const, action: s.title },
}))

test('trace config preserves edited order, clones, overrides, removed pins and dynamic pins', () => {
  const edited = {
    title: 'How to save',
    steps: [
      { ...traceSteps[2], pin: undefined },
      { ...traceSteps[0], title: 'Your name' },
      { ...traceSteps[0], pin: { x: 0.4, y: 0.2 }, note: 'Check it' },
    ],
  }
  const { kind, recipe } = reusableConfig(edited)
  assert.equal(kind, 'trace')
  const data = JSON.stringify(recipe)
  assert.doesNotMatch(data, /do-not-export-pixels|a-private-id|src|timestamp|videoId/)
  const restored = validateRecipe(JSON.parse(data), 'trace', 48)
  const result = applyRecipe(original, restored)
  assert.deepEqual(
    result.steps.map((s) => s.src),
    edited.steps.map((s) => s.src),
  )
  assert.deepEqual(
    result.steps.map((s) => s.pin),
    [undefined, { x: 0.2, y: 0.5 }, { x: 0.4, y: 0.2 }],
  )
  assert.equal(result.steps[1].title, 'Your name')
  const emitted = template(original, result, 'trace', restored)
  assert.deepEqual(
    emitted.steps!.map((s) => s.expect),
    ['Review the page', 'Enter text', 'Enter text'],
  )
  assert.deepEqual(applyRecipe(original, emitted), result)
  const moved = { ...original, steps: original.steps.map((s) => ({ ...s, pin: { x: 0.9, y: 0.1 } })) }
  assert.deepEqual(applyRecipe(moved, restored).steps[1].pin, { x: 0.9, y: 0.1 })
  assert.throws(
    () => applyRecipe({ ...original, steps: original.steps.slice(0, 2) }, restored),
    /input produced 2/,
  )
  assert.throws(() => validateRecipe(JSON.parse(data), 'images', 48), /requires a Playwright trace/)
  for (const from of [0, 4, 1.5, '2', null, undefined]) {
    const config = JSON.parse(data)
    config.steps[0].from = from
    assert.throws(() => validateRecipe(config, 'trace', 48), /original trace/)
  }
})

test('only chronological steps from one video can generate a timed recipe', () => {
  const steps = createSteps(frames, 'private-name')
  const guide = { title: 'Video', steps }
  const { kind, recipe } = reusableConfig(guide)
  assert.equal(kind, 'video')
  assert.doesNotMatch(JSON.stringify(recipe), /private-name|do-not-export-pixels/)
  assert.deepEqual(
    recipe.steps?.map((s) => s.at),
    [0, 2, 4],
  )
  assert.deepEqual(applyRecipe(guide, validateRecipe(recipe, 'video', 48)), guide)
  for (const mixed of [
    [steps[1], steps[0]],
    [steps[0], steps[0]],
    [steps[0], traceSteps[1]],
    [steps[0], { ...steps[1], videoId: 'other' }],
  ]) {
    const out = reusableConfig({ title: '', steps: mixed })
    assert.equal(out.kind, 'images')
    assert.ok(out.recipe.steps!.every((step) => step.at === undefined && step.from === undefined))
  }
})

test('image config retains coordinates of permanently baked redactions', () => {
  const area = { x: 0.1, y: 0.5, w: 0.08, h: 0.12 }
  const guide = { title: '', steps: [{ ...original.steps[0], burned: [area] }] }
  const { kind, recipe } = reusableConfig(guide)
  assert.equal(kind, 'images')
  assert.deepEqual(recipe.steps?.[0].marks, [{ ...area, kind: 'mask' }])
})
