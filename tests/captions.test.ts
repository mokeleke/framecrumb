import assert from 'node:assert/strict'
import test from 'node:test'
import { mapCaptions } from '../src/captions/index.ts'

function srt(...entries: [from: number, to: number, value: string][]) {
  function stamp(seconds: number) {
    const value = new Date(Math.round(seconds * 1000)).toISOString()
    return value.slice(11, 23).replace('.', ',')
  }
  return entries
    .map(([from, to, value], i) => [String(i + 1), stamp(from) + ' --> ' + stamp(to), value].join('\n'))
    .join('\n\n')
}

test('SRT handles BOM, CRLF, wrapped text, numerals and out-of-order cues', () => {
  const src =
    '\ufeff' +
    srt([4.3, 5.8, 'Choose <b>Save</b>.'], [0, 1.5, 'First, open\nthe folder.'], [1.5, 2, '2026']).replace(
      /\n/g,
      '\r\n',
    )
  assert.deepEqual(mapCaptions(src, [1, 5]), {
    notes: ['First, open the folder.\n2026', 'Choose Save.'],
    cues: 3,
    unmatched: 0,
    truncated: 0,
  })
})

test('VTT reads visible text only and discards settings, IDs, annotations and inline timings', () => {
  const src = [
    '\ufeffWEBVTT - private heading\nKind: captions\nLanguage: en',
    'server-private-id\n00:00.000 --> 00:01.500 line:10% align:start\n<v Unpublished Name><c.green>Open</c> <00:00.500>Settings &amp; tools.</v>',
    '00:01.500 --> 00:02.400 position:12%\n<lang en><i>Click</i> &quot;Save&quot;&#33;</lang>',
    'track 3\n01:02:03.400 --> 01:02:04.550 region:secret\n<ruby>漢<rt>private reading</rt></ruby>字&#x3002;',
  ].join('\n\n')
  assert.deepEqual(mapCaptions(src, [1, 3724]).notes, ['Open Settings & tools.\nClick "Save"!', '漢字。'])
})

test('comments, styling, metadata, cue IDs and disguised note blocks never enter a note', () => {
  const src = [
    'WEBVTT',
    'NOTE author@example.invalid\n00:00.000 --> 00:01.000\nPRIVATE',
    'STYLE\n00:00.000 --> 00:01.000\nPRIVATE',
    'REGION\n00:00.000 --> 00:01.000\nPRIVATE',
    'X-TIMESTAMP-MAP=LOCAL:00:00.000,MPEGTS:12345',
    '00:00.000 --> 00:01.000\n{"key":"PRIVATE"}',
    '00:00.000 --> 00:01.000\n[{"key":"PRIVATE"}]',
    'local-id\n00:00.000 --> 00:01.000\nVisible.\nNOTE internal\nPRIVATE',
    '00:02.000 --> 00:03.000\nAccess_Token: PRIVATE\nPRIVATE',
    '00:03.000 --> 00:04.000\n&#78;OTE internal\nPRIVATE',
  ].join('\n\n')
  assert.deepEqual(mapCaptions(src, [1]), { notes: ['Visible.'], cues: 1, unmatched: 0, truncated: 0 })
})

test('rejects declared metadata tracks even if their cues look like ordinary prose', () => {
  for (const header of ['WEBVTT\nKind: metadata', 'WEBVTT Metadata', 'WEBVTT\nKind: chapters']) {
    assert.throws(
      () => mapCaptions(header + '\n\n00:00.000 --> 00:01.000\nConfidential', [1]),
      /caption track/,
    )
  }
})

test('unsafe HTML, entities and malformed tags are discarded without using a DOM', () => {
  const src = srt(
    [0, 0.4, '<script>alert(1)</script>'],
    [0.4, 0.7, '&lt;img src=x onerror=alert(1)&gt;'],
    [0.7, 1.1, '<v Private Speaker'],
    [1.1, 2.1, '<!-- hidden comment -->'],
    [2.1, 3.1, '{\\an8}<font color="#abc">5 &lt; 7 &amp; 8 &gt; 2</font>'],
  )
  assert.deepEqual(mapCaptions(src, [1]).notes, ['5 < 7 & 8 > 2'])
})

test('overlapping roll-up captions retain new words once, including across steps', () => {
  const src = srt(
    [0, 1.4, 'Open'],
    [0.6, 1.5, 'Open the file'],
    [1.4, 2.3, 'Open the file\nand click'],
    [2.2, 3, 'and click\nSave'],
    [2.8, 3.2, 'Save.'],
    [2.9, 3.3, 'Save.'],
  )
  const out = mapCaptions(src, [0.8, 2.8])
  assert.deepEqual(out, { notes: ['Open the file', 'and click Save.'], cues: 6, unmatched: 0, truncated: 0 })
})

test('coincident speakers and repeated instructions after a pause are retained', () => {
  const src = srt([0, 2, 'Save.'], [0.1, 1.9, '保存。'], [0.2, 1.7, 'Save.'], [3.5, 4.9, 'Save.'])
  assert.deepEqual(mapCaptions(src, [1, 4]).notes, ['Save.\n保存。', 'Save.'])
})

test('Chinese punctuation and partial overlaps avoid duplicate words or extra spaces', () => {
  const src = srt(
    [0, 1.2, '打开\n设置'],
    [1, 2.4, '设置\n然后点击'],
    [2.2, 3.5, '然后点击保存。'],
    [3.6, 4.5, '完成！\n完成！'],
  )
  assert.deepEqual(mapCaptions(src, [2], 'zh').notes, ['打开设置然后点击保存。\n完成！'])
})

test('avoids stripping partial Latin words, and starts a new sentence after a pause', () => {
  const src = srt([0, 1, 'Click in'], [0.9, 2, 'input fields'], [3.5, 4.2, 'Browse again'])
  assert.deepEqual(mapCaptions(src, [2]).notes, ['Click in input fields\nBrowse again'])
})

test('each cue uses its nearest midpoint, with earlier ties and stable duplicate times', () => {
  const src = srt([0, 2, 'Left.'], [1.999, 2.003, 'Right.'], [3, 5, 'Final.'])
  const times = Object.freeze([0, 0, 2, 4])
  assert.deepEqual(mapCaptions(src, times).notes, ['Left.', '', 'Right.', 'Final.'])
  assert.deepEqual(mapCaptions(src, []), { notes: [], cues: 3, unmatched: 3, truncated: 0 })
})

test('outside cues and long gaps remain unmatched at millisecond precision', () => {
  const src = srt(
    [0, 1, 'Outside.'],
    [7.999, 8.5, 'Before.'],
    [8, 9, 'First.'],
    [49, 51, 'Edge.'],
    [49.001, 51.001, 'No anchor.'],
    [110, 112, 'Last.'],
    [111, 112.001, 'After.'],
    [0, 9999, 'Wrong movie.'],
  )
  assert.deepEqual(mapCaptions(src, [20, 100]), {
    notes: ['First.\nEdge.', 'Last.'],
    cues: 8,
    unmatched: 5,
    truncated: 0,
  })
})

test('malformed timestamps and undelimited blocks are not treated as captions', () => {
  const src = [
    '0\n00:00:99,100 --> 00:02:00,000\nBad seconds',
    '1\n00:62:00,000 --> 01:00:00,000\nBad minutes',
    '2\n00:00:01,000 --> 00:00:01,000\nZero',
    '3\n00:00:03,000 --> 00:00:02,000\nBackwards',
    '4\n-00:00:01,000 --> 00:00:02,000\nNegative',
    '5\n00:00:01,000 --> 00:00:02,000\nMixed\n00:00:03,000 --> 00:00:04,000\nSecond',
    '6\n00:00:03,000 --> 00:00:04,000\nFine',
  ].join('\r\n \r\n')
  assert.deepEqual(mapCaptions(src, [2]), { notes: ['Fine'], cues: 1, unmatched: 0, truncated: 0 })
})

test('empty, undecodable or oversized input and invalid anchors give localized errors', () => {
  assert.throws(() => mapCaptions('', [1]), /SRT/)
  assert.throws(() => mapCaptions('WEBVTT\n\nNOTE not a caption', [1], 'zh'), /字幕/)
  assert.throws(() => mapCaptions('\0bad', [1]), /UTF-8/)
  assert.throws(() => mapCaptions('x'.repeat(4 * 1024 * 1024 + 1), [1]), /4 MiB/)
  const valid = srt([0, 2, 'Hello'])
  for (const times of [[3, 2], [NaN], [Infinity], [-0.00001]]) {
    assert.throws(() => mapCaptions(valid, times, 'zh'), /秒数/)
  }
})

test('the note limit is per step, counts once and never splits a surrogate pair', () => {
  const src = srt(
    [0, 1, 'x'.repeat(1998) + '🐝 more'],
    [1, 2, 'additional text'],
    [4, 5, 'z'.repeat(2000)],
    [6, 7, '野'.repeat(2010)],
  )
  const out = mapCaptions(src, [0, 4, 7])
  assert.equal(out.truncated, 2)
  assert.equal(out.notes[0], 'x'.repeat(1998) + '…')
  assert.equal(out.notes[1], 'z'.repeat(2000))
  assert.equal(out.notes[2], '野'.repeat(1999) + '…')
  assert.ok(out.notes.every((note) => note.length <= 2000))
})
