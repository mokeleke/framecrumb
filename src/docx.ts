import { strToU8, zipSync, type Zippable } from 'fflate'
import { clock, stepTitle } from './model'
import { stamp } from './moment/timeline'
import { htmlEscape, type TourStep } from './tour'
import { REPOSITORY, type Locale } from './types'

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006'
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const EMU = 914400 // DrawingML units per inch
type Settings = { locale: Locale; credit: boolean; preciseTimes?: boolean }

// XML 1.0 excludes control bytes and unpaired surrogates. Keep user content
// inside text runs or escaped alt text, never in field codes or relationships.
function escape(value: string) {
  return htmlEscape(value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd'))
}

function run(value: string) {
  const body = escape(value)
    .split(/(\r\n?|\n|\t)/)
    .map((s, i) => (i % 2 ? (s === '\t' ? '<w:tab/>' : '<w:br/>') : `<w:t xml:space="preserve">${s}</w:t>`))
    .join('')
  return `<w:r>${body}</w:r>`
}

function paragraph(style: string, contents: string, flow = '') {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${flow}</w:pPr>${contents}</w:p>`
}

function instruction(note: string) {
  // Writer can leave a heading alone on a page if the following text and
  // screenshot won't fit together. Keep short captions attached, but let
  // longer notes flow across pages, even with a tall phone screenshot.
  // Budget about 36 full-width characters per line inside the page margins.
  const lines = note.split(/\r\n?|\n/).reduce((n, s) => n + Math.max(1, Math.ceil(s.length / 36)), 0)
  return paragraph('Instruction', run(note), lines > 6 ? '<w:keepNext w:val="0"/>' : '')
}

function styles(locale: Locale) {
  const lang = locale === 'zh' ? 'zh-CN' : 'en-US'
  const keep = '<w:keepNext/><w:keepLines/>'
  const center = '<w:jc w:val="center"/>'
  const style = (id: string, name: string, p: string, font: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${font}</w:rPr></w:style>`
  return `<w:styles xmlns:w="${word}">
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
      <w:name w:val="Normal"/><w:qFormat/>
      <w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr>
      <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="SimSun"/><w:color w:val="000000"/><w:sz w:val="24"/><w:lang w:val="${lang}" w:eastAsia="zh-CN"/></w:rPr>
    </w:style>
    ${style('Title', 'Title', keep, '<w:b/><w:sz w:val="36"/>')}
    ${style('Heading1', 'heading 1', keep + '<w:spacing w:before="240"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="30"/>')}
    ${style('Instruction', 'Instruction', '<w:keepNext/>', '')}
    ${style('Screenshot', 'Screenshot', '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>' + center, '<w:sz w:val="20"/>')}
    ${style('Footer', 'footer', '<w:spacing w:after="0"/>' + center, '<w:color w:val="555555"/><w:sz w:val="20"/>')}
  </w:styles>`
}

function picture(frame: TourStep, index: number, single: boolean) {
  // Keep a pair of common laptop screenshots legible on a Letter page.
  // Portrait phones and single-step handouts get the full available height.
  const { width, height } = frame
  const maxHeight = single || width / height < 1.35 ? 6.4 : 3.1
  const ratio = Math.min(6.5 / width, maxHeight / height, 1 / 96)
  const size = `cx="${Math.max(1, Math.round(width * ratio * EMU))}" cy="${Math.max(1, Math.round(height * ratio * EMU))}"`
  const name = `id="${index}" name="Step ${index}"`
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
    <wp:extent ${size}/>
    <wp:docPr ${name} descr="${escape(frame.title)}"/>
    <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
    <a:graphic><a:graphicData uri="${drawing}/picture"><pic:pic>
      <pic:nvPicPr><pic:cNvPr ${name}/><pic:cNvPicPr/></pic:nvPicPr>
      <pic:blipFill><a:blip r:embed="image${index}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
      <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
    </pic:pic></a:graphicData></a:graphic>
  </wp:inline></w:drawing></w:r>`
}

function footer({ locale, credit }: Settings) {
  const page = '<w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>'
  const link = `<w:hyperlink r:id="credit"><w:r><w:rPr><w:color w:val="234F70"/><w:u w:val="single"/></w:rPr><w:t>Framecrumb</w:t></w:r></w:hyperlink>`
  const byline = locale === 'zh' ? run('使用 ') + link + run(' 制作') : run('Made with ') + link
  return `<w:ftr xmlns:w="${word}" xmlns:r="${office}">${paragraph('Footer', credit ? page + run('    ') + byline : page)}</w:ftr>`
}

function relationship(id: string, type: string, target: string) {
  return `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"${type === 'hyperlink' ? ' TargetMode="External"' : ''}/>`
}
function relationships(entries: string[]) {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries.join('')}</Relationships>`
}

const types = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="${mime}.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="${mime}.styles+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="${mime}.footer+xml"/>
</Types>`

// Only freshly baked, numbered PNGs enter the package. No input filenames,
// original pixels behind masks, project metadata, or linked images.
export function wordDocument(title: string, frames: TourStep[], screenshots: Uint8Array[], opt: Settings) {
  const files: Zippable = Object.create(null)
  const part = (name: string, value: string) => {
    files[name] = [strToU8(xml + value), { level: 6 }]
  }
  part('[Content_Types].xml', types)
  part('_rels/.rels', relationships([relationship('document', 'officeDocument', 'word/document.xml')]))
  part('word/styles.xml', styles(opt.locale))
  part('word/footer1.xml', footer(opt))
  if (opt.credit)
    part('word/_rels/footer1.xml.rels', relationships([relationship('credit', 'hyperlink', REPOSITORY)]))
  const links = [
    relationship('styles', 'styles', 'styles.xml'),
    relationship('footer', 'footer', 'footer1.xml'),
  ]
  let contents = paragraph('Title', run(title))
  for (const [i, frame] of frames.entries()) {
    const n = i + 1
    const path = `media/step-${String(n).padStart(2, '0')}.png`
    files['word/' + path] = screenshots[i]
    links.push(relationship('image' + n, 'image', path))
    const defaultTitle = stepTitle({ title: '' }, i, opt.locale)
    const heading = frame.title === defaultTitle ? frame.title : `${n}. ${frame.title}`
    const when =
      frame.time === null ? '' : ' (' + (opt.preciseTimes ? stamp(frame.time) : clock(frame.time)) + ')'
    contents += paragraph('Heading1', run(heading + when))
    if (frame.note) contents += instruction(frame.note)
    contents += paragraph('Screenshot', picture(frame, n, frames.length === 1))
  }
  part('word/_rels/document.xml.rels', relationships(links))
  part(
    'word/document.xml',
    `<w:document xmlns:w="${word}" xmlns:r="${office}" xmlns:wp="${drawing}/wordprocessingDrawing" xmlns:a="${drawing}/main" xmlns:pic="${drawing}/picture">
    <w:body>${contents}<w:sectPr>
      <w:footerReference w:type="default" r:id="footer"/>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr></w:body>
  </w:document>`,
  )
  // ZIP timestamps are part of the bytes compared by --check.
  const bytes = zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) })
  return new Blob([new Uint8Array(bytes)], { type: mime + '.document' })
}
