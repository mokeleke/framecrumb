import { Fragment, useEffect, useState } from 'react'
import { usePreviewFrame, withPreviewKeys } from './preview'
import {
  ArrowRight,
  Bug,
  Check,
  Download,
  FileCode2,
  FileDown,
  FileJson,
  FileText,
  Film,
  Image,
  Save,
} from 'lucide-react'
import { Modal } from './ui'
import { bilingual, slug } from './model'
import { REPOSITORY, type Guide, type Locale } from './types'
import { reusableConfig } from './config'
import { downloadFile } from './images'
import type { Output } from './exports'

export type AnimationSettings = {
  format: 'gif' | 'svg'
  delayMs: number
  width?: number
  zoom: boolean
  zoomChanges?: boolean
  maxGifBytes?: number
}

export type ExportRequest = { animation?: AnimationSettings; view?: boolean; hideTimes?: boolean }

interface Props {
  guide: Guide
  locale: Locale
  credit: boolean
  changeCredit: (next: boolean) => void
  close: () => void
  report: () => void
  initialAnimation?: AnimationSettings
  initialError?: string
  launch: (type: Output, request?: ExportRequest) => void
}

export function ExportDialog({
  locale,
  guide,
  credit,
  changeCredit,
  close,
  launch,
  report,
  initialAnimation,
  initialError,
}: Props) {
  const t = bilingual(locale)
  const [type, setType] = useState<Output | 'config'>(initialAnimation ? 'gif' : 'html')
  const [wordTimes, setWordTimes] = useState(false)
  const [delay, setDelay] = useState(initialAnimation?.delayMs ?? 2200)
  const [width, setWidth] = useState(initialAnimation?.width ?? 0)
  const targets = guide.steps.filter((s) => s.pin).length
  const multiple = guide.steps.length > 1
  const [format, setFormat] = useState<AnimationSettings['format']>(initialAnimation?.format ?? 'gif')
  const svg = format === 'svg'
  const [explicitZoom, setZoom] = useState(
    initialAnimation && !!(initialAnimation.zoom || initialAnimation.zoomChanges),
  )
  const zoom = explicitZoom ?? svg
  const [changes, setChanges] = useState(multiple && (!targets || !!initialAnimation?.zoomChanges))
  const zoomLabel = changes
    ? t('Zoom in on changes', '放大画面变化')
    : targets
      ? t('Zoom in on hotspots', '放大点击位置')
      : t('Add a hotspot to enable zoom', '添加点击点后可以放大演示')
  const [limit, setLimit] = useState(initialAnimation?.maxGifBytes ?? 0)
  const [error, setError] = useState(initialError)
  const animation: AnimationSettings = {
    format,
    delayMs: delay,
    width: width || undefined,
    zoom: zoom && !changes && targets > 0,
    zoomChanges: zoom && changes,
    maxGifBytes: svg ? undefined : limit || undefined,
  }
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
      if (type === 'gif') launch(format, { animation })
      else launch(type, { hideTimes: type === 'docx' && !wordTimes })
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
      'docx',
      FileText,
      t('Word document', 'Word 文档'),
      t('Editable text and embedded screenshots in a .docx file.', '导出 .docx，文字可编辑，截图嵌入文档。'),
    ],
    [
      'gif',
      Film,
      t('Animated GIF / SVG', 'GIF 动图 / SVG'),
      t('A looping demo with optional zoom for your README.', '插入 README 的循环演示，可自动放大。'),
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
            <Fragment key={key}>
              <button
                className={'export-option ' + key + (type === key ? ' selected' : '')}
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
              {key === 'docx' && type === 'docx' && guide.steps.some((s) => s.time !== null) && (
                <label className="switch-line word-times">
                  <input
                    type="checkbox"
                    checked={wordTimes}
                    onChange={(e) => setWordTimes(e.target.checked)}
                  />
                  {t('Include timestamps in headings', '标题中包含时间戳')}
                </label>
              )}
              {key === 'gif' && type === 'gif' && (
                <div
                  className="gif-settings"
                  role="group"
                  aria-label={t('Animation settings', '动图设置')}
                  onChange={() => setError(undefined)}
                >
                  <div
                    className="motion-format"
                    role="radiogroup"
                    aria-label={t('Animation format', '动图格式')}
                  >
                    {(['gif', 'svg'] as const).map((kind) => (
                      <label key={kind}>
                        <input
                          type="radio"
                          name="animation-format"
                          value={kind}
                          checked={kind === format}
                          onChange={() => setFormat(kind)}
                        />
                        <span>{kind.toUpperCase()}</span>
                      </label>
                    ))}
                    <span>
                      {svg
                        ? t('One file for the loop and stills.', '动图与各步静态图共用一个文件。')
                        : t('Works in most apps.', '适合在常见应用中分享。')}
                    </span>
                  </div>
                  <div className="gif-camera">
                    <label className="switch-line gif-zoom">
                      <input
                        type="checkbox"
                        aria-label={zoomLabel}
                        disabled={!targets && !multiple}
                        checked={animation.zoom || animation.zoomChanges}
                        onChange={(e) => setZoom(e.target.checked)}
                      />
                      {targets && multiple ? t('Zoom in on', '放大') : zoomLabel}
                    </label>
                    {targets > 0 && multiple && (
                      <select
                        aria-label={t('Zoom target', '放大目标')}
                        value={changes ? 'changes' : 'hotspots'}
                        onChange={(e) => {
                          setChanges(e.target.value === 'changes')
                          setZoom(true)
                        }}
                      >
                        <option value="hotspots">{t('hotspots', '点击位置')}</option>
                        <option value="changes">{t('changes', '画面变化')}</option>
                      </select>
                    )}
                  </div>
                  {animation.zoomChanges && (
                    <p className="fit-note">
                      {t(
                        'Show each change in the same close-up before and after. Masks apply to every frame. Hotspots stay hidden.',
                        '变化前后使用同一处特写。遮挡会应用到所有画面，不显示点击点。',
                      )}
                    </p>
                  )}
                  <div className={'gif-options' + (svg ? ' svg-options' : '')}>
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
                    {!svg && (
                      <label>
                        {t('File limit', '体积上限')}
                        <select value={limit} onChange={(e) => setLimit(+e.target.value)}>
                          <option value={0}>{t('None', '不限')}</option>
                          {[1, 2, 5, 10].map((m) => (
                            <option value={m * 1_000_000} key={m}>
                              {m} MB
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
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
                  {error ? (
                    <p className="fit-note" role="alert">
                      {error}
                    </p>
                  ) : svg ? (
                    <p className="fit-note">
                      {t(
                        'Preview to copy a README snippet. Some apps block SVG files.',
                        '预览后可复制 README 引用。部分应用不支持 SVG。',
                      )}
                    </p>
                  ) : limit > 0 ? (
                    <p className="fit-note">
                      {t(
                        'May reduce width and motion smoothness. All steps and timing stay intact.',
                        '可能缩小宽度、减少过渡帧。保留全部步骤和时长。',
                      )}
                    </p>
                  ) : null}
                </div>
              )}
            </Fragment>
          ))}
        </div>
        <button type="button" className="report-trigger" onClick={report}>
          <Bug size={18} />
          <strong>{t('Bug report', '问题报告')}</strong>
          <span>{t('PNG timeline + Markdown', '连拍图和 Markdown')}</span>
          <ArrowRight size={16} />
        </button>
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
        {type === 'gif' && (
          <button
            className="button gif-test"
            type="button"
            onClick={() => launch(format, { animation, view: true })}
          >
            {svg ? t('Preview SVG', '预览 SVG') : t('Preview GIF', '预览 GIF')}
          </button>
        )}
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
  const frame = usePreviewFrame(close)
  const t = bilingual(locale)
  useEffect(() => {
    let current = true
    void file.text().then((value) => {
      if (current) setHtml(withPreviewKeys(value, 'guide'))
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
