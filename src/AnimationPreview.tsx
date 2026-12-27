import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Modal } from './ui'
import { bilingual, cleanTitle } from './model'
import type { Locale } from './types'
import { literalMarkdown } from './exports'
import { htmlEscape } from './tour'

export function AnimationPreview({
  locale,
  file,
  filename,
  stillTitles,
  title,
  closeups,
  hint,
  adjust,
  close,
  save,
}: {
  locale: Locale
  file: Blob
  filename: string
  stillTitles?: string[]
  title: string
  closeups?: number
  hint?: string
  adjust?: () => void
  close: () => void
  save: () => void
}) {
  const t = bilingual(locale)
  const svg = file.type === 'image/svg+xml'
  const [frame, setFrame] = useState(() =>
    svg && matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0,
  )
  const [url, setUrl] = useState('')
  const [still, setStill] = useState('')
  const [playing, play] = useState(true)
  const [size, resize] = useState('')
  const byteCount = file.size.toLocaleString(locale) + t(' bytes', ' 字节')
  const fileSize =
    file.size < 1000
      ? byteCount
      : file.size < 1_000_000
        ? (file.size / 1000).toFixed(1) + ' kB'
        : (file.size / 1_000_000).toFixed(2) + ' MB'
  const [copied, setCopied] = useState<'idle' | 'ok' | 'manual'>('idle')
  const alt = cleanTitle(stillTitles?.[frame - 1] ?? title, locale).replace(/\s+/g, ' ')
  const anchor = frame ? '#step-' + frame : ''
  const snippet =
    svg && !frame
      ? `<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="./${htmlEscape(filename)}#still">
  <img alt="${htmlEscape(alt)}" src="./${htmlEscape(filename)}">
</picture>`
      : `![${literalMarkdown(alt)}](./${filename}${anchor})`
  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet)
      setCopied('ok')
    } catch {
      setCopied('manual')
    }
  }
  useEffect(() => {
    if (!playing) {
      setUrl('')
      return
    }
    const src = URL.createObjectURL(file)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file, playing])
  return (
    <Modal
      locale={locale}
      title={svg ? t('SVG preview', 'SVG 预览') : t('GIF preview', 'GIF 预览')}
      className={svg ? 'gif-preview svg-preview' : 'gif-preview'}
      close={close}
    >
      <div className="animation-body">
        <div className="gif-stage">
          {(url || still) && (
            <img
              key={anchor}
              alt={frame ? alt : t('Exported walkthrough', '导出的步骤演示')}
              src={playing && url ? url + anchor : still}
              onLoad={(e) => {
                const image = e.currentTarget
                if (!playing || still) return
                resize(image.naturalWidth + ' × ' + image.naturalHeight)
                if (svg) return
                const canvas = document.createElement('canvas')
                canvas.width = image.naturalWidth
                canvas.height = image.naturalHeight
                const ctx = canvas.getContext('2d')
                if (ctx) {
                  ctx.drawImage(image, 0, 0)
                  setStill(canvas.toDataURL('image/png'))
                }
                canvas.width = 0
              }}
            />
          )}
        </div>
        <div className="gif-meta">
          <span title={byteCount}>
            {size} · {fileSize}
          </span>
          {svg && stillTitles ? (
            <select
              className="svg-frame"
              aria-label={t('Preview and copy', '预览与复制')}
              value={frame}
              onChange={(e) => {
                setFrame(+e.target.value)
                setCopied('idle')
              }}
            >
              <option value={0}>{t('Animation', '循环演示')}</option>
              {stillTitles.map((title, i) => (
                <option value={i + 1} key={i}>
                  {t(`Step ${i + 1}`, `第 ${i + 1} 步`)} · {title}
                </option>
              ))}
            </select>
          ) : (
            <button type="button" className="text-button" disabled={!still} onClick={() => play(!playing)}>
              {playing ? t('Show first frame', '查看首帧') : t('Play again', '重新播放')}
            </button>
          )}
          <button type="button" className="text-button" onClick={copy}>
            {t('Copy Markdown', '复制 Markdown')}
          </button>
        </div>
        {svg && (
          <p className="gif-tip">
            {frame
              ? t(
                  `Copy a still of step ${frame} from the same SVG. The download includes every step.`,
                  `复制第 ${frame} 步的静态图引用。下载的 SVG 仍含全部步骤。`,
                )
              : t(
                  'Copy the loop with a still for reduced motion. Select a step above to copy just that view.',
                  '复制循环演示，开启“减少动态效果”时显示首帧。也可在上方选择某一步来复制静态图引用。',
                )}
          </p>
        )}
        {closeups !== undefined && (
          <p className="gif-tip">
            {closeups
              ? t(
                  closeups === 1 ? 'Zoomed in on one change.' : `Zoomed in on ${closeups} changes.`,
                  `已放大 ${closeups} 次画面变化。`,
                )
              : t(
                  svg
                    ? 'No isolated change found. This SVG keeps the full view.'
                    : 'No isolated change found. This GIF keeps the full view.',
                  '未找到集中的变化，这张动图保留了全景。',
                )}
          </p>
        )}
        {hint && <p className="gif-tip">{hint}</p>}
        {adjust && !svg && file.size > 10_000_000 && (
          <p className="gif-tip">
            {t(
              'Choose Adjust settings and set a file limit for a smaller GIF.',
              '想缩小动图，请点击“调整设置”，选择体积上限。',
            )}
          </p>
        )}
        <div role="status">
          {copied !== 'idle' && (
            <div className="gif-tip">
              {copied === 'manual' ? (
                <label>
                  {t('Copy the image link below.', '请手动复制下方的图片引用。')}
                  {svg && !frame ? (
                    <textarea
                      autoFocus
                      readOnly
                      rows={4}
                      value={snippet}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                  ) : (
                    <input autoFocus readOnly value={snippet} onFocus={(e) => e.currentTarget.select()} />
                  )}
                </label>
              ) : (
                t('Markdown copied. ', '已复制 Markdown。')
              )}
              {svg
                ? t(
                    'Save the SVG beside your README. Update the link if you rename the file.',
                    '把 SVG 放在 README 同一目录。改名后请同步修改引用。',
                  )
                : t(
                    'Save the GIF beside your README. Update the link if you rename the file.',
                    '把 GIF 放在 README 同一目录。改名后请同步修改引用。',
                  )}
            </div>
          )}
        </div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={adjust ?? close}>
          {adjust ? t('Adjust settings', '调整设置') : t('Back to report', '返回报告')}
        </button>
        <button type="button" className="button primary" onClick={save}>
          <Download size={16} />
          {svg ? t('Download SVG', '下载 SVG') : t('Download GIF', '下载 GIF')}
        </button>
      </div>
    </Modal>
  )
}
