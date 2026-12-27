import { useEffect, useReducer, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { Home } from './Home'
import { Editor } from './Editor'
import { Recorder, canRecord, screenStream } from './Recorder'
import { Modal, Progress, Toast, type Job, type AlertMessage } from './ui'
import { exampleGuide } from './example'
import { checklist } from './trace/checklist'
import checklistEn from '../examples/outline/tasks.md'
import checklistZh from '../examples/outline/tasks.zh.md'
import { mapCaptions } from './captions'
import { generate, type Output } from './exports'
import { bilingual, replacement as replacePixels } from './model'
import { downloadFile, still } from './images'
import { accept, importFiles, isImage, isTrace, isVideo, type VideoSource } from './imports'
import { sessionReducer } from './history'
import { MAX_STEPS, type Locale } from './types'

export type Run = (
  label: string,
  work: (signal: AbortSignal, progress: (value: number) => void) => Promise<void>,
) => Promise<void>
export type Pick = (replace?: string) => void

function initialLocale(): Locale {
  const query = new URLSearchParams(location.search).get('lang')
  if (query === 'zh' || query === 'en') return query
  try {
    const saved = localStorage.getItem('framecrumb:locale')
    if (saved === 'zh' || saved === 'en') return saved
  } catch {
    /* local preferences are optional */
  }
  return navigator.language?.startsWith('zh') ? 'zh' : 'en'
}

function problem(locale: Locale, e: unknown) {
  const t = bilingual(locale)
  if (!(e instanceof Error))
    return t('The operation failed. Try another file.', '操作未成功，请尝试其他文件。')
  const s = e.message
  if (e.name === 'NotAllowedError')
    return t(
      'Screen recording was not started. You can still choose a file.',
      '没有开始录屏。仍可以导入本地文件。',
    )
  if (e.name === 'NotReadableError')
    return t(
      'Could not capture the selected screen. Choose another window.',
      '无法录制该画面，请选择其他窗口。',
    )
  if (locale !== 'zh') return s || 'Unable to read this file.'
  if (/decode|video track|encoding|empty|playable|metadata|could not read this video/i.test(s))
    return '浏览器无法解码此文件。视频请尝试可以正常播放的 H.264 MP4 或 WebM，图片请使用 PNG、JPG 或 WebP。'
  if (/valid Framecrumb project/i.test(s))
    return '这个项目可能已损坏或格式不兼容，请使用 Framecrumb 保存的 .crumb 文件。'
  if (/images? smaller|image is too large|crop/i.test(s))
    return '图片尺寸过大，请先裁剪或将单张图片缩小到 32 MB 以内。'
  if (/PNG, JPG or WebP/.test(s)) return '请使用 PNG、JPG 或 WebP 图片。'
  return s
}

export function App() {
  const [locale, setLocale] = useState(initialLocale)
  const t = bilingual(locale)
  const [session, dispatch] = useReducer(sessionReducer, null)
  // Direct links don't need the home page's full-size canvas illustration.
  const [initialDemo, setInitialDemo] = useState(() => {
    const demo = new URLSearchParams(location.search).get('demo')
    return demo === 'trace' || demo === 'outline' || demo === 'svg' ? demo : null
  })
  const [job, setJob] = useState<Job | null>(null)
  const [toast, setToast] = useState<AlertMessage | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [drop, setDrop] = useState(false)
  const [confirm, setConfirm] = useState<null | (() => void)>(null)
  const [recovery, setRecovery] = useState<File | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const replacement = useRef<string | undefined>(undefined)
  const active = useRef(false)
  const videos = useRef(new Map<string, VideoSource>())
  const dirty = !!session && session.saved !== session.guide
  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
    document.title = session
      ? t('Guide editor', '指南编辑器') + ' · Framecrumb'
      : t('Framecrumb — Turn screen recordings into clickable guides', 'Framecrumb · 把录屏变成可点击的指南')
  }, [locale, !!session])
  useEffect(() => {
    if (!dirty && !stream) return
    function beforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    addEventListener('beforeunload', beforeUnload)
    return () => removeEventListener('beforeunload', beforeUnload)
  }, [dirty, stream])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), toast.error || toast.warning ? 9500 : 4300)
    const acknowledge = (event: Event) => {
      if (!toast.error && !(event.target as HTMLElement | null)?.closest?.('.toast')) setToast(null)
    }
    window.addEventListener('pointerdown', acknowledge)
    window.addEventListener('keydown', acknowledge)
    return () => {
      clearTimeout(id)
      window.removeEventListener('pointerdown', acknowledge)
      window.removeEventListener('keydown', acknowledge)
    }
  }, [toast])
  useEffect(() => {
    // Keep source videos while an undo/redo can still refer to them.
    const keep = new Set(
      [session, ...(session?.past ?? []), ...(session?.future ?? [])].flatMap(
        (item) => item?.guide.steps.map((s) => s.videoId) ?? [],
      ),
    )
    for (const id of videos.current.keys()) if (!keep.has(id)) videos.current.delete(id)
  }, [session])
  const change = () => {
    const next = locale === 'en' ? 'zh' : 'en'
    setLocale(next)
    try {
      localStorage.setItem('framecrumb:locale', next)
    } catch {
      /* file:// may disable storage */
    }
  }
  const reset = () => {
    videos.current.clear()
    dispatch({ type: 'close' })
    setToast(null)
    window.scrollTo(0, 0)
  }
  const consider = (fn: () => void) => {
    if (!dirty) fn()
    else setConfirm(() => fn)
  }
  const run: Run = async (label, work) => {
    if (active.current) return
    active.current = true
    const controller = new AbortController()
    setJob({ label, controller })
    setToast(null)
    let lastPaint = -Infinity
    try {
      await work(controller.signal, (value) => {
        if (controller.signal.aborted) return
        // A decoder can report hundreds of samples a second. Leave the main
        // thread free for decoding, drawing and the Cancel button.
        const now = performance.now()
        if (value < 1 && now - lastPaint < 100) return
        lastPaint = now
        setJob({ label, controller, value })
      })
    } catch (e) {
      if (!controller.signal.aborted) setToast({ message: problem(locale, e), error: true })
    } finally {
      setJob(null)
      active.current = false
    }
  }
  const pick: Pick = (replace) => {
    const el = input.current!
    el.accept = replace ? 'image/png,image/jpeg,image/webp' : accept
    el.multiple = !replace
    replacement.current = replace
    el.value = ''
    el.click()
  }
  function load(files: File[], replace?: string, recorded = false) {
    if (!files.length || active.current) return
    const project = files.length === 1 && /\.crumb$/i.test(files[0].name)
    const label = isVideo(files[0])
      ? t('Finding key moments', '正在提取关键画面')
      : isTrace(files[0])
        ? t('Reading Playwright trace', '正在读取 Playwright 跟踪')
        : project
          ? t('Opening project', '正在打开项目')
          : t('Loading screenshots', '正在导入截图')
    const start = () =>
      void run(label, async (signal, progress) => {
        if (session && replace) {
          if (files.length !== 1 || !isImage(files[0]))
            throw new Error(t('Choose one screenshot.', '请选择一张截图。'))
          const frame = await still(files[0])
          signal.throwIfAborted()
          const guide = {
            ...session.guide,
            steps: session.guide.steps.map((s) =>
              s.id !== replace ? s : { ...s, ...replacePixels(s, frame) },
            ),
          }
          dispatch({ type: 'change', guide })
          setToast({
            message: t(
              'Screenshot replaced. Check the positions of all masks and marks.',
              '截图已替换，请核对遮挡及标记位置。',
            ),
          })
          return
        }
        const append = !!session && !project
        const capacity = append ? MAX_STEPS - session.guide.steps.length : MAX_STEPS
        let result
        try {
          result = await importFiles(files, { locale, signal, progress, capacity })
        } catch (e) {
          if (recorded) setRecovery(files[0])
          throw e
        }
        signal.throwIfAborted()
        const { guide, video, kind, saved } = result
        if (!guide.steps.length) throw new Error(t('No usable frames found.', '未找到可用画面。'))
        if (video) videos.current.set(video.id, { ...video, captured: recorded })
        if (append) {
          const steps = [...session.guide.steps]
          steps.splice(steps.findIndex((s) => s.id === session.selected) + 1, 0, ...guide.steps)
          dispatch({ type: 'change', guide: { ...session.guide, steps }, selected: guide.steps[0].id })
        } else {
          dispatch({ type: 'start', guide, clean: !!saved })
          window.scrollTo(0, 0)
        }
        if (kind === 'video')
          setToast({
            message: t(
              `Picked ${guide.steps.length} of ${video!.sampled} sampled frames. Review the steps and add click targets.`,
              `从 ${video!.sampled} 帧中选出了 ${guide.steps.length} 个画面，请核对步骤并添加点击标记。`,
            ),
          })
        if (kind === 'trace')
          setToast({
            warning: !!result.review,
            message:
              result.review ??
              t(
                'Trace imported. Review screenshots and click targets before sharing.',
                '跟踪文件已导入。分享前请核对截图和点击标记。',
              ),
          })
      })
    if (project && session) consider(start)
    else start()
  }
  useEffect(() => {
    let depth = 0
    function files(e: DragEvent) {
      return e.dataTransfer?.types.includes('Files')
    }
    function blocked() {
      return active.current || !!stream || !!document.querySelector('dialog[open]')
    }
    function enter(e: DragEvent) {
      if (files(e)) {
        e.preventDefault()
        if (!blocked()) {
          depth++
          setDrop(true)
        }
      }
    }
    function over(e: DragEvent) {
      if (files(e)) e.preventDefault()
    }
    function leave(e: DragEvent) {
      if (files(e) && --depth <= 0) {
        depth = 0
        setDrop(false)
      }
    }
    function receive(e: DragEvent) {
      if (!files(e)) return
      e.preventDefault()
      depth = 0
      setDrop(false)
      if (!blocked() && e.dataTransfer) load(Array.from(e.dataTransfer.files))
    }
    function paste(e: ClipboardEvent) {
      if (blocked() || !e.clipboardData?.files.length) return
      const pasted = Array.from(e.clipboardData.files).filter(isImage)
      if (pasted.length) {
        e.preventDefault()
        load(pasted)
      }
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', receive)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', receive)
      window.removeEventListener('paste', paste)
    }
  }, [locale, session, stream])
  const record = canRecord()
    ? async () => {
        if (active.current || stream) return
        try {
          setStream(await screenStream())
        } catch (e) {
          setToast({ message: problem(locale, e), error: true })
        }
      }
    : undefined
  function downloadExample(type: Output) {
    void run(t('Making your sample', '正在制作示例'), async (signal, onProgress) => {
      const { name, file } = await generate(exampleGuide(locale), type, {
        locale,
        credit: true,
        signal,
        onProgress,
      })
      signal.throwIfAborted()
      downloadFile(file, name)
    })
  }
  function openExample(index: number) {
    dispatch({ type: 'start', guide: exampleGuide(locale), index, clean: true })
    window.scrollTo(0, 0)
  }
  function tryTrace(mode: 'trace' | 'svg' | 'outline' = 'trace') {
    return run(t('Reading the sample trace', '正在读取示例跟踪文件'), async (signal, progress) => {
      const guide = await checklist(locale, signal, progress)
      signal.throwIfAborted()
      window.scrollTo(0, 0)
      if (mode === 'outline') {
        // Use the real trace with its titles and targets. Leave its instructions
        // empty so readers can preview, edit and undo the bundled text file.
        dispatch({
          type: 'start',
          clean: true,
          guide: { ...guide, steps: guide.steps.map((step) => ({ ...step, note: '' })) },
          initialOutline: t(checklistEn, checklistZh).trim(),
        })
        return
      }
      dispatch({ type: 'start', guide, clean: true, initialSvg: mode === 'svg' })
      if (mode === 'svg') return
      setToast({
        message: t(
          'Three click targets came from Playwright. The instructions came from the sample JSON.',
          '三处点击位置来自 Playwright，操作说明来自示例 JSON。',
        ),
      })
    })
  }
  useEffect(() => {
    if (initialDemo) void tryTrace(initialDemo).finally(() => setInitialDemo(null))
  }, [])
  function tryRecording(file: File, subtitles?: string) {
    void run(t('Finding key moments', '正在提取关键画面'), async (signal, progress) => {
      const { guide, video } = await importFiles([file], { locale, signal, progress })
      signal.throwIfAborted()
      if (!video || !guide.steps.length)
        throw new Error(
          t('Could not decode the sample. Try the postcard example.', '无法解码示例录屏，请试用明信片示例。'),
        )
      const captions = subtitles
        ? mapCaptions(
            subtitles,
            guide.steps.map((s) => s.time!),
            locale,
          )
        : undefined
      const steps = guide.steps.map((s, i) => ({ ...s, note: captions?.notes[i] ?? '' }))
      videos.current.set(video.id, video)
      dispatch({
        type: 'start',
        guide: { title: t('Review a checklist', '查看任务清单'), steps },
        clean: true,
      })
      window.scrollTo(0, 0)
      const message = captions
        ? t(
            `Selected ${steps.length} screens. Instructions came from the sample SRT. Try adding a hotspot.`,
            `选出 ${steps.length} 个画面，操作说明来自示例 SRT。试试添加点击点。`,
          )
        : t(
            `Selected ${steps.length} screens. Add a title, then try a hotspot.`,
            `选出 ${steps.length} 个画面。添加标题，再试试设置点击点。`,
          )
      setToast({ message })
    })
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={accept}
        data-testid="files"
        onChange={(e) => {
          load(Array.from(e.target.files ?? []), replacement.current)
          replacement.current = undefined
          e.target.value = ''
        }}
      />
      {session ? (
        <Editor
          {...{ locale, change, dispatch, session, pick, run }}
          home={() => consider(reset)}
          videos={videos.current}
          notify={setToast}
        />
      ) : initialDemo ? null : (
        <Home
          {...{ locale, change, openExample, downloadExample, record, tryRecording, tryTrace, run }}
          editMoment={(guide, video, report, reportCredit) => {
            videos.current.set(video.id, video)
            dispatch({ type: 'start', guide, clean: false, report, reportCredit })
            window.scrollTo(0, 0)
            setToast({
              message: t(
                'Edit the frames, then choose Export → Bug report to return to your draft.',
                '编辑画面后，点击“导出 → 问题报告”回到草稿。',
              ),
            })
          }}
          recording={!!stream}
          pick={() => pick()}
        />
      )}
      {stream && (
        <Recorder
          stream={stream}
          locale={locale}
          fail={(e) => {
            setStream(null)
            setToast({ message: problem(locale, e), error: true })
          }}
          finish={(file) => {
            setStream(null)
            if (file) load([file], undefined, true)
          }}
        />
      )}
      {drop && (
        <div className="drop-cover">
          <Upload size={40} />
          <h2>{t('Drop to open', '松开以导入')}</h2>
        </div>
      )}
      {toast && !job && <Toast info={toast} locale={locale} close={() => setToast(null)} />}
      {job && <Progress locale={locale} job={job} />}
      {confirm && (
        <Modal
          locale={locale}
          title={t('Leave this guide?', '离开当前指南？')}
          close={() => setConfirm(null)}
        >
          <div className="dialog-body">
            <p>
              {t(
                'Unsaved edits will be lost. You can stay and save an editable project first.',
                '未保存的编辑将丢失。你可以先返回，保存可编辑项目。',
              )}
            </p>
          </div>
          <div className="dialog-actions">
            <button className="button" onClick={() => setConfirm(null)}>
              {t('Keep editing', '继续编辑')}
            </button>
            <button
              className="button danger"
              onClick={() => {
                setConfirm(null)
                confirm()
              }}
            >
              {t('Discard changes', '舍弃更改')}
            </button>
          </div>
        </Modal>
      )}
      {recovery && (
        <Modal
          locale={locale}
          title={t('Keep your recording', '保留你的录屏')}
          close={() => setRecovery(null)}
        >
          <div className="dialog-body">
            <p>
              {t(
                'Frame extraction stopped. Save the original recording before leaving. This file contains the full, unredacted capture.',
                '提取已停止。离开前可以保存原始录屏，其中包含完整的未遮挡内容。',
              )}
            </p>
          </div>
          <div className="dialog-actions">
            <button
              className="button dark"
              onClick={() => {
                downloadFile(recovery, recovery.name)
                setRecovery(null)
              }}
            >
              {t('Save original', '保存原始视频')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
