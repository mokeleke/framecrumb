import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyInstructions, NOTE_LIMIT, planInstructions, withInstructions } from '../src/outline.ts'
import { MAX_STEPS, type Guide } from '../src/types.ts'

function guide(notes: string[]): Guide {
  return {
    title: 'Checklist',
    steps: notes.map((note, i) => ({
      id: String(i),
      note,
      title: 'Stage ' + i,
      time: i % 2 ? null : 5 - i / 10,
      width: 320,
      height: 180,
      src: 'local-' + i,
      marks: [{ kind: 'mask', x: 0.1, y: 0.2, w: 0.3, h: 0.4 }],
      pin: { x: 0.55, y: 0.7 },
    })),
  }
}

test('paste Markdown tasks and numbered Chinese instructions in displayed order', () => {
  const values = ['Start', 'Choose 2.5', '勾选通知', '保存', '关闭', 'Review', 'Finish', 'Open', 'Submit']
  const draft = guide(values.map(() => ''))
  const text =
    '\uFEFF- [ ] Start\r\n* [X] Choose 2.5\r\n\n1、勾选通知\n　（二）保存\u2028三、关闭\n+ Review\n• Finish\n1. [x] Open\n(2) Submit'
  const result = planInstructions(draft, text, emptyInstructions(draft))
  assert.equal(result.count, values.length)
  assert.deepEqual(result.notes, values)
  assert.deepEqual(
    result.next?.steps,
    draft.steps.map((step, i) => ({ ...step, note: values[i] })),
  )
  assert.ok(draft.steps.every((step) => step.note === ''))
})

test('do not consume a line on an unchecked or previously written step', () => {
  const draft = guide(['Original', '', ' ', '', 'Final'])
  const selected = emptyInstructions(draft)
  selected.delete('2')
  const plan = planInstructions(draft, 'First\nSecond', selected)
  assert.deepEqual(plan.notes, [undefined, 'First', undefined, 'Second', undefined])
  assert.equal(plan.next?.steps[0], draft.steps[0])
  assert.equal(plan.replaced, 0)
  selected.add('0')
  const replace = planInstructions(draft, 'Replace\nUpdate', selected)
  assert.deepEqual(
    replace.next?.steps.map((s) => s.note),
    ['Replace', 'Update', ' ', '', 'Final'],
  )
  assert.equal(replace.replaced, 1)
  assert.equal(replace.changed, 2)
  assert.equal(planInstructions(draft, 'Original', selected).next, undefined)
})

test('keep code, filenames and literal punctuation and make cleanup optional', () => {
  const lines = [
    '-2.5 °C',
    '2.3.4',
    '10.zip',
    '--zoom-changes',
    '+1',
    '<button>Save</button>',
    '[x](file)',
    '2026. Final',
  ]
  const draft = guide(lines.map(() => ''))
  const selected = emptyInstructions(draft)
  assert.deepEqual(planInstructions(draft, lines.join('\r'), selected).notes, lines)
  const raw = ['* Text', '- [x] Task', '1. Value', '一、甲', '1) More', '• Item', '[ ] Test', '+ Flag']
  assert.deepEqual(planInstructions(draft, raw.join('\n'), selected, false).notes, raw)
})

test('block surplus lines and long instructions without modifying the guide', () => {
  const draft = guide(['', 'Keep me'])
  const blank = emptyInstructions(draft)
  const original = structuredClone(draft)
  const extra = planInstructions(draft, 'One\n\nTwo', blank)
  assert.equal(extra.extra, 1)
  assert.equal(extra.next, undefined)
  assert.equal(planInstructions(draft, ' \r\n\t', blank).next, undefined)
  const full = 'x'.repeat(NOTE_LIMIT)
  assert.equal(planInstructions(draft, '1. ' + full, blank).next?.steps[0].note, full)
  const invalid = planInstructions(draft, full + '!', blank)
  assert.equal(invalid.tooLong, 1)
  assert.equal(invalid.next, undefined)
  const many = planInstructions(draft, '- title\n'.repeat(5000), blank)
  assert.equal(many.next, undefined)
  assert.equal(many.count, MAX_STEPS + 1)
  assert.deepEqual(draft, original)
})

test('noninteractive builds require exact coverage and refuse conflicting notes', () => {
  const original = guide(['Keep', ''])
  assert.throws(() => withInstructions(original, '- Intro'), /Found 1 for 2 steps/)
  assert.throws(() => withInstructions(original, '\n'), /Found 0 for 2 steps/)
  assert.throws(() => withInstructions(original, '1\n2\n3'), /Found 3 for 2 steps/)
  assert.throws(() => withInstructions(original, 'New\nDone'), /Step 1 already has different/)
  assert.throws(() => withInstructions(original, 'Keep\n' + 'a'.repeat(2001)), /item 2 exceeds/)
  const applied = withInstructions(original, '- Keep\n- Done')
  assert.deepEqual(
    applied.steps.map((s) => s.note),
    ['Keep', 'Done'],
  )
  assert.equal(withInstructions(applied, '1. Keep\n2. Done'), applied)
  assert.equal(original.steps[1].note, '')
})
