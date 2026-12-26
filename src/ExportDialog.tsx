import { useEffect, useRef, useState } from 'react'
import { Check, Download, FileCode2, FileDown, FileJson, Film, Image, Save } from 'lucide-react'
import { Modal } from './ui'
import { bilingual, slug } from './model'
import { REPOSITORY, type Guide, type Locale } from './types'
import { reusableConfig } from './config'
import { downloadFile } from './images'
import type { Output } from './exports'

interface Props {
  guide: Guide
  locale: Locale
  credit: boolean
  changeCredit: (next: boolean) => void
  close: () => void
  launch: (type: Output, delayMs: number, width?: number) => void
}

export function ExportDialog({ locale, guide, credit, changeCredit, close, launch }: Props) {
  const t = bilingual(locale)
  const [type, setType] = useState<Output | 'config'>('html')
  const [delay, setDelay] = useState(2200)
  const [width, setWidth] = useState(0)
  const config = reusableConfig(guide)
  const sources = {
    video: t(
      'Use with the original video. Each step keeps its time in seconds.',
      '配合原始视频使用，保留每一步的秒数。',
    ),
    trace: t(
      'Use with a matching Playwright trace. Automatic click targets follow their controls.',
      '配合同一流程的 Playwright 跟踪文件使用。自动点击点会随控件移动。',
    ),
    images: t(
      'Supply one screenshot per step in the current order.',
      '请按当前步骤顺序为每一步提供一张截图。',
    ),
  }
  function download() {
    if (type !== 'config') {
      launch(type, delay, width || undefined)
      return
    }
    const file = new Blob([JSON.stringify(config.recipe, null, 2) + '\n'], { type: 'application/json' })
    downloadFile(file, slug(guide.title) + '.json')
    close()
  }
  const options = [
    [
      'html',
      FileCode2,
      t('Interactive guide', '交互指南'),
      t(
        'One standalone HTML file. Click, swipe or print to PDF.',
        '单个离线 HTML 文件，支持点击、滑动和打印为 PDF。',
      ),
    ],
    [
      'markdown',
      FileDown,
      t('Markdown bundle', 'Markdown 文档包'),
      t('ZIP with README.md and numbered PNGs.', '压缩包包含 README.md 及编号 PNG 截图。'),
    ],
    [
      'gif',
      Film,
      t('Animated GIF', 'GIF 动图'),
      t('A looping walkthrough for your README.', '可直接插入 README 的循环演示。'),
    ],
    [
      'sheet',
      Image,
      t('Step sheet', '步骤长图'),
      t('One PNG for an issue, a chat or a coding agent.', '把所有步骤拼成一张 PNG，适合发到工单或聊天中。'),
    ],
    [
      'project',
      Save,
      t('Editable project', '可编辑项目'),
      t(
        'Reopen this .crumb file to change steps later. Masks are baked in.',
        '通过 .crumb 文件继续编辑。遮挡会永久写入图片。',
      ),
    ],
    [
      'config',
      FileJson,
      t('CLI config', '命令行配置'),
      t(
        'Reuse instructions and marks in CI. JSON without images.',
        '在 CI 中复用文案和标记。JSON 不包含画面。',
      ),
    ],
  ] as const
  return (
    <Modal locale={locale} title={t('Export guide', '导出指南')} close={close} className="export-modal">
      <div className="dialog-body">
        <div className="export-options">
          {options.map(([key, Icon, title, detail]) => (
            <button
              className={'export-option ' + key + (type === key ? ' selected' : '')}
              key={key}
              onClick={() => setType(key)}
              aria-pressed={type === key}
            >
              <span className="file-icon">
                <Icon size={20} />
              </span>
              <span className="file-description">
                <strong>{title}</strong>
                <span>{detail}</span>
              </span>
              {type === key && <Check size={18} />}
            </button>
          ))}
        </div>
        {type === 'gif' && (
          <div className="gif-options">
            <label>
              {t('Time per step', '每步时长')}
              <select value={delay} onChange={(e) => setDelay(+e.target.value)}>
                {[1000, 1600, 2200, 3000, 4500, 6000].map((v) => (
                  <option key={v} value={v}>
                    {v / 1000} s
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Width', '宽度')}
              <select value={width} onChange={(e) => setWidth(+e.target.value)}>
                <option value={0}>{t('Auto', '自动')}</option>
                {[600, 800, 960, 1200].map((n) => (
                  <option value={n} key={n}>
                    {n} px
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {type === 'config' && (
          <div className="config-note">
            <p>
              {sources[config.kind]}{' '}
              {t('Review the text and mask positions on every run.', '每次生成后都要检查文字和遮挡位置。')}
            </p>
            <a
              href={REPOSITORY + '/blob/main/docs/cli.md#reuse-your-editor-changes'}
              target="_blank"
              rel="noreferrer"
            >
              {t('Using this config', '使用说明')} ↗
            </a>
          </div>
        )}
        {type !== 'project' && type !== 'config' && (
          <label className="switch-line">
            <input type="checkbox" checked={credit} onChange={(e) => changeCredit(e.target.checked)} />
            {t('Include a small Framecrumb credit', '附上 Framecrumb 署名')}
          </label>
        )}
        {type !== 'config' && (
          <p className="export-note">
            {t(
              'Only these steps and your text are included. Check for sensitive content before sharing.',
              '仅导出所选画面和文字。分享前请检查是否仍有敏感信息。',
            )}
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={close}>
          {t('Cancel', '取消')}
        </button>
        <button type="button" className="button primary" onClick={download}>
          <Download size={17} />
          {t('Download', '下载')}
        </button>
      </div>
    </Modal>
  )
}

// The sandboxed preview has its own keyboard focus. Send only the close
// gesture to the editor. The downloaded HTML never includes this listener.
const previewKeys = `<script>
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
    event.preventDefault()
    parent.postMessage('framecrumb:close-preview', '*')
  }
})
</script>`

export function Preview({
  locale,
  file,
  close,
  save,
}: {
  locale: Locale
  file: Blob
  close: () => void
  save: () => void
}) {
  const [html, setHtml] = useState<string>()
  const frame = useRef<HTMLIFrameElement>(null)
  const t = bilingual(locale)
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.data === 'framecrumb:close-preview' && frame.current?.contentWindow === event.source) close()
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [close])
  useEffect(() => {
    let current = true
    void file.text().then((value) => {
      if (current) setHtml(value.replace('</body>', previewKeys + '</body>'))
    })
    return () => {
      current = false
    }
  }, [file])
  return (
    <Modal
      locale={locale}
      title={t('Interactive preview', '交互预览')}
      close={close}
      className="preview-modal"
    >
      {html && (
        <iframe
          ref={frame}
          title={t('Guide preview', '指南预览')}
          onLoad={(event) => {
            if (!event.currentTarget.closest('dialog')?.querySelector('.dialog-actions :focus')) {
              event.currentTarget.focus()
            }
          }}
          sandbox="allow-scripts allow-modals allow-popups allow-popups-to-escape-sandbox"
          srcDoc={html}
        />
      )}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={close}>
          {t('Back to editor', '返回编辑')}
        </button>
        <button type="button" className="button dark" onClick={save}>
          <Download size={16} />
          {t('Download HTML', '下载 HTML')}
        </button>
      </div>
    </Modal>
  )
}
