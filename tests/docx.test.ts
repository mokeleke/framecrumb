import test from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { wordDocument } from '../src/docx.ts'
import type { TourStep } from '../src/tour.ts'
import { REPOSITORY } from '../src/types.ts'

const tile: TourStep = {
  title: 'Click "open" & <review> 🧾',
  note: 'Line\t1\r\nLine 2 <w:fldSimple w:instr="PAGE"/>\u0000\u0003\udcff',
  src: 'private-input-filename',
  time: 3.153,
  width: 800,
  height: 500,
}
const sample = Uint8Array.of(11, 22, 33)

test('Word packages have stable dates, inert text and an optional fixed footer link', async () => {
  const create = () =>
    wordDocument('A & B > 0', [tile], [sample], { locale: 'en', credit: true, preciseTimes: true })
  const file = create()
  const bytes = new Uint8Array(await file.arrayBuffer())
  assert.equal(file.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.deepEqual(new Uint8Array(await create().arrayBuffer()), bytes)
  const parts = unzipSync(bytes)
  assert.deepEqual(
    Object.keys(parts).sort(),
    [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/_rels/footer1.xml.rels',
      'word/document.xml',
      'word/footer1.xml',
      'word/media/step-01.png',
      'word/styles.xml',
    ].sort(),
  )
  const body = strFromU8(parts['word/document.xml'])
  assert.ok(body.includes('A &amp; B &gt; 0'))
  assert.ok(body.includes('1. Click &quot;open&quot; &amp; &lt;review&gt; 🧾'))
  assert.match(body, /00:03\.153/)
  assert.ok(body.includes('Line</w:t><w:tab/><w:t xml:space="preserve">1</w:t><w:br/>'))
  assert.ok(body.includes('&lt;w:fldSimple w:instr=&quot;PAGE&quot;/&gt;���'))
  assert.doesNotMatch(body, /private-input|<w:fldSimple|<w:instrText|<w:object|<w:hyperlink/)
  assert.deepEqual(parts['word/media/step-01.png'], sample)
  assert.ok(
    strFromU8(parts['word/_rels/footer1.xml.rels']).includes(
      'Target="' + REPOSITORY + '" TargetMode="External"',
    ),
  )
  assert.match(strFromU8(parts['word/footer1.xml']), /PAGE/)
})

test('Word keeps image aspect ratios, omits disabled credits and avoids duplicate step numbers', async () => {
  const frames = [
    { ...tile, time: null, title: '第 1 步', note: '' },
    { ...tile, width: 390, height: 844, time: 2 },
  ]
  const file = wordDocument('检查', frames, [sample, sample], { locale: 'zh', credit: false })
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const body = strFromU8(parts['word/document.xml'])
  assert.doesNotMatch(body, /1\. 第 1 步|00:03/)
  assert.match(body, /第 1 步/)
  assert.match(body, /00:02\.0/)
  assert.equal((body.match(/w:val="Heading1"/g) ?? []).length, 2)
  assert.equal((body.match(/w:val="Instruction"/g) ?? []).length, 1)
  const pictures = Array.from(body.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g))
  assert.equal(pictures.length, 2)
  for (const [i, [, x, y]] of pictures.entries()) {
    assert.ok(Number(x) <= 6.5 * 914400 && Number(y) <= 6.4 * 914400)
    assert.ok(Math.abs(Number(x) / Number(y) - frames[i].width / frames[i].height) < 0.00001)
    assert.ok(body.includes('r:embed="image' + (i + 1) + '"'))
  }
  assert.ok(!('word/_rels/footer1.xml.rels' in parts))
  for (const part of Object.values(parts))
    assert.doesNotMatch(strFromU8(part), /TargetMode="External"|Framecrumb|github\.com/)
})

test('Word keeps short captions with their pictures and lets long instructions span pages', async () => {
  const long = '核对每一行的详细信息。'.repeat(180)
  const many = Array.from({ length: 12 }, (_, n) => String(n + 1)).join('\r\n')
  const steps = ['Open the menu.\nChoose Save.', long, many].map((note) => ({ ...tile, note }))
  const file = wordDocument(
    'Review',
    steps,
    steps.map(() => sample),
    { locale: 'zh', credit: false },
  )
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const body = strFromU8(parts['word/document.xml'])
  const notes = body.split('<w:p>').filter((p) => p.includes('w:val="Instruction"'))
  assert.equal(notes.length, 3)
  assert.match(strFromU8(parts['word/styles.xml']), /w:styleId="Instruction"[^]*?<w:pPr><w:keepNext\/>/)
  assert.doesNotMatch(notes[0], /w:keepNext/)
  for (const note of notes.slice(1)) assert.match(note, /<w:keepNext w:val="0"\/>/)
  assert.ok(notes[1].includes(long))
  assert.equal(notes[2].split('<w:br/>').length, 12)
})
