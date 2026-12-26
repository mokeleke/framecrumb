import { still, openProject } from './images'
import { detectVideo } from './media'
import { createSteps, bilingual, uid } from './model'
import { importTrace } from './trace'
import { MAX_STEPS, type Detail, type Guide, type Locale } from './types'

export type VideoSource = {
  id: string
  file: File
  duration: number
  sampled: number
  detail: Detail
  moment?: boolean
  captured?: boolean
}
export type Imported = {
  guide: Guide
  video?: VideoSource
  saved?: boolean
  review?: string
  kind: 'image' | 'trace' | 'video' | 'project'
}
export const accept =
  '.mp4,.webm,.mov,.m4v,.ogv,.png,.jpg,.jpeg,.webp,.zip,.crumb,video/mp4,video/webm,image/png,image/jpeg,image/webp'
export const isImage = (f: File) =>
  /\.(jpe?g|png|webp)$/i.test(f.name) || /^image\/(png|jpeg|webp)$/i.test(f.type)
export const isVideo = (f: File) => /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name) || f.type.startsWith('video/')
export const isTrace = (f: File) => /\.zip$/i.test(f.name) || f.type === 'application/zip'

export async function importFiles(
  files: File[],
  opt: {
    locale: Locale
    signal: AbortSignal
    progress: (value: number) => void
    detail?: Detail
    capacity?: number
  },
): Promise<Imported> {
  const { locale, signal, progress, detail = 'balanced', capacity = MAX_STEPS } = opt
  const t = bilingual(locale)
  if (!capacity)
    throw new Error(
      t(
        'This guide has reached 48 steps. Remove a step first.',
        '当前指南已达 48 步上限，请先移除部分步骤。',
      ),
    )
  const [file] = files
  if (!file) throw new Error(t('No files selected.', '没有选择文件。'))
  const one = files.length === 1
  if (one && /\.crumb$/i.test(file.name))
    return { guide: await openProject(file, signal), kind: 'project', saved: true }
  if (one && isVideo(file)) {
    const id = uid()
    const { frames, duration, sampled } = await detectVideo(file, {
      detail,
      onProgress: progress,
      signal,
      maxSteps: Math.min(capacity, detail === 'more' ? MAX_STEPS : 24),
    })
    return {
      guide: { title: '', steps: createSteps(frames, id) },
      video: { id, file, duration, sampled, detail },
      kind: 'video',
    }
  }
  if (one && isTrace(file)) {
    let review: string | undefined
    const frames = await importTrace(file, {
      signal,
      locale,
      maxSteps: capacity,
      onReview: (message) => {
        review = message
      },
    })
    const id = uid()
    const steps = createSteps(frames, undefined, true).map((step, i) => ({
      ...step,
      trace: { id, position: i + 1, length: frames.length, action: step.title, locale },
    }))
    return { guide: { title: '', steps }, kind: 'trace', review }
  }
  if (!files.every(isImage))
    throw new Error(
      t(
        'Choose one video, a series of screenshots, one Playwright trace.zip or a .crumb project.',
        '请选择一段视频、一组截图、一个 Playwright trace.zip 或一个 .crumb 项目。',
      ),
    )
  if (files.length > capacity)
    throw new Error(
      t(`You can add up to ${capacity} images here.`, `此处最多还可以添加 ${capacity} 张图片。`),
    )
  const frames = []
  let length = 0
  for (const f of files) {
    signal.throwIfAborted()
    const image = await still(f)
    length += image.src.length
    if (length > 110 * 1024 * 1024)
      throw new Error(
        t('These images need too much memory. Try fewer at a time.', '这批图片占用内存过大，请分批导入。'),
      )
    frames.push(image)
    progress(frames.length / files.length)
  }
  return { guide: { title: '', steps: createSteps(frames) }, kind: 'image' }
}
