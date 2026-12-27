import { useEffect, useRef, useState, type Dispatch } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Captions,
  CircleDot,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  FilePlus2,
  GripVertical,
  ImagePlus,
  Keyboard,
  ListOrdered,
  MousePointer2,
  MoveUpRight,
  Redo2,
  RefreshCcw,
  Replace,
  Save,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react'
import { AnimationPreview } from './AnimationPreview'
import { ExportDialog, Preview, type AnimationSettings, type ExportRequest } from './ExportDialog'
import { ReportDialog } from './moment/ReportDialog'
import { blankDraft } from './moment/summary'
import { Frames } from './Frames'
import { UpdateDialog } from './UpdateDialog'
import { CaptionDialog } from './CaptionDialog'
import { OutlineDialog } from './OutlineDialog'
import { NOTE_LIMIT } from './outline'
import { Thumbnail } from './Thumbnail'
import { Stage } from './Stage'
import { GitHubLink, LocaleButton, Logo, Modal, type AlertMessage } from './ui'
import { generate, type Output } from './exports'
import { GifSizeError } from './reel/fit'
import { downloadFile } from './images'
import {
  bilingual,
  clock,
  createSteps,
  formatSize,
  maskAreas,
  moveStep,
  replacement,
  stepTitle,
  uid,
  updateStep,
} from './model'
import type { Action, Session } from './history'
import type { Pick, Run } from './App'
import type { VideoSource } from './imports'
import { MAX_STEPS, type Frame, type Guide, type Locale, type Mark, type Step, type Tool } from './types'

interface Props {
  session: Session
  dispatch: Dispatch<Action>
  locale: Locale
  home: () => void
  change: () => void
  pick: Pick
  run: Run
  videos: Map<string, VideoSource>
  notify: (message: AlertMessage) => void
}

export function Editor({ locale, session, dispatch, change, home, pick, run, videos, notify }: Props) {
  const t = bilingual(locale)
  const { guide, selected } = session
  const { steps } = guide
  const index = steps.findIndex((s) => s.id === selected)
  const step = steps[index]
  const source = step.videoId ? videos.get(step.videoId) : undefined
  const [tool, setTool] = useState<Tool>('select')
  const [panel, setPanel] = useState<
    | 'export'
    | 'report'
    | 'frames'
    | 'keys'
    | 'update'
    | 'captions'
    | 'outline'
    | 'outline-example'
    | { animation: AnimationSettings; error?: string }
    | null
  >(
    session.initialOutline
      ? 'outline-example'
      : session.initialSvg
        ? {
            animation: { format: 'svg', width: 800, delayMs: 1600, zoom: true },
          }
        : null,
  )
  const [preview, setPreview] = useState<{
    file: Blob
    name: string
    animation?: AnimationSettings
    closeups?: number
  } | null>(null)
  const [credit, setCredit] = useState(session.reportCredit ?? true)
  const [dropTarget, highlight] = useState(-1)
  const [dragging, drag] = useState(-1)
  const activeButton = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const stepRef = useRef<HTMLInputElement>(null)
  const full = steps.length >= MAX_STEPS
  const undo = () => dispatch({ type: 'undo' })
  const redo = () => dispatch({ type: 'redo' })
  const separate = () => dispatch({ type: 'break' })
  const edit = (guide: Guide, selectedId?: string, group?: string) =>
    dispatch({ type: 'change', guide, selected: selectedId, group })
  const patch = (p: Partial<Step>, group?: string) =>
    edit(updateStep(guide, selected, p), undefined, group ? selected + group : undefined)
  const select = (i: number) => {
    if (steps[i]) {
      dispatch({ type: 'select', selected: steps[i].id })
      setTool('select')
    }
  }
  const move = (i: number, j: number) => {
    if (steps[i] && steps[j] && i !== j) edit(moveStep(guide, i, j), steps[i].id)
  }
  const insert = (s: Step) => {
    if (full) return
    const items = [...steps]
    items.splice(index + 1, 0, s)
    edit({ ...guide, steps: items }, s.id)
    setTool('select')
  }
  function remove() {
    if (steps.length === 1) return
    const items = steps.filter((s) => s.id !== selected)
    edit({ ...guide, steps: items }, items[Math.min(index, items.length - 1)].id)
    setTool('select')
  }
  function repeat(m: Mark) {
    if (m.kind !== 'mask') return
    const exists = (s: Step) =>
      maskAreas(s).some((n) => n.x === m.x && n.y === m.y && n.w === m.w && n.h === m.h)
    if (steps.some((s) => !exists(s) && s.marks.length + (s.burned?.length ?? 0) >= 128)) {
      notify({
        message: t(
          'A step has reached the mark limit. Remove another mark and retry.',
          '有步骤已达到标记上限，请删除部分标记后重试。',
        ),
        error: true,
      })
      return
    }
    edit({ ...guide, steps: steps.map((s) => (exists(s) ? s : { ...s, marks: [...s.marks, m] })) })
    notify({
      message: t(
        'Applied at the same relative position. Check every step, especially different screen sizes.',
        '已按相同相对位置遮挡。请核对所有步骤，尤其是不同尺寸的画面。',
      ),
    })
  }
  function useFrame(frame: Frame, mode: 'replace' | 'insert') {
    if (mode === 'insert') insert(createSteps([frame], step.videoId)[0])
    else {
      patch(replacement(step, frame, step.videoId))
      if (step.marks.length || step.burned?.length || step.pin)
        notify({
          message: t(
            'Frame changed. Check the positions of your masks and marks.',
            '画面已更换，请核对遮挡和标记的位置。',
          ),
        })
    }
    setPanel(null)
  }
  function applyUpdate(next: Guide, video?: VideoSource) {
    if (video) videos.set(video.id, video)
    edit(next, selected)
    setTool('select')
    setPanel(null)
    notify({
      message: t(
        'Screens updated. Check click targets and masks on every changed step.',
        '画面已更新，请逐一核对变化步骤的点击点和遮挡位置。',
      ),
    })
  }
  function output(type: Output, { animation, view, hideTimes }: ExportRequest = {}) {
    setPanel(null)
    const label = view
      ? t('Building preview', '正在生成预览')
      : type === 'project'
        ? t('Saving project', '正在保存项目')
        : t('Rendering your guide', '正在生成指南')
    void run(label, async (signal, onProgress) => {
      const preciseTimes = guide.steps.some((s) => s.videoId && videos.get(s.videoId)?.moment)
      const result = await generate(guide, type, {
        locale,
        credit,
        signal,
        onProgress,
        ...animation,
        preciseTimes,
        hideTimes,
      }).catch((error: unknown) => {
        if (!(error instanceof GifSizeError) || !animation) throw error
        if (!signal.aborted) setPanel({ animation, error: error.message })
        return null
      })
      signal.throwIfAborted()
      if (!result) return
      if (view) {
        setPreview({ ...result, animation })
        return
      }
      downloadFile(result.file, result.name)
      if (type === 'project') dispatch({ type: 'saved', guide })
      notify({
        message: t(
          `Download prepared · ${result.name} · ${formatSize(result.file.size)}`,
          `下载已准备好 · ${result.name} · ${formatSize(result.file.size)}`,
        ),
      })
    })
  }
  const tools = [
    ['select', MousePointer2, t('Select', '选择'), 'V'],
    ['pin', CircleDot, t('Hotspot', '点击点'), 'H'],
    ['box', Square, t('Box', '框选'), 'B'],
    ['arrow', MoveUpRight, t('Arrow', '箭头'), 'A'],
    ['mask', EyeOff, t('Redact', '遮挡'), 'R'],
  ] as const
  const shortcuts = [
    ['V / H / B / A / R', t('Select, hotspot, box, arrow, redact', '选择、点击点、框选、箭头、遮挡')],
    ['Enter', t('Add a mark on the image or select the next one', '在截图上添加标记或选中下一个标记')],
    ['Shift + Enter', t('Select the previous mark', '选择上一个标记')],
    ['←   →', t('Previous / next step, or nudge selected mark', '切换步骤，或微调已选中的标记')],
    ['Shift + ← ↑ ↓ →', t('Move selection by 10 pixels', '将选中的标记移动 10 像素')],
    ['Ctrl / ⌘ + ← ↑ ↓ →', t('Resize a box or mask, or move an arrow tip', '调整框选、遮挡范围或箭头终点')],
    ['Delete', t('Remove selected mark', '移除选中的标记')],
    ['Esc', t('Deselect or close dialog', '取消选择或关闭弹窗')],
    ['Ctrl / ⌘ + Z', t('Undo', '撤销')],
    ['Ctrl / ⌘ + Shift + Z', t('Redo', '重做')],
    ['Ctrl / ⌘ + V', t('Paste screenshot', '粘贴截图')],
    ['Ctrl / ⌘ + S', t('Save an editable copy', '保存可编辑项目')],
    ['P', t('Preview interactive guide', '预览交互指南')],
    ['?', t('Keyboard shortcuts', '快捷键')],
  ]
  useEffect(() => {
    const active = activeButton.current
    if (!active) return
    const keepVisible = () => active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    keepVisible()
    const observer = new ResizeObserver(keepVisible)
    observer.observe(active.closest('.steps-list')!)
    return () => observer.disconnect()
  }, [selected, index])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && k === 's') {
        e.preventDefault()
        output('project')
        return
      }
      if ((e.target as HTMLElement).matches('input,textarea,select,[contenteditable]')) return
      if (e.metaKey || e.ctrlKey) {
        if (k === 'z' || k === 'y') {
          e.preventDefault()
          e.shiftKey || k === 'y' ? redo() : undo()
        }
        return
      }
      if (e.altKey) return
      const next = tools.find(([, , , hotkey]) => hotkey.toLowerCase() === k)
      if (next) setTool(next[0])
      if (k === 'p') output('html', { view: true })
      if (k === '?') setPanel('keys')
      if (k === 'arrowleft' || k === 'arrowright') {
        e.preventDefault()
        select(index + (k === 'arrowleft' ? -1 : 1))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="editor">
      <header className="edit-header">
        <button
          className="back-home"
          title={t('Back to start', '返回首页')}
          aria-label={'Framecrumb · ' + t('Back to start', '返回首页')}
          onClick={home}
        >
          <Logo small />
        </button>
        <div className="sep" />
        <input
          className="document-title"
          ref={titleRef}
          aria-label={t('Guide title', '指南标题')}
          value={guide.title}
          maxLength={140}
          placeholder={t('Untitled guide', '未命名指南')}
          onChange={(e) => edit({ ...guide, title: e.target.value }, undefined, 'title')}
          onBlur={separate}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) stepRef.current?.focus()
          }}
        />
        <div className="edit-actions">
          <div className="undo-redo">
            <button
              className="button icon quiet small"
              disabled={!session.past.length}
              onClick={undo}
              aria-label={t('Undo', '撤销')}
              title={t('Undo (Ctrl + Z)', '撤销 (Ctrl + Z)')}
            >
              <Undo2 size={18} />
            </button>
            <button
              className="button icon quiet small"
              disabled={!session.future.length}
              onClick={redo}
              aria-label={t('Redo', '重做')}
              title={t('Redo (Ctrl + Shift + Z)', '重做 (Ctrl + Shift + Z)')}
            >
              <Redo2 size={18} />
            </button>
          </div>
          <LocaleButton locale={locale} change={change} />
          <div className="sep" />
          <button
            className="button preview-btn"
            aria-label={t('Preview', '预览')}
            onClick={() => output('html', { view: true })}
          >
            <Eye size={17} />
            <span>{t('Preview', '预览')}</span>
          </button>
          <button className="button primary" onClick={() => setPanel('export')}>
            <Download size={17} />
            {t('Export', '导出')}
          </button>
        </div>
      </header>
      <aside className="step-sidebar">
        <div className="space section-title">
          <h2>
            {t('Steps', '步骤')} <span>{steps.length}</span>
          </h2>
          <button
            className="button small"
            aria-label={t('Add media', '添加素材')}
            onClick={() => pick()}
            disabled={full}
          >
            <ImagePlus size={15} />
            <span>{t('Add media', '添加素材')}</span>
          </button>
          <button
            className="button small icon refresh-mobile"
            aria-label={t('Refresh screenshots', '更新截图')}
            onClick={() => setPanel('update')}
          >
            <RefreshCcw size={15} />
          </button>
        </div>
        <div className="steps-list" role="list" aria-label={t('Steps', '步骤列表')}>
          {steps.map((s, i) => (
            <div
              key={s.id}
              role="listitem"
              className={
                'step-row' + (s.id === selected ? ' current' : '') + (i === dropTarget ? ' target' : '')
              }
            >
              <button
                className="step-pick"
                ref={s.id === selected ? activeButton : null}
                draggable
                aria-current={s.id === selected ? 'step' : undefined}
                onClick={() => select(i)}
                aria-labelledby={`step-position-${i} step-caption-${i}`}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', String(i + 1))
                  drag(i)
                }}
                onDragOver={(e) => {
                  if (dragging >= 0) {
                    e.preventDefault()
                    highlight(i)
                  }
                }}
                onDrop={(e) => {
                  if (dragging >= 0) {
                    e.preventDefault()
                    move(dragging, i)
                    drag(-1)
                    highlight(-1)
                  }
                }}
                onDragEnd={() => {
                  drag(-1)
                  highlight(-1)
                }}
              >
                <GripVertical className="grip" size={15} />
                <Thumbnail step={s} />
                <span className="step-meta">
                  <small id={`step-position-${i}`}>
                    <span className="visually-hidden">{t('Select step', '选择步骤')} </span>
                    {String(i + 1).padStart(2, '0')}
                    {s.time !== null ? ' · ' + clock(s.time) : ''}
                  </small>{' '}
                  <span id={`step-caption-${i}`}>
                    {s.title.trim() || s.note.trim() || stepTitle(s, i, locale)}
                  </span>
                </span>
              </button>
            </div>
          ))}
        </div>
        <div className="sidebar-footer">
          <button className="button save-copy refresh-desktop" onClick={() => setPanel('update')}>
            <RefreshCcw size={15} />
            {t('Refresh screenshots', '更新截图')}
          </button>
          <button
            className="button save-copy"
            onClick={() => output('project')}
            title={t(
              'Save a .crumb copy with permanent redactions',
              '保存 .crumb 副本，遮挡内容将永久写入图片',
            )}
          >
            <Save size={16} />
            {t('Save project', '保存项目')}
          </button>
          <div className="space">
            <button className="text-button" onClick={home}>
              <FilePlus2 size={15} />
              {t('New guide', '新建指南')}
            </button>
            <button
              aria-label={t('Keyboard shortcuts', '快捷键')}
              title={t('Keyboard shortcuts (?)', '快捷键 (?)')}
              className="button small icon quiet"
              onClick={() => setPanel('keys')}
            >
              <Keyboard size={18} />
            </button>
            <GitHubLink locale={locale} iconOnly />
          </div>
        </div>
      </aside>
      <main className="workspace">
        <h1 className="visually-hidden">{t('Guide editor', '指南编辑器')}</h1>
        <div className="tool-strip">
          <div className="tool-group" role="group" aria-label={t('Annotation tools', '标记工具')}>
            {tools.map(([key, Icon, label, shortcut]) => (
              <button
                aria-pressed={tool === key}
                key={key}
                className={'tool-button ' + (tool === key ? 'active' : '')}
                title={label + ' (' + shortcut + ')'}
                aria-label={label}
                onClick={() => setTool(key)}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="source-actions">
            {step.videoId && step.time !== null && (
              <button
                title={t('Import subtitles from SRT or VTT', '导入 SRT 或 VTT 字幕')}
                className="button small"
                aria-label={t('Import subtitles', '导入字幕')}
                onClick={() => setPanel('captions')}
              >
                <Captions size={16} />
                <span>{t('Subtitles', '字幕')}</span>
              </button>
            )}
            {source && (
              <button
                className="button small"
                aria-label={t('Choose frame', '选帧')}
                onClick={() => setPanel('frames')}
              >
                <Film size={15} />
                <span>{t('Choose frame', '选帧')}</span>
              </button>
            )}
            <button
              className="button small"
              aria-label={t('Replace image', '替换图片')}
              title={t('Replace image, keep notes and marks', '替换图片，保留说明和标记')}
              onClick={() => pick(selected)}
            >
              <Replace size={15} />
              <span>{t('Replace image', '替换图片')}</span>
            </button>
          </div>
        </div>
        <Stage
          key={selected}
          {...{ locale, step, tool, setTool, patch, repeat }}
          order={index + 1}
          multiple={steps.length > 1}
        />
        <section className="caption">
          <div className="space caption-header">
            <span className="kicker">
              {t(`STEP ${index + 1} OF ${steps.length}`, `第 ${index + 1} 步 / 共 ${steps.length} 步`)}
              {step.time !== null && <code> · {clock(step.time)}</code>}
            </span>
            <div className="step-actions">
              {step.hint && !step.pin && (
                <button
                  className="text-button hint"
                  onClick={() => patch({ pin: step.hint })}
                  title={t(
                    'Estimated center of a visual change, not a recorded click',
                    '基于画面变化推测的位置，请核对',
                  )}
                >
                  <CircleDot size={15} />
                  {t('Try suggested spot', '试用建议位置')}
                </button>
              )}
              <button
                className="button small icon quiet"
                aria-label={t('Move earlier', '上移')}
                title={t('Move earlier', '上移')}
                onClick={() => move(index, index - 1)}
                disabled={!index}
              >
                <ArrowUp size={16} />
              </button>
              <button
                className="button small icon quiet"
                aria-label={t('Move later', '下移')}
                title={t('Move later', '下移')}
                onClick={() => move(index, index + 1)}
                disabled={index === steps.length - 1}
              >
                <ArrowDown size={16} />
              </button>
              <button
                className="button small icon quiet"
                aria-label={t('Duplicate step', '复制步骤')}
                title={t('Duplicate step', '复制步骤')}
                onClick={() => insert({ ...step, id: uid() })}
                disabled={full}
              >
                <Copy size={16} />
              </button>
              <button
                className="button small icon quiet"
                aria-label={t('Delete step', '删除步骤')}
                title={t('Delete step', '删除步骤')}
                onClick={remove}
                disabled={steps.length === 1}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
          <input
            className="step-title"
            ref={stepRef}
            placeholder={t('Give this step a title', '填写步骤标题')}
            aria-label={t('Step title', '步骤标题')}
            value={step.title}
            maxLength={140}
            onBlur={separate}
            onChange={(e) => patch({ title: e.target.value }, 'title')}
          />
          <div className="note-entry">
            <textarea
              className="step-note"
              rows={2}
              aria-label={t('Instructions', '操作说明')}
              placeholder={t('Add instructions or a tip…', '添加操作说明或提示…')}
              value={step.note}
              maxLength={NOTE_LIMIT}
              onBlur={separate}
              onChange={(e) => patch({ note: e.target.value }, 'note')}
            />
            {steps.length > 1 && (
              <button
                className="text-button outline-trigger"
                onClick={() => setPanel('outline')}
                title={t('Fill instructions for multiple steps', '批量填写多步操作说明')}
              >
                <ListOrdered size={16} />
                {t('Paste a list', '粘贴清单')}
              </button>
            )}
          </div>
        </section>
      </main>
      {panel === 'frames' && source && (
        <Frames
          {...{ step, locale, source }}
          close={() => setPanel(null)}
          apply={useFrame}
          allowInsert={!full}
        />
      )}
      {panel === 'update' && (
        <UpdateDialog
          {...{ locale, guide, source, run, credit }}
          close={() => setPanel(null)}
          apply={applyUpdate}
        />
      )}
      {(panel === 'outline' || panel === 'outline-example') && (
        <OutlineDialog
          initial={panel === 'outline-example' ? session.initialOutline : undefined}
          {...{ locale, guide }}
          close={() => setPanel(null)}
          apply={(next) => {
            edit(next, selected)
            setPanel(null)
            notify({
              message: t(
                'Instructions updated. Undo restores all previous text.',
                '已填入说明。可以一次撤销整批修改。',
              ),
            })
          }}
        />
      )}
      {panel === 'captions' && step.videoId && (
        <CaptionDialog
          {...{ locale, guide }}
          videoId={step.videoId}
          close={() => setPanel(null)}
          apply={(next) => {
            edit(next, selected)
            setPanel(null)
            notify({
              message: t(
                'Instructions updated. Review the wording and timing before sharing.',
                '操作说明已更新。分享前请核对文字和时间。',
              ),
            })
          }}
        />
      )}
      {(panel === 'export' || (panel && typeof panel === 'object')) && (
        <ExportDialog
          initialAnimation={panel === 'export' ? undefined : panel.animation}
          initialError={panel === 'export' ? undefined : panel.error}
          report={() => setPanel('report')}
          guide={guide}
          locale={locale}
          credit={credit}
          changeCredit={setCredit}
          close={() => setPanel(null)}
          launch={output}
        />
      )}
      {panel === 'report' && (
        <ReportDialog
          {...{ guide, locale, credit }}
          draft={session.report ?? blankDraft}
          title={(title) => edit({ ...guide, title }, selected, 'title')}
          update={(draft) => dispatch({ type: 'report', draft })}
          changeCredit={setCredit}
          close={() => setPanel(null)}
          edit={() => {
            setPanel(null)
            setTool('mask')
          }}
        />
      )}
      {panel === 'keys' && (
        <Modal locale={locale} title={t('Keyboard shortcuts', '快捷键')} close={() => setPanel(null)}>
          <div className="dialog-body shortcuts">
            {shortcuts.map(([key, title]) => (
              <div className="space" key={key}>
                <span>{title}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {preview?.animation ? (
        <AnimationPreview
          file={preview.file}
          filename={preview.name}
          stillTitles={
            preview.animation.format === 'svg'
              ? guide.steps.map((s, i) => stepTitle(s, i, locale))
              : undefined
          }
          closeups={preview.closeups}
          title={guide.title}
          locale={locale}
          close={() => setPreview(null)}
          adjust={() => {
            if (preview.animation) setPanel({ animation: preview.animation })
            setPreview(null)
          }}
          save={() => downloadFile(preview.file, preview.name)}
        />
      ) : (
        preview && (
          <Preview
            file={preview.file}
            locale={locale}
            close={() => setPreview(null)}
            save={() => downloadFile(preview.file, preview.name)}
          />
        )
      )}
    </div>
  )
}
