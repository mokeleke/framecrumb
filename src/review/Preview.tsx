import { Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { downloadFile } from '../images'
import { bilingual, slug } from '../model'
import { usePreviewFrame, withPreviewKeys } from '../preview'
import { Modal } from '../ui'
import { reviewSheet } from './sheet'
import type { Run } from '../App'
import type { ReviewReport } from './types'

export type ReviewPreview = { report: ReviewReport; html: string }

export function ReportPreview({
  review: { report, html },
  run,
  close,
}: {
  review: ReviewPreview
  run: Run
  close: () => void
}) {
  const { locale } = report
  const t = bilingual(locale)
  const name = slug(report.title) + '-review'
  const [error, setError] = useState(false)
  const frame = usePreviewFrame(close)
  const preview = useMemo(() => withPreviewKeys(html, 'report'), [html])
  function png() {
    setError(false)
    void run(t('Preparing comparison PNG', '正在生成对照图'), async (signal) => {
      try {
        const image = await reviewSheet(report, signal)
        signal.throwIfAborted()
        downloadFile(image, name + '.png')
      } catch {
        if (!signal.aborted) setError(true)
      }
    })
  }
  function save() {
    downloadFile(new Blob([html], { type: 'text/html;charset=utf-8' }), name + '.html')
  }
  return (
    <Modal
      locale={locale}
      title={t('Review selected changes', '查看所选变更')}
      close={close}
      className="preview-modal report-preview"
    >
      <iframe
        ref={frame}
        title={t('Report preview', '报告预览')}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        srcDoc={preview}
      />
      <div className="dialog-actions">
        {error ? (
          <p role="alert" className="input-error">
            {t(
              'Could not create the PNG. Try downloading the HTML report.',
              '无法生成对照图，请尝试下载 HTML 报告。',
            )}
          </p>
        ) : (
          <p className="muted">
            {t(
              'Check both images for private details. HTML includes every change. PNG shows up to six.',
              '分享前请核对两侧截图中的敏感信息。HTML 包含全部变更，PNG 最多显示六项。',
            )}
          </p>
        )}
        <button type="button" className="button" onClick={png}>
          <Download size={16} />
          {t('Save PNG', '保存 PNG')}
        </button>
        <button type="button" className="button dark" onClick={save}>
          <Download size={16} />
          {t('Save HTML', '保存 HTML')}
        </button>
      </div>
    </Modal>
  )
}
