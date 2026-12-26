import type { Locale, Point } from '../types'
import { checkAbort, TraceProblem } from './archive'

export type Shot = {
  file: string
  at: number
  width?: number
  height?: number
}

type Action = {
  start: number
  end?: number
  input?: number
  page?: string
  point?: Point
  label: string
  navigation?: boolean
  toggle?: boolean
  scrolledAt?: number
  before?: Shot
  after?: Shot
}

export type Timeline = {
  origin?: number
  wallTime?: number
  pages: Map<string, Shot[]>
  popups: Map<string, { opener: string; at: number }>
  actions: Action[]
}

// Only captions from this vocabulary can leave the parser. In particular,
// titles, selectors, log messages, key sequences and form values are private.
function describe(method: unknown, params: Row, locale: Locale) {
  const t = (en: string, zh: string) => (locale === 'zh' ? zh : en)
  switch (method) {
    case 'goto':
      return t('Open the page', '打开页面')
    case 'reload':
      return t('Reload the page', '刷新页面')
    case 'goBack':
      return t('Go back', '返回上一页')
    case 'goForward':
      return t('Go forward', '前往下一页')
    case 'click':
    case 'mouseClick':
      if (params.button === 'right') return t('Right-click the control', '右键单击控件')
      if (params.clickCount === 2) return t('Double-click the control', '双击控件')
      switch (typeof params.selector === 'string' && /^internal:role=([a-z]+)\b/.exec(params.selector)?.[1]) {
        case 'button':
          return t('Click the button', '点击按钮')
        case 'link':
          return t('Follow the link', '点击链接')
        case 'tab':
          return t('Switch tabs', '切换标签页')
        case 'checkbox':
          return t('Toggle the checkbox', '切换复选框状态')
        case 'menuitem':
          return t('Choose a menu item', '选择菜单项')
        case 'textbox':
          return t('Click the text field', '点击输入框')
        default:
          return t('Click the control', '点击控件')
      }
    case 'dblclick':
    case 'mouseDblClick':
      return t('Double-click the control', '双击控件')
    case 'tap':
    case 'touchscreenTap':
      return t('Tap the control', '轻触控件')
    case 'hover':
      return t('Hover over the control', '将指针移到控件上')
    case 'dragAndDrop':
      return t('Drag the item', '拖动项目')
    case 'fill':
      return t('Fill in the field', '填写输入框')
    case 'type':
    case 'keyboardType':
    case 'keyboardInsertText':
      return t('Enter text', '输入文字')
    case 'press':
    case 'keyboardPress':
      if (params.key === 'Enter') return t('Press Enter', '按下回车键')
      if (params.key === 'Escape') return t('Press Escape', '按下 Esc 键')
      if (params.key === 'Tab') return t('Press Tab', '按下 Tab 键')
      return t('Press a key', '按下按键')
    case 'check':
      return t('Select the checkbox', '勾选复选框')
    case 'uncheck':
      return t('Clear the checkbox', '取消勾选')
    case 'selectOption':
      return t('Choose an option', '选择选项')
    case 'setInputFiles':
      return t('Choose a file', '选择文件')
    default:
      return undefined
  }
}

type Row = Record<string, unknown>
const row = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const number = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e14 ? v : undefined
const id = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : undefined)

function position(value: unknown, box: boolean = false): Point | undefined {
  const { x, y, width, height } = row(value)
  if (typeof x !== 'number' || typeof y !== 'number') return
  if (!box) return { x, y }
  if (typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0)
    return { x: x + width / 2, y: y + height / 2 }
}

function imageFile(event: Row) {
  // Playwright v10 moved filmstrip files out of resources/ and replaced sha1.
  const file = id(event.file) ?? (id(event.sha1) ? 'resources/' + event.sha1 : '')
  // Older screencasts put a fractional timestamp before the JPEG extension.
  return /^(?:resources|screenshots|screencast)\/[a-zA-Z0-9_@-]+(?:(?:\.\d+)?\.(?:png|jpe?g))?$/i.test(file)
    ? file
    : undefined
}

// Only compare the two recorded root offsets on full, top-level snapshots.
// Do not walk the DOM, resolve snapshot references, or keep attribute values.
function rootScroll(meta: Row) {
  if (meta.isMainFrame !== true || !Array.isArray(meta.html) || meta.html[0] !== 'HTML') return
  const attrs = row(meta.html[1])
  const offset = (v: unknown) => {
    if (v === undefined) return 0
    if (typeof v === 'string' && /^-?\d{1,10}(?:\.\d{1,16})?$/.test(v)) return Number(v)
    if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e10) return v
  }
  const x = offset(attrs.__playwright_scroll_left_)
  const y = offset(attrs.__playwright_scroll_top_)
  if (x !== undefined && y !== undefined) return { x, y }
}

export async function readTimeline(
  bytes: Uint8Array,
  has: (file: string) => boolean,
  locale: Locale,
  signal?: AbortSignal,
): Promise<Timeline> {
  const timeline: Timeline = { pages: new Map(), popups: new Map(), actions: [] }
  const calls = new Map<string, Action>()
  const offsets = new Map<string, Point>()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let last = 0
  let rows = 0
  let checkpoint = 0
  for (let i = 0; i < bytes.length;) {
    if (++rows > 150000) throw new TraceProblem('limit')
    if (i - checkpoint >= 2 * 1024 * 1024 || rows % 4000 === 0) {
      checkpoint = i
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    checkAbort(signal)
    const lf = bytes.indexOf(10, i)
    const line = bytes.subarray(i, lf === -1 ? bytes.length : lf)
    i += line.length + 1
    // Embedded snapshots can be very large. Avoid parsing multi-MiB DOM trees.
    if (line.length > 2 * 1024 * 1024) continue
    const json = decoder.decode(line).trim()
    if (!json) continue
    const event = row(JSON.parse(json))
    const params = row(event.params)
    const at = number(event.timestamp) ?? number(event.time)
    last = at ?? number(event.startTime) ?? number(event.endTime) ?? last
    if (event.type === 'context-options') {
      timeline.origin = number(event.monotonicTime)
      timeline.wallTime = number(event.wallTime)
      continue
    }
    if (event.type === 'event' && event.method === 'page') {
      const page = id(params.pageId)
      const opener = id(params.openerPageId)
      if (page && opener && at !== undefined) timeline.popups.set(page, { opener, at })
      continue
    }
    if (event.type === 'screencast-frame') {
      const file = imageFile(event)
      const page = id(event.pageId) ?? 'default'
      if (at === undefined || !file || !has(file)) continue
      const shots = timeline.pages.get(page) ?? []
      shots.push({ file, at, width: number(event.width), height: number(event.height) })
      timeline.pages.set(page, shots)
      continue
    }
    // The page id may appear only on the snapshot. Scrolls can also occur
    // in between actions, including during waits and assertions.
    const meta = event.type === 'frame-snapshot' ? row(event.snapshot) : event
    const legacy = id(meta.snapshotName)?.match(/^(before|action|input|after)[-@](.+)$/)
    const page = id(meta.pageId)
    const stamp = number(meta.timestamp)
    let changedViewport = false
    if (event.type === 'frame-snapshot' && page && stamp !== undefined) {
      const scroll = rootScroll(meta)
      if (scroll) {
        const previous = offsets.get(page)
        changedViewport = !!previous && (previous.x !== scroll.x || previous.y !== scroll.y)
        offsets.set(page, scroll)
      }
    }
    const callId = id(meta.callId) ?? legacy?.[2]
    if (!callId) continue
    if (event.type === 'before') {
      const start = number(event.startTime)
      const label = describe(event.method, params, locale)
      if (!label || start === undefined || params.trial === true || event.class === 'APIRequestContext')
        continue
      const navigation = ['goto', 'reload', 'goBack', 'goForward'].includes(event.method as string)
      const point =
        event.method === 'mouseClick' || event.method === 'touchscreenTap' ? position(params) : undefined
      const toggle = event.method === 'check' || event.method === 'uncheck'
      calls.set(callId, { start, page, label, point, navigation, toggle })
      continue
    }
    const action = calls.get(callId)
    if (!action) continue
    if (page) action.page = page
    if (event.type === 'input') {
      action.point = position(event.point) ?? position(event.box, true) ?? action.point
      action.input = Math.max(action.start, at ?? last)
    } else if (event.type === 'after') {
      if (event.error) calls.delete(callId)
      else {
        action.end = number(event.endTime)
        action.point ??= position(event.point)
      }
    } else if (event.type === 'frame-snapshot' || event.type === 'screenshot') {
      const phase = id(meta.phase) ?? legacy?.[1]
      if ((phase === 'action' || phase === 'input') && stamp !== undefined) {
        action.input = stamp
        // A preceding assertion can first report an earlier manual scroll
        // after a correct frame has already arrived. Only act on a change
        // first observed in the interaction itself.
        if (changedViewport) action.scrolledAt = stamp
      }
      if (event.type !== 'screenshot' || stamp === undefined) continue
      const file = imageFile(event)
      if (!file || !has(file)) continue
      const shot = { file, at: stamp }
      if (phase === 'after') action.after = shot
      if (phase === 'action' || (phase === 'before' && !action.before)) action.before = shot
    }
  }
  // A successful check() can return immediately when the checkbox is
  // already selected. Require a recorded interaction for a toggle step.
  timeline.actions = [...calls.values()].filter(
    (a) => a.end !== undefined && a.end >= a.start && (!a.toggle || a.input !== undefined || !!a.point),
  )
  timeline.actions.sort((a, b) => a.start - b.start)
  for (const shots of timeline.pages.values()) shots.sort((a, b) => a.at - b.at)
  return timeline
}
