import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import { strToU8, zipSync } from 'fflate'
import movie from '../examples/recording/sample.webm'
import en from '../examples/recording/sample.srt'
import zh from '../examples/recording/sample.zh.srt'
import { downloadFile, fromData } from './images'
import { bilingual } from './model'
import type { Locale } from './types'
import { Modal } from './ui'

type Props = {
  locale: Locale
  close: () => void
  extract: (video: File, subtitles?: string) => void
  fallback: () => void
}

function downloadInputs() {
  const zip = zipSync(
    {
      'sample.webm': fromData(movie),
      'sample.srt': strToU8(en),
      'sample.zh.srt': strToU8(zh),
    },
    { level: 0 },
  )
  downloadFile(new Blob([new Uint8Array(zip)], { type: 'application/zip' }), 'framecrumb-sample.zip')
}

export function RecordingExample({ locale, close, extract, fallback }: Props) {
  const t = bilingual(locale)
  const [captions, enable] = useState(true)
  const [error, setError] = useState(false)
  const run = () => {
    const file = new File([fromData(movie)], 'sample.webm', { type: 'video/webm' })
    extract(file, captions ? (locale === 'zh' ? zh : en) : undefined)
  }
  return (
    <Modal
      {...{ locale, close }}
      title={t('Try a 10-second recording', '试用 10 秒录屏')}
      className="sample-modal"
    >
      {error ? (
        <div className="dialog-body">
          <p role="alert">
            {t(
              'This browser could not play the sample WebM. You can open the postcard example or download the recording to try on another device.',
              '当前浏览器无法播放示例 WebM。可以先试用明信片示例，或下载录屏后在其他设备上尝试。',
            )}
          </p>
        </div>
      ) : (
        <video
          src={movie}
          controls
          autoPlay
          muted
          playsInline
          loop
          aria-label={t('Checklist recording', '任务清单录屏')}
          onError={() => setError(true)}
        />
      )}
      {!error && (
        <div className="dialog-body">
          <h3>{t('A checklist, start to finish', '完成一张任务清单')}</h3>
          <p>
            {t(
              'Watch the recording or extract its steps now. Framecrumb will look for stable screens on this device.',
              '可以先看录屏，也可以直接提取步骤。Framecrumb 会在本机分析视频，找出停留稳定的画面。',
            )}
          </p>
          <label className="switch-line">
            <input type="checkbox" checked={captions} onChange={(e) => enable(e.target.checked)} />
            {t(
              'Fill instructions from the included English subtitles (.srt)',
              '从随附的中文字幕（.srt）填入操作说明',
            )}
          </label>
        </div>
      )}
      <div className="dialog-actions">
        <button className="text-button" onClick={downloadInputs}>
          <Download size={15} />
          {t('Video + subtitles', '下载视频和字幕')}
        </button>
        <button className="button primary" onClick={error ? fallback : run}>
          {error ? t('Edit example', '编辑示例') : t('Extract steps', '提取步骤')}
          <ArrowRight size={16} />
        </button>
      </div>
    </Modal>
  )
}
