import assert from 'node:assert/strict'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

// Only for this repository's offline checklist. This does not sanitize arbitrary
// traces. In particular, the four synthetic JPEGs are included pixel for pixel.
export function checklistFixture(bytes) {
  const source = unzipSync(bytes)
  const events = strFromU8(source['trace.trace'])
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const shots = events.filter((event) => event.type === 'screencast-frame')
  const clicks = events.filter((event) => event.type === 'before' && event.method === 'click')
  assert.equal(shots.length, 4)
  assert.equal(clicks.length, 3)
  const relative = (time) => {
    const ms = Math.round(time - shots[0].timestamp)
    assert.ok(ms >= 0 && ms < 60000)
    return ms
  }
  const rows = [{ type: 'context-options', monotonicTime: 0 }]
  const files = {}
  const roles = ['tab', 'checkbox', 'tab']
  for (const [i, shot] of shots.entries()) {
    const file = 'screencast/task-' + (i + 1) + '.jpeg'
    assert.equal(shot.width, 800)
    assert.equal(shot.height, 500)
    assert.ok(shot.file.startsWith('screencast/'))
    const image = source[shot.file]
    assert.deepEqual([...image.slice(0, 3)], [255, 216, 255])
    assert.deepEqual([...image.slice(-2)], [255, 217])
    files[file] = image
    rows.push({
      type: 'screencast-frame',
      pageId: 'checklist',
      file,
      width: 800,
      height: 500,
      timestamp: relative(shot.timestamp),
    })
    if (i === clicks.length) break
    const click = clicks[i]
    const input = events.find((e) => e.type === 'input' && e.callId === click.callId)
    const after = events.find((e) => e.type === 'after' && e.callId === click.callId)
    const role = 'internal:role=' + roles[i]
    assert.ok(click.params.selector.startsWith(role + '['))
    assert.ok(shot.timestamp <= click.startTime && click.startTime < shots[i + 1].timestamp)
    assert.ok(input && after && !after.error)
    const { x, y } = input.point
    assert.ok(Number.isFinite(x) && x >= 0 && x < 800 && Number.isFinite(y) && y >= 0 && y < 500)
    const callId = 'click-' + (i + 1)
    rows.push(
      {
        type: 'before',
        callId,
        startTime: relative(click.startTime),
        class: 'Frame',
        method: 'click',
        params: { selector: role },
      },
      { type: 'input', callId, point: { x, y } },
      { type: 'after', callId, endTime: relative(after.endTime) },
    )
  }
  const manifest = rows.map((e) => JSON.stringify(e)).join('\n') + '\n'
  return zipSync({ 'trace.trace': strToU8(manifest), ...files }, { level: 9, mtime: new Date(2000, 0, 1) })
}
