import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { importTrace } from '../src/trace/index'
import { openArchive } from '../src/trace/archive'
import { readTimeline } from '../src/trace/events'
import { normalized } from '../src/trace/images'
import { selectSteps } from '../src/trace/steps'

const bytes = (rows: object[]) => strToU8(rows.map((event) => JSON.stringify(event)).join('\r\n'))
const blob = (data: Uint8Array) => new Blob([Uint8Array.from(data)])
const trace = (rows: object[]) => readTimeline(bytes(rows), () => true, 'en')
const cast = (pageId: string, timestamp: number, sha1: string) => ({
  type: 'screencast-frame',
  pageId,
  sha1,
  timestamp,
  width: 1200,
  height: 900,
})
const click = (startTime: number, callId = 'id', pageId?: string) => [
  {
    type: 'before',
    pageId,
    callId,
    startTime,
    method: 'click',
    title: 'SECRET',
    params: { selector: 'internal:role=link[name="SECRET"]' },
  },
  { type: 'input', callId, point: { x: 600, y: 300 } },
  { type: 'after', callId, endTime: startTime + 10 },
]

test('reads fractional timestamp filenames in Playwright 1.42 traces without accepting arbitrary paths', async () => {
  const name = 'page@abc-1798286478.89647.jpeg'
  const rows = [
    name,
    'page@abc-1798286478.89649.jpeg',
    'page@abc-old.name.jpeg',
    'nested/' + name,
    '../' + name,
    '/other.jpg',
    'page@abc..jpg',
    'page@abc-1.2.3.png',
  ]
  const timeline = await trace(rows.map((file, index) => cast('A', 100 + index, file)))
  assert.deepEqual(
    timeline.pages.get('A')?.map((shot) => shot.file),
    ['resources/' + name, 'resources/' + rows[1]],
  )
})

test('links legacy frame snapshot names to the correct tab and uses CSS coordinates', async () => {
  const timeline = await trace([
    { type: 'context-options', monotonicTime: 100, wallTime: 1700000000000 },
    cast('A', 104, 'early.jpeg'),
    cast('A', 117, 'before.jpeg'),
    cast('B', 118, 'other.jpeg'),
    ...click(120),
    {
      type: 'frame-snapshot',
      snapshot: { snapshotName: 'action-id', pageId: 'A', timestamp: 121, html: '<b>SECRET</b>' },
    },
    cast('A', 140, 'done.jpeg'),
    cast('B', 145, 'other-result.jpeg'),
  ])
  const steps = selectSteps([timeline], 24, 'en')
  assert.deepEqual(
    steps.map((s) => s.shot.file),
    ['resources/before.jpeg', 'resources/done.jpeg'],
  )
  assert.deepEqual(
    steps.map((s) => s.time),
    [0.021, 0.04],
  )
  assert.equal(steps[0].caption, 'Follow the link')
  assert.doesNotMatch(JSON.stringify(steps), /SECRET/)
  const raster = { originalWidth: 600, originalHeight: 450 }
  assert.deepEqual(normalized(steps[0].point, steps[0].shot, raster), { x: 0.5, y: 1 / 3 })
  assert.equal(normalized({ x: 1220, y: 100 }, steps[0].shot, raster), undefined)
})

test('aligns independent monotonic clocks and keeps call IDs isolated across contexts', async () => {
  const first = await trace([
    { type: 'context-options', monotonicTime: 20000, wallTime: 1700000000000 },
    cast('page', 20100, 'one.jpeg'),
    ...click(20200),
    cast('page', 20300, 'two.jpeg'),
  ])
  const second = await trace([
    { type: 'context-options', monotonicTime: 150, wallTime: 1700000001000 },
    cast('page', 250, 'three.jpeg'),
    ...click(350),
    cast('page', 450, 'four.jpeg'),
  ])
  const all = selectSteps([second, first], 48, 'en')
  assert.deepEqual(
    all.map((s) => s.time),
    [0.2, 0.3, 1.2, 1.3],
  )
  assert.deepEqual(
    selectSteps([second, first], 2, 'en').map((s) => s.time),
    [0.2, 1.3],
  )
  assert.equal(selectSteps([first], 1, 'en')[0].point?.x, 600)
})

test('suppresses stale click points only when the main viewport changed after its screenshot', async () => {
  const state = (timestamp: number, top?: string, extra: Record<string, unknown> = {}) => ({
    type: 'frame-snapshot',
    snapshot: {
      callId: 'wait',
      pageId: 'A',
      timestamp,
      isMainFrame: true,
      html: ['HTML', top ? { __playwright_scroll_top_: top } : {}],
      ...extra,
    },
  })
  const [before, input, after] = click(100, 'op', 'A')
  const evaluate = async (
    extra: ReturnType<typeof state>[],
    phase: Record<string, unknown> = { callId: 'op', phase: 'action' },
  ) =>
    selectSteps(
      [
        await trace([
          state(10),
          ...extra.filter((event) => event.snapshot.timestamp < 80),
          cast('A', 80, 'image.jpeg'),
          ...extra.filter((event) => event.snapshot.timestamp >= 80),
          before,
          input,
          state(104, '1876', phase),
          after,
          cast('A', 130, 'result.jpeg'),
        ]),
      ],
      48,
      'en',
    )
  for (const phase of [
    { callId: 'op', phase: 'action' },
    { callId: 'op', snapshotName: 'input@op' },
  ]) {
    const [auto, end] = await evaluate([], phase)
    assert.equal(auto.point, undefined)
    assert.equal(auto.caption, 'Page before scrolling')
    assert.equal(end.caption, 'Review the result')
    const [manual] = await evaluate([state(50, '1876'), state(56, undefined, { html: [[2, 3]] })], phase)
    assert.deepEqual(manual.point, { x: 600, y: 300 })
    const [lateAssertion] = await evaluate(
      [state(95, '1876', { callId: 'assertion', phase: 'before' })],
      phase,
    )
    assert.deepEqual(lateAssertion.point, { x: 600, y: 300 })
  }
  for (const attr of [
    { isMainFrame: false },
    { html: ['HTML', { __playwright_scroll_top_: 'invalid' }] },
    { html: [[2, 3]] },
  ]) {
    const [step] = await evaluate([], { callId: 'op', phase: 'action', ...attr })
    assert.deepEqual(step.point, { x: 600, y: 300 })
  }
})

test('skips check and uncheck on an already matching control without discarding real input', async () => {
  for (const method of ['check', 'uncheck']) {
    const [op, input, done] = click(30, 'cb', 'A')
    const before = { ...op, method }
    assert.equal((await trace([before, done])).actions.length, 0)
    assert.equal((await trace([before, input, done])).actions.length, 1)
    assert.equal((await trace([before, { ...done, point: { x: 12, y: 12 } }])).actions.length, 1)
  }
})

test('prefers explicit action screenshots and includes the destination of a popup', async () => {
  const timeline = await trace([
    cast('A', 10, 'old.jpeg'),
    ...click(120, 'id', 'A'),
    {
      type: 'screenshot',
      phase: 'before',
      callId: 'id',
      pageId: 'A',
      timestamp: 120,
      file: 'screenshots/id-before.png',
    },
    {
      type: 'screenshot',
      phase: 'action',
      callId: 'id',
      pageId: 'A',
      timestamp: 122,
      file: 'screenshots/id-action.png',
    },
    { type: 'event', method: 'page', params: { pageId: 'B', openerPageId: 'A' }, time: 130 },
    cast('B', 154, 'popup.jpeg'),
    cast('A', 155, 'old-tab.jpeg'),
  ])
  assert.deepEqual(
    selectSteps([timeline], 24, 'en').map((s) => s.shot.file),
    ['screenshots/id-action.png', 'resources/popup.jpeg'],
  )
})

test('does not put markers on stale, post-action, ambiguous or failed screenshots', async () => {
  const scenarios = [
    [cast('A', 1, 'old.jpeg'), ...click(18000), cast('A', 18030, 'after.jpeg')],
    [...click(10), cast('A', 13, 'only.jpeg')],
    [cast('A', 1, 'a.jpeg'), cast('B', 2, 'b.jpeg'), ...click(10)],
    [
      cast('A', 1, 'a.jpeg'),
      ...click(10).slice(0, 2),
      { type: 'after', callId: 'id', error: { message: 'SECRET' } },
    ],
  ]
  for (const events of scenarios) {
    const steps = selectSteps([await trace(events)], 24, 'en')
    assert.ok(steps.length)
    assert.ok(steps.every((s) => !s.point && !s.caption.includes('SECRET')))
  }
})

test('handles missing screenshots, non-trace ZIPs, malformed JSON and cancellation without echoing content', async () => {
  const empty = blob(zipSync({ 'trace.trace': bytes(click(10)), 'trace.network': strToU8('SECRET') }))
  await assert.rejects(importTrace(empty), /screenshots: true/)
  await assert.rejects(importTrace(empty, { locale: 'zh' }), /没有找到可用的截图/)
  await assert.rejects(
    importTrace(blob(zipSync({ 'report.html': strToU8('SECRET') }))),
    /no Playwright trace/,
  )
  await assert.rejects(
    importTrace(blob(zipSync({ 'trace.trace': strToU8('{SECRET') }))),
    (error) =>
      error instanceof Error && !error.message.includes('SECRET') && error.message.includes('damaged'),
  )
  await assert.rejects(importTrace(new Blob(['broken ZIP'])), /damaged/)
  await assert.rejects(importTrace(empty, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.deepEqual(await importTrace(empty, { maxSteps: 0 }), [])
})

test('enforces ZIP limits on both declared and actual output, rejects paths and CRC mismatches', async () => {
  const fakeLarge = new Blob()
  Object.defineProperty(fakeLarge, 'size', { value: 129 * 1024 * 1024 })
  await assert.rejects(importTrace(fakeLarge), /safe import limits/)
  await assert.rejects(
    importTrace(blob(zipSync({ 'trace.trace': new Uint8Array(2 ** 20) }))),
    /safe import limits/,
  )
  await assert.rejects(importTrace(blob(zipSync({ '../trace.trace': bytes([]) }))), /damaged/)
  const forged = zipSync({ 'trace.trace': new Uint8Array(200000) })
  const view = new DataView(forged.buffer, forged.byteOffset, forged.length)
  const directory = view.getUint32(forged.length - 6, true)
  view.setUint32(directory + 24, 128, true)
  await assert.rejects(importTrace(blob(forged)), /safe import limits/)
  const broken = zipSync({ 'trace.trace': bytes(click(10)) }, { level: 0 })
  broken[45] ^= 1
  await assert.rejects(importTrace(blob(broken)), /damaged/)
})

test('never inflates large unrelated resources or test runner events', async () => {
  const manifest = bytes([cast('A', 8, 'one.jpeg'), ...click(10)])
  const archive = await openArchive(
    blob(
      zipSync({
        '0-trace.trace': manifest,
        'test.trace': strToU8('SECRET'),
        'resources/huge.html': new Uint8Array(2 ** 20),
        'trace.network': strToU8('SECRET'),
      }),
    ),
  )
  assert.deepEqual(archive.manifests, ['0-trace.trace'])
  assert.deepEqual(await archive.read(archive.manifests[0]), manifest)
})
