import { MAX_STEPS, type Frame, type Locale } from '../types'
import { checkAbort, openArchive, TraceProblem, type TraceError } from './archive'
import { readTimeline } from './events'
import { normalized, renderImage } from './images'
import { selectSteps } from './steps'

const errors: Record<TraceError, Record<Locale, string>> = {
  invalid: {
    en: 'The trace is damaged or unsupported. Choose the original Playwright trace.zip.',
    zh: '跟踪文件损坏或格式不受支持。请使用 Playwright 原始的 trace.zip。',
  },
  limit: {
    en: 'This trace exceeds the safe import limits. Record a shorter trace under 128 MB.',
    zh: '跟踪文件超出了安全导入限制。请录制更短的跟踪，并将压缩包控制在 128 MB 以内。',
  },
  missing: {
    en: 'This ZIP has no Playwright trace. Select trace.zip from the test results.',
    zh: '压缩包中没有 Playwright 跟踪。请从测试结果中选择 trace.zip。',
  },
  empty: {
    en: 'No usable screenshots found. Record again with screenshots: true and wait for the final screen to appear.',
    zh: '没有找到可用的截图。请启用 screenshots: true 重新录制，并等待最后一个画面显示。',
  },
  image: {
    en: 'A trace screenshot could not be decoded. Use an original Playwright trace with PNG or JPEG screenshots.',
    zh: '跟踪截图无法解码。请使用包含 PNG 或 JPEG 截图的原始 Playwright 跟踪。',
  },
}

export type TraceOptions = {
  signal?: AbortSignal
  maxSteps?: number
  locale?: Locale
  onReview?: (message: string) => void
}

export async function importTrace(file: Blob, options: TraceOptions = {}): Promise<Frame[]> {
  const { signal, locale = 'en', maxSteps = 24 } = options
  const limit = Number.isFinite(maxSteps) ? Math.min(MAX_STEPS, Math.floor(maxSteps)) : 24
  checkAbort(signal)
  if (limit < 1) return []
  try {
    const archive = await openArchive(file, signal)
    const timelines = []
    for (const manifest of archive.manifests) {
      timelines.push(await readTimeline(await archive.read(manifest), archive.has, locale, signal))
    }
    const selection = selectSteps(timelines, limit, locale)
    if (!selection.length) throw new TraceProblem('empty')
    const images = new Map<string, Awaited<ReturnType<typeof renderImage>>>()
    async function readImage(file: string) {
      let image = images.get(file)
      if (!image) {
        image = await renderImage(await archive.read(file), signal)
        images.set(file, image)
      }
      return image
    }
    const frames: Frame[] = []
    const interactions = timelines.reduce(
      (n, t) => n + t.actions.filter((action) => !action.navigation).length,
      0,
    )
    const used = new Set<string>()
    let shown = 0,
      scrolled = 0,
      results = 0
    let total = 0
    for (const {
      shot,
      delayed,
      point,
      caption,
      time,
      result,
      navigation,
      interaction,
      scrolled: outdated,
    } of selection) {
      checkAbort(signal)
      let image = await readImage(shot.file)
      let hint = normalized(point, shot, image)
      if (point && image.blank && delayed) {
        const late = await readImage(delayed.file)
        const location = normalized(point, delayed, late)
        if (late.visibleNear(location)) {
          image = late
          hint = location
        }
      }
      // Navigation can race the first paint. Ignore transient white pages
      // without hiding a single-page capture or an intentionally blank result.
      if (image.blank && (point || (navigation && selection.length > 1))) continue
      if (result && image.src === frames.at(-1)?.src) continue
      total += image.src.length
      if (total > 64 * 1024 * 1024) throw new TraceProblem('limit')
      const { src, width, height } = image
      if (interaction) {
        shown++
        used.add(src)
        if (outdated) scrolled++
      }
      if (result) results++
      frames.push({ src, width, height, time, caption, ...(hint ? { hint } : {}) })
    }
    checkAbort(signal)
    if (!frames.length) throw new TraceProblem('empty')
    if (scrolled) {
      options.onReview?.(
        locale === 'zh'
          ? '有截图早于页面滚动，已省略对应点击点。请补充滚动后的截图。'
          : 'A frame predates a scroll. The click target was omitted. Add a screenshot of the scrolled page.',
      )
    } else if (shown < interactions || used.size < shown) {
      options.onReview?.(
        locale === 'zh'
          ? '部分操作缺少独立截图。请核对步骤，必要时放慢操作重新录制。'
          : 'Some actions lack distinct screenshots. Review the steps or capture a slower run.',
      )
    } else if (interactions > 0 && !results) {
      options.onReview?.(
        locale === 'zh'
          ? '没有单独的结果画面。需要时请在最后一次操作后等画面稳定再结束录制。'
          : 'No separate result frame. To include one, wait for the final screen to settle before stopping the trace.',
      )
    }
    return frames
  } catch (error) {
    checkAbort(signal)
    // Never expose JSON snippets, filenames or other archive content in errors.
    const code = error instanceof TraceProblem ? error.code : 'invalid'
    throw new Error(errors[code][locale])
  }
}
