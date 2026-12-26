import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { CopyPlus, Trash2 } from 'lucide-react'
import { bilingual, clamp, hitMark, rectFrom, shiftMark } from './model'
import { ACCENT, MASK_COLOR } from './images'
import type { Locale, Mark, Point, Step, Tool } from './types'

type Item = number | 'pin' | null
type Drag = { start: Point; item: Item; draw?: Tool; resize?: Point; pointer: number }
interface Props {
  step: Step
  order: number
  tool: Tool
  locale: Locale
  setTool: (tool: Tool) => void
  patch: (patch: Partial<Step>, group?: string) => void
  repeat: (mark: Mark) => void
  multiple: boolean
}

function Shape({ mark, focused, w, h }: { mark: Mark; focused: boolean; w: number; h: number }) {
  const x = mark.x * w,
    y = mark.y * h,
    px = Math.max(2, Math.min(w, h) * 0.006)
  const handle = (x: number, y: number) => (
    <rect
      x={x - px * 1.05}
      y={y - px * 1.05}
      width={px * 2.1}
      height={px * 2.1}
      fill="#fff"
      stroke="#2371db"
      strokeWidth={px * 0.35}
      rx={px * 0.45}
    />
  )
  if (mark.kind === 'arrow') {
    const end = { x: mark.end.x * w, y: mark.end.y * h }
    const dx = end.x - x,
      dy = end.y - y
    const len = Math.hypot(dx, dy),
      a = Math.min(len * 0.6, px * 4.8)
    return (
      <g>
        <path
          fill={ACCENT}
          stroke="white"
          strokeLinejoin="round"
          strokeWidth={px * 0.55}
          transform={`translate(${x} ${y}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
          d={`M0 ${-px / 2} L${len - a} ${-px * 0.64} L${len - 1.14 * a} ${-a * 0.53} L${len} 0 L${len - 1.14 * a} ${a * 0.53} L${len - a} ${px * 0.64} L0 ${px / 2} Z`}
        />
        {focused && (
          <>
            {handle(x, y)}
            {handle(end.x, end.y)}
          </>
        )}
      </g>
    )
  }
  const dims = { x, y, width: mark.w * w, height: mark.h * h }
  return (
    <g>
      {mark.kind === 'mask' ? (
        <rect {...dims} fill={MASK_COLOR} />
      ) : (
        <>
          <rect {...dims} fill="none" stroke="white" rx={px * 2} strokeWidth={px * 1.65} />
          <rect {...dims} fill="none" stroke={ACCENT} rx={px * 2} strokeWidth={px} />
        </>
      )}
      {focused && (
        <>
          <rect
            {...dims}
            fill="none"
            stroke="#2674dd"
            strokeWidth={px * 0.4}
            strokeDasharray={px * 1.45 + ' ' + px * 0.7}
          />
          {handle(x, y)}
          {handle(x + dims.width, y)}
          {handle(x, y + dims.height)}
          {handle(x + dims.width, y + dims.height)}
        </>
      )}
    </g>
  )
}

export function Stage({ step, order, tool, setTool, patch, locale, repeat, multiple }: Props) {
  const t = bilingual(locale)
  const area = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [selected, select] = useState<Item>(null)
  const [draft, setDraft] = useState<Partial<Step> | null>(null)
  const [zoomed, setZoom] = useState(false)
  const { width: w, height: h } = step
  const markCount = step.marks.length + (step.burned?.length ?? 0)
  const aspect = w / h
  const pin = draft?.pin ?? step.pin
  const marks = draft?.marks ?? step.marks
  const focused = typeof selected === 'number' ? marks[selected] : null
  const hasSelection = !!focused || (selected === 'pin' && !!pin)

  useEffect(() => {
    if (tool !== 'select') {
      select(null)
      area.current?.focus({ preventScroll: true })
    }
  }, [tool])
  useEffect(() => {
    function key(e: globalThis.KeyboardEvent) {
      if (
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement).matches('input,textarea,select,[contenteditable]')
      )
        return
      if (e.key === 'Escape') {
        select(null)
        setDraft(null)
        drag.current = null
        setTool('select')
        setZoom(false)
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && hasSelection) {
        e.preventDefault()
        erase()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function erase() {
    if (selected === 'pin') patch({ pin: undefined })
    else if (typeof selected === 'number') patch({ marks: step.marks.filter((_, i) => i !== selected) })
    select(null)
    area.current?.focus()
  }
  function coords(e: PointerEvent) {
    const r = area.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  function find(p: Point) {
    const tol = Math.min(0.09, Math.max(10 / area.current!.clientWidth, 0.023))
    const close = (q: Point) => Math.hypot(p.x - q.x, (p.y - q.y) / aspect) < tol
    if (pin && close(pin)) return { item: 'pin' as const }
    if (focused && typeof selected === 'number') {
      const m = focused,
        a = { x: m.x, y: m.y },
        b = m.kind === 'arrow' ? m.end : { x: a.x + m.w, y: a.y + m.h }
      if (close(a)) return { item: selected, resize: b }
      if (close(b)) return { item: selected, resize: a }
      if (m.kind !== 'arrow') {
        const c = { x: a.x, y: b.y },
          d = { x: b.x, y: a.y }
        if (close(c)) return { item: selected, resize: d }
        if (close(d)) return { item: selected, resize: c }
      }
    }
    for (let i = marks.length - 1; i >= 0; i--) if (hitMark(marks[i], p, aspect, tol)) return { item: i }
    return { item: null }
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    const p = coords(e)
    area.current?.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tool === 'select') {
      const match = find(p)
      select(match.item)
      drag.current = { ...match, start: p, pointer: e.pointerId }
    } else if (tool === 'pin') {
      drag.current = { item: 'pin', start: p, draw: 'pin', pointer: e.pointerId }
      setDraft({ pin: p })
    } else if (markCount < 128) {
      drag.current = { item: step.marks.length, start: p, draw: tool, pointer: e.pointerId }
    }
  }
  function modified(d: Drag, p: Point): Partial<Step> | null {
    const { item, start, draw, resize } = d
    if (item === null) return null
    const diff = { x: p.x - start.x, y: p.y - start.y }
    if (item === 'pin') {
      if (draw || !step.pin) return { pin: p }
      return { pin: { x: clamp(step.pin.x + diff.x), y: clamp(step.pin.y + diff.y) } }
    }
    const marks = [...step.marks]
    const m = marks[item],
      kind = draw ?? m.kind
    if (draw || resize) {
      const a = resize ?? start
      if (kind === 'arrow') {
        if (Math.hypot((a.x - p.x) * w, (a.y - p.y) * h) < Math.min(w, h) * 0.025) return null
        marks[item] =
          resize && Math.abs(resize.x - m.x) + Math.abs(resize.y - m.y) > 0.000001
            ? { kind, x: p.x, y: p.y, end: a }
            : { kind, x: a.x, y: a.y, end: p }
      } else if (kind === 'mask' || kind === 'box') {
        const rect = rectFrom(a, p)
        if (rect.w < 0.003 || rect.h < 0.003) return null
        marks[item] = { kind, ...rect }
      }
    } else {
      if (Math.hypot(diff.x, diff.y) < 0.0008) return null
      marks[item] = shiftMark(m, diff)
    }
    return { marks }
  }
  function update(e: PointerEvent<HTMLDivElement>, commit = false) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const next = modified(d, coords(e))
    if (!commit) {
      setDraft(next)
      return
    }
    drag.current = null
    if (next) {
      patch(next)
      setTool('select')
      select(d.item)
    }
    setDraft(null)
  }
  function keys(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.altKey || drag.current) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.repeat || e.ctrlKey || e.metaKey) return
      if (tool === 'select') {
        const items: Item[] = marks.map((_, i) => i)
        if (pin) items.unshift('pin')
        if (!items.length) return
        const current = items.indexOf(selected)
        const next = e.shiftKey
          ? current < 1
            ? items.length - 1
            : current - 1
          : (current + 1) % items.length
        select(items[next])
        return
      }
      if (tool === 'pin') {
        if (!pin) patch({ pin: step.hint ?? { x: 0.5, y: 0.5 } })
        select('pin')
      } else {
        if (markCount >= 128) return
        const mark: Mark =
          tool === 'arrow'
            ? { kind: tool, x: 0.4, y: 0.6, end: { x: 0.6, y: 0.4 } }
            : { kind: tool, x: 0.4, y: 0.45, w: 0.2, h: 0.1 }
        patch({ marks: [...marks, mark] })
        select(marks.length)
      }
      setTool('select')
      return
    }
    if (!e.key.startsWith('Arrow') || !hasSelection) return
    const amount = e.shiftKey ? 10 : 1
    const x = amount * Number(e.key === 'ArrowRight') - amount * Number(e.key === 'ArrowLeft')
    const y = amount * Number(e.key === 'ArrowDown') - amount * Number(e.key === 'ArrowUp')
    const delta = { x: x / w, y: y / h }
    if (e.ctrlKey || e.metaKey) {
      if (!focused || typeof selected !== 'number') return
      const anchor = { x: focused.x, y: focused.y }
      const end =
        focused.kind === 'arrow' ? focused.end : { x: anchor.x + focused.w, y: anchor.y + focused.h }
      const target = { x: clamp(end.x + delta.x), y: clamp(end.y + delta.y) }
      // Reuse the pointer resize constraints, keeping the top left of a box fixed.
      if (focused.kind === 'arrow' || (target.x > anchor.x && target.y > anchor.y)) {
        const next = modified({ item: selected, start: end, resize: anchor, pointer: -1 }, target)
        if (next) patch(next, 'resize-' + selected)
      }
    } else if (selected === 'pin' && pin)
      patch({ pin: { x: clamp(pin.x + delta.x), y: clamp(pin.y + delta.y) } }, 'nudge-pin')
    else if (focused)
      patch({ marks: marks.map((m, i) => (i === selected ? shiftMark(m, delta) : m)) }, 'nudge-' + selected)
    e.preventDefault()
    e.stopPropagation()
  }
  const help = {
    select: t('Select a mark to move or resize it.', '选中标记后可移动或调整大小。'),
    pin: t('Click where the reader should go next.', '点击画面，标记读者下一步需要操作的位置。'),
    box: t('Drag a box around a detail.', '在画面上拖出高亮框。'),
    arrow: t('Drag toward the detail you want to show.', '拖动画出指向目标的箭头。'),
    mask: t(
      'Drag over private details. Covered pixels are removed on export.',
      '拖选隐私内容。导出时，所选区域将替换为实色像素。',
    ),
  }[tool]
  const at = (p: Point) => `${Math.round(p.x * w)}, ${Math.round(p.y * h)}`
  const selection = focused
    ? focused.kind === 'arrow'
      ? t('Arrow', '箭头') + ' · ' + at(focused) + ' → ' + at(focused.end)
      : (focused.kind === 'box' ? t('Box', '框选') : t('Redaction', '遮挡')) +
        ' · ' +
        at(focused) +
        ` · ${Math.round(focused.w * w)} × ${Math.round(focused.h * h)}`
    : selected === 'pin' && pin
      ? t('Hotspot', '点击点') + ' · ' + at(pin)
      : ''
  return (
    <div className={'stage ' + (zoomed ? 'zoomed' : '')}>
      <span className="visually-hidden" id="stage-keys">
        {t(
          'Enter adds or selects a mark. Arrows move it. Control and arrows resize it. Press ? for shortcuts.',
          '按回车添加或选择标记，方向键移动，按住 Control 并用方向键调整大小。按问号查看快捷键。',
        )}
      </span>
      <span className="visually-hidden" role="status">
        {selection}
      </span>
      <div className="canvas-area">
        <div
          ref={area}
          className={'artboard tool-' + tool}
          role="group"
          tabIndex={0}
          aria-label={t('Step image', '步骤截图')}
          aria-describedby="stage-keys"
          style={{ '--ratio': aspect, aspectRatio: aspect } as CSSProperties}
          onPointerDown={down}
          onPointerMove={(e) => update(e)}
          onPointerUp={(e) => update(e, true)}
          onPointerCancel={() => {
            drag.current = null
            setDraft(null)
          }}
          onKeyDown={keys}
        >
          <img src={step.src} alt={step.title || t('Screenshot', '截图')} draggable={false} />
          <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="marks" aria-hidden="true">
            {marks.map((mark, i) =>
              mark.kind === 'mask' ? (
                <Shape key={i} mark={mark} focused={i === selected} w={w} h={h} />
              ) : null,
            )}
            {marks.map((mark, i) =>
              mark.kind !== 'mask' ? (
                <Shape key={i} mark={mark} focused={i === selected} w={w} h={h} />
              ) : null,
            )}
          </svg>
          {pin && (
            <span
              style={{ left: pin.x * 100 + '%', top: pin.y * 100 + '%' }}
              className={'hotspot static' + (selected === 'pin' ? ' focused' : '')}
            >
              {order}
            </span>
          )}
        </div>
      </div>
      <div className="stage-status">
        {hasSelection ? (
          <div className="selection-actions">
            {focused?.kind === 'mask' && multiple && (
              <button className="text-button" onClick={() => repeat(focused)}>
                <CopyPlus size={15} />
                {t('Mask this area on all steps', '对所有步骤遮挡此处')}
              </button>
            )}
            <button className="text-button danger" onClick={erase}>
              <Trash2 size={15} />
              {t('Delete mark', '删除标记')}
            </button>
          </div>
        ) : (
          <span>
            {markCount >= 128
              ? t('Mark limit reached. Remove one to draw another.', '标记已达上限，请先删除部分标记。')
              : help}
          </span>
        )}
        <button className="text-button zoom" onClick={() => setZoom(!zoomed)}>
          {zoomed ? t('Fit', '适应窗口') : t('Zoom in', '放大')}
        </button>
      </div>
    </div>
  )
}
