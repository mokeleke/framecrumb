import { useEffect, useState } from 'react'
import { Film } from 'lucide-react'
import { AnimationPreview } from './AnimationPreview'
import { generate } from './exports'
import { downloadFile } from './images'
import { bilingual } from './model'
import type { Guide, Locale } from './types'

// Mount one of these per review. Changing a frame, title, mask or
// credit unmounts it and aborts the render before a stale GIF can be saved.
export function ReportGif({
  guide,
  locale,
  credit,
  comparison = false,
}: {
  guide: Guide
  locale: Locale
  credit: boolean
  comparison?: boolean
}) {
  const t = bilingual(locale)
  const [building, setBuilding] = useState(false)
  const [failed, setFailed] = useState(false)
  const [preview, show] = useState<Awaited<ReturnType<typeof generate>>>()
  const title = guide.title.trim() || t('Screen sequence', '画面变化记录')
  useEffect(() => {
    if (!building) return
    const controller = new AbortController()
    const { signal } = controller
    // Only the reviewed image and heading belong in the animation.
    const steps = guide.steps.map((step, i) => ({
      ...step,
      title: step.title.trim() || t(`Frame ${i + 1}`, `画面 ${i + 1}`),
      pin: undefined,
      note: '',
    }))
    void generate({ title, steps }, 'gif', {
      locale,
      credit,
      signal,
      width: 800,
      delayMs: 1600,
      maxGifBytes: 5_000_000,
      zoomChanges: true,
    })
      .then(
        (result) => {
          if (!signal.aborted) show(result)
        },
        () => {
          if (!signal.aborted) setFailed(true)
        },
      )
      .finally(() => {
        if (!signal.aborted) setBuilding(false)
      })
    return () => controller.abort()
  }, [building, guide, title, locale, credit])
  return (
    <>
      <button
        className={comparison ? 'button comparison-gif' : 'button small'}
        type="button"
        onClick={() => {
          setFailed(false)
          setBuilding(!building)
        }}
      >
        <Film size={15} />
        {building ? t('Cancel GIF', '取消动图') : t('Preview GIF', '预览 GIF')}
      </button>
      {failed && (
        <p className="report-image-error" role="alert">
          {t(
            'Could not render a GIF under 5 MB. Try fewer frames or download the PNG.',
            '未能生成 5 MB 以内的动图。请减少画面或下载 PNG。',
          )}
        </p>
      )}
      {preview && (
        <AnimationPreview
          locale={locale}
          file={preview.file}
          filename={preview.name}
          title={title}
          closeups={preview.closeups}
          hint={
            comparison
              ? t(
                  'Review both screens for private details before sharing.',
                  '分享前请核对两张截图中的敏感信息。',
                )
              : t(
                  'Each frame plays for 1.6 seconds. Times refer to the original recording. The ZIP contains the PNG.',
                  '每帧展示 1.6 秒，时间戳对应原录屏。ZIP 中仍使用 PNG。',
                )
          }
          close={() => show(undefined)}
          save={() => downloadFile(preview.file, preview.name)}
        />
      )}
    </>
  )
}
