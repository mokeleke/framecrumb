import { useEffect, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowLeft,
  Bug,
  FileCode2,
  FileDiff,
  FileDown,
  FileText,
  Film,
  Image,
  LockKeyhole,
  MonitorDot,
  PenLine,
  RotateCcw,
  SquareDashedMousePointer,
  Upload,
  Zap,
} from 'lucide-react'
import { exampleCopy, exampleImage, samplePins } from './example'
import { RecordingExample } from './RecordingExample'
import { QuickCompare } from './review/QuickCompare'
import { MomentPicker } from './moment/MomentPicker'
import type { ComponentProps } from 'react'
import type { Run } from './App'
import { bilingual } from './model'
import { GitHubLink, LocaleButton, Logo, Modal } from './ui'
import { REPOSITORY, VERSION, type Locale } from './types'
import type { Output } from './exports'

interface Props {
  locale: Locale
  run: Run
  change: () => void
  pick: () => void
  openExample: (index: number) => void
  downloadExample: (type: Output) => void
  record?: () => void
  recording: boolean
  tryRecording: (video: File, subtitles?: string) => void
  tryTrace: () => void
  editMoment: ComponentProps<typeof MomentPicker>['edit']
}

function Example({ locale, open }: { locale: Locale; open: (index: number) => void }) {
  const t = bilingual(locale)
  const [index, setIndex] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const sample = exampleCopy(locale)
  const next = () => setIndex((index + 1) % sample.captions.length)
  const back = () => setIndex(Math.max(0, index - 1))
  const end = index === sample.captions.length - 1
  const nextTitle = end ? t('Restart example', '重播示例') : t('Next step', '下一步')
  useEffect(() => {
    let valid = true
    Promise.all([document.fonts.load('500 24px Inter'), document.fonts.load('750 34px Inter')]).finally(
      () => {
        if (valid) setLoaded(true)
      },
    )
    return () => {
      valid = false
    }
  }, [])
  return (
    <section
      className="demo-wrap"
      aria-label={t('Example guide', '示例指南')}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault()
          next()
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault()
          back()
        }
      }}
    >
      <div className="paper" aria-hidden="true" />
      <div className="demo">
        <div className="space demo-head">
          <div>
            <SquareDashedMousePointer size={17} />
            {t('Interactive example', '交互示例')}
          </div>
          <button onClick={() => open(index)} className="text-button">
            <PenLine size={14} />
            {t('Edit example', '编辑示例')}
          </button>
        </div>
        <div className="demo-screen">
          {loaded && (
            <img draggable={false} src={exampleImage(index)} width="1400" height="828" alt={sample.title} />
          )}
          <button
            type="button"
            onClick={next}
            title={nextTitle}
            aria-label={t(`Hotspot ${index + 1}`, `标记 ${index + 1}`) + ' · ' + nextTitle}
            className="hotspot"
            style={{ left: samplePins[index][0] / 14 + '%', top: samplePins[index][1] / 8.28 + '%' }}
          >
            {index + 1}
          </button>
        </div>
        <div className="demo-nav">
          <div aria-live="polite">
            <div className="kicker">{t(`STEP 0${index + 1} / 04`, `第 0${index + 1} 步 / 共 04 步`)}</div>
            <h2>{sample.captions[index]}</h2>
          </div>
          <div className="arrows">
            <button
              type="button"
              aria-label={t('Previous step', '上一步')}
              className="button circle"
              disabled={!index}
              onClick={back}
            >
              <ArrowLeft size={18} />
            </button>
            <button type="button" aria-label={nextTitle} className="button dark circle" onClick={next}>
              {end ? <RotateCcw size={17} /> : <ArrowRight size={18} />}
            </button>
          </div>
        </div>
        <div className="demo-progress">
          {sample.captions.map((v, i) => (
            <button
              key={i}
              aria-label={v}
              aria-current={i === index ? 'step' : undefined}
              className={i <= index ? 'seen' : ''}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

export function Home({
  locale,
  run,
  change,
  pick,
  record,
  recording,
  openExample,
  downloadExample,
  tryRecording,
  tryTrace,
  editMoment,
}: Props) {
  const t = bilingual(locale)
  const [help, setHelp] = useState(false)
  const [demo, setDemo] = useState(() => new URLSearchParams(location.search).get('demo'))
  function dismissSample() {
    setDemo(null)
    if (location.protocol !== 'file:') {
      const url = new URL(location.href)
      if (url.searchParams.get('demo') === demo) {
        url.searchParams.delete('demo')
        try {
          history.replaceState(null, '', url)
        } catch {
          /* preview sandbox */
        }
      }
    }
  }
  const outputs = [
    ['html', FileCode2, t('Clickable guide', '交互指南'), t('One offline HTML file', '一个独立 HTML 文件')],
    ['docx', FileText, t('Word', 'Word 文档'), t('Editable .docx file', '可编辑的 .docx 文件')],
    ['markdown', FileDown, t('Markdown', 'Markdown'), t('README + PNG images', 'README 与 PNG 图片')],
    ['gif', Film, t('Animated GIF', 'GIF 动图'), t('A looping walkthrough', '循环演示各个步骤')],
    ['sheet', Image, t('Step sheet', '步骤长图'), t('All steps in one PNG', '一张 PNG 看全程')],
  ] as const
  return (
    <div className="home" inert={recording}>
      <header className="home-header container">
        <Logo />
        <div className="header-controls">
          <button className="button quiet moment-trigger" onClick={() => setDemo('moment')}>
            <Bug size={16} />
            {t('Video to bug report', '录屏转问题报告')}
          </button>
          <button className="button quiet compare-trigger" onClick={() => setDemo('compare')}>
            <FileDiff size={16} />
            {t('Compare screens', '对比画面')}
          </button>
          <button className="button quiet help-trigger" onClick={() => setHelp(true)}>
            {t('How it works', '使用说明')}
          </button>
          <LocaleButton locale={locale} change={change} />
          <div className="sep" />
          <GitHubLink locale={locale} />
        </div>
      </header>
      <main className="container">
        <div className="hero">
          <div className="pitch">
            <div className="overline">
              <span className="record-dot" />
              {t('SCREEN TO STEPS', '从录屏到步骤')}
            </div>
            <h1>
              {locale === 'en' ? (
                <>
                  Turn recordings
                  <br />
                  into <em>clickable</em>
                  <br className="break-small" /> guides.
                </>
              ) : (
                <>
                  把录屏变成
                  <br />
                  <em>可点击</em>的指南。
                </>
              )}
            </h1>
            <p className="intro">
              {t(
                'Framecrumb finds the key moments in your video. Add instructions, hide private details and share a step-by-step guide.',
                '自动从录屏中挑出关键画面。补上说明、遮住隐私，再把操作步骤分享给别人。',
              )}
            </p>
            <div
              className="drop-area"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest('button, a')) pick()
              }}
            >
              <div className="actions">
                <button type="button" className="button primary large" onClick={pick}>
                  <Upload size={18} />
                  {t('Choose files', '选择文件')}
                </button>
                {record && (
                  <button type="button" className="button large" onClick={record}>
                    <MonitorDot size={19} />
                    {t('Record screen', '录制屏幕')}
                  </button>
                )}
              </div>
              <span>
                {t('or drop a video, screenshots, or ', '也可以拖入录屏、截图或 ')}
                <code>trace.zip</code>
              </span>
            </div>
            <div className="privacy-line">
              <span>
                <LockKeyhole size={15} />
                {t('No uploads or sign-up', '无需上传或注册')}
              </span>
              <button className="text-button" onClick={() => setDemo('recording')}>
                {t('Try a 10s recording', '试用 10 秒录屏')}
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
          <Example locale={locale} open={openExample} />
        </div>
        <section className="samples">
          <div className="samples-head">
            <h2>{t('One guide, five ways to share', '一份指南，五种分享方式')}</h2>
            <span>{t('Download a sample below', '点击下方格式下载示例')}</span>
          </div>
          <div className="outputs">
            {outputs.map(([key, Icon, title, detail]) => (
              <button key={key} className={'sample ' + key} onClick={() => downloadExample(key)}>
                <span className="visually-hidden">{t('Download example', '下载示例文件')} </span>
                <span className="file-icon">
                  <Icon size={21} />
                </span>
                <span className="file-description">
                  <strong>{title}</strong>
                  <span>{detail}</span>
                </span>
                <ArrowDownToLine size={16} className="sample-save" />
              </button>
            ))}
          </div>
        </section>
        <nav className="worked-examples" aria-label={t('Worked examples', '操作示例')}>
          <button type="button" className="text-button" onClick={() => tryTrace()}>
            {t('Try a Playwright trace', '试用 Playwright 跟踪文件')} <ArrowRight size={14} />
          </button>
          {location.protocol !== 'file:' && (
            <>
              <a className="text-button" href={'./learn/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('From video to five steps', '录屏变成五步指南')}
              </a>
              <a className="text-button" href={'./word/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('Screenshots to Word', '截图转 Word 手册')}
              </a>
              <a className="text-button" href={'./readme-svg/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('One SVG for a README', '用一个 SVG 分享动图和截图')}
              </a>
              <a className="text-button" href={'./zoom/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('Auto-zoom a GIF', '自动放大变化，做成动图')}
              </a>
              <a className="text-button" href={'./bug-report/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('Catch a flickering switch', '记录一闪而过的开关状态')}
              </a>
              <a className="text-button" href={'./playwright/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('From test to README', '从测试生成 README')}
              </a>
              <a className="text-button" href={'./pull-request/' + (locale === 'zh' ? 'zh.html' : '')}>
                {t('Before and after in a PR', '在 PR 中对比改动')}
              </a>
            </>
          )}
        </nav>
      </main>
      <footer className="container home-footer">
        <span>
          <Zap size={14} />
          {t('Free and open source', '免费开源')} · MIT · v{VERSION}
        </span>
        <div>
          <button className="text-button moment-footer" onClick={() => setDemo('moment')}>
            {t('Video to bug report', '录屏转问题报告')}
          </button>
          <button className="text-button compare-footer" onClick={() => setDemo('compare')}>
            {t('Compare screens', '对比画面')}
          </button>
          <button className="text-button help-footer" onClick={() => setHelp(true)}>
            {t('How it works', '使用说明')}
          </button>
          {location.protocol !== 'file:' && (
            <a className="text-button" download="Framecrumb.html" href="./index.html">
              <ArrowDownToLine size={15} />
              {t('Download offline app', '下载离线版')}
            </a>
          )}
          <a className="text-button" href={REPOSITORY + '/issues'} target="_blank" rel="noreferrer">
            {t('Feedback', '反馈')}
          </a>
        </div>
      </footer>
      {demo === 'compare' && <QuickCompare {...{ locale, run }} close={dismissSample} />}
      {(demo === 'moment' || demo === 'flash') && (
        <MomentPicker
          inboxExample={demo === 'flash'}
          {...{ locale, run }}
          close={dismissSample}
          edit={(...args) => {
            dismissSample()
            editMoment(...args)
          }}
        />
      )}
      {demo === 'recording' && (
        <RecordingExample
          locale={locale}
          close={dismissSample}
          extract={(video, srt) => {
            dismissSample()
            tryRecording(video, srt)
          }}
          fallback={() => {
            dismissSample()
            openExample(0)
          }}
        />
      )}
      {help && (
        <Modal locale={locale} title={t('How it works', '使用说明')} close={() => setHelp(false)}>
          <div className="dialog-body help-copy">
            <h3>{t('1. Start with what you have', '1. 导入已有素材')}</h3>
            <p>
              {t(
                'Choose one MP4 or WebM, a batch of JPG, PNG or WebP screenshots, a Playwright trace.zip with screenshots, or a saved .crumb project. You can also paste a screenshot.',
                '导入一段 MP4 或 WebM、多张 JPG、PNG 或 WebP、含截图的 Playwright trace.zip 或之前保存的 .crumb 项目，也可以直接粘贴截图。',
              )}
            </p>
            <h3>{t('2. Check the steps', '2. 核对操作步骤')}</h3>
            <p>
              {t(
                'For video, we look for changes that settle into a stable screen. Short menus can be missed. Scrub the original to add or replace a frame. Add titles and click targets yourself.',
                '录屏通过画面变化和稳定时间选帧，可能漏掉一闪而过的菜单。可以在原片时间轴上增补或替换截图，再手动添加说明和点击位置。',
              )}
            </p>
            <p>
              {t(
                'Have subtitles? Import SRT or VTT from the video toolbar. Use Refresh screenshots to compare a revised recording with your current steps.',
                '有字幕的话，可以在视频工具栏导入 SRT 或 VTT。界面改版后，用“更新截图”将新录屏与已有步骤逐一比对。',
              )}
            </p>
            <p>
              {t(
                'If you already have a checklist, choose Paste a list beside the instructions. Enter one line per step. Check the preview before applying the text.',
                '如果已有操作清单，在说明旁选择“粘贴清单”，每行一条。核对文字与截图的对应关系，再一起填入。',
              )}
            </p>
            <h3>{t('3. Share only the right pixels', '3. 只分享想给人看的内容')}</h3>
            <p>
              {t(
                'Draw a solid mask over anything sensitive. Check every step before sharing. Exports contain the selected images and your text, never the source recording, audio or raw trace.',
                '用实色遮挡覆盖隐私，分享前逐步检查。导出内容只含选定的图像和文字，不包含原始视频、音频或跟踪文件。',
              )}
            </p>
            <p>
              {t(
                'Save an editable .crumb copy before closing the tab. Masks become permanent in that copy. There is no automatic cloud save.',
                '关闭标签页前请保存 .crumb 项目。保存后的遮挡无法撤销。项目不自动上传或保存到云端。',
              )}
            </p>
            <p>
              <a
                className="text-button"
                href={'https://mokeleke.github.io/framecrumb/learn/' + (locale === 'zh' ? 'zh.html' : '')}
                target="_blank"
                rel="noreferrer"
              >
                {t('Compare the recording and finished guide', '对照原始录屏与成品指南')} ↗
              </a>
            </p>
            <button
              className="button dark"
              onClick={() => {
                setHelp(false)
                openExample(0)
              }}
            >
              {t('Try the example', '试用示例')}
              <ArrowRight size={16} />
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
