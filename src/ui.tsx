import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Check, CircleAlert, Languages, X } from 'lucide-react'
import { bilingual } from './model'
import { REPOSITORY, type Locale } from './types'

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className={'brand' + (small ? ' compact' : '')}>
      <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
        <rect width="40" height="40" rx="11" fill="#f34d2f" />
        <path d="M7 8h15v5H12v6H7zM33 32H18v-5h10v-6h5zM16 14l10 6-10 6z" fill="#fff" />
      </svg>
      <span>Framecrumb</span>
    </span>
  )
}

export function GitHubLink({ locale, iconOnly = false }: { locale: Locale; iconOnly?: boolean }) {
  const t = bilingual(locale)
  return (
    <a
      className={'button github-link' + (iconOnly ? ' icon' : '')}
      href={REPOSITORY}
      target="_blank"
      rel="noreferrer"
      aria-label={iconOnly ? 'GitHub' : undefined}
      title={t('Open the Framecrumb repository on GitHub', '打开 Framecrumb 的 GitHub 仓库')}
    >
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="currentColor">
        <path d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.11.8-.25.8-.56v-2.16c-3.26.7-3.95-1.38-3.95-1.38-.53-1.35-1.3-1.71-1.3-1.71-1.04-.72.08-.7.08-.7 1.16.08 1.78 1.2 1.78 1.2 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.74-1.55-2.6-.3-5.32-1.3-5.32-5.8 0-1.29.45-2.34 1.2-3.16-.12-.3-.52-1.5.12-3.11 0 0 .99-.31 3.2 1.2a11.5 11.5 0 0 1 5.84 0c2.21-1.51 3.2-1.2 3.2-1.2.64 1.6.24 2.81.12 3.11.75.82 1.2 1.87 1.2 3.16 0 4.51-2.73 5.5-5.34 5.79.42.37.8 1.09.8 2.2v3.15c0 .31.22.67.81.56A11.6 11.6 0 0 0 12 .7Z" />
      </svg>
      {!iconOnly && (
        <>
          <span className="repo-label">{t('Star on GitHub', '在 GitHub 收藏')}</span>
          <span className="repo-short">GitHub</span>
        </>
      )}
    </a>
  )
}

export function LocaleButton({ locale, change }: { locale: Locale; change: () => void }) {
  const text = bilingual(locale)('中文', 'English')
  return (
    <button type="button" className="button quiet language" onClick={change} title={text} aria-label={text}>
      <Languages size={18} />
      <span>{text}</span>
    </button>
  )
}

// A preview can open while the progress dialog is still on screen. Retain the
// editor control as a fallback when the temporary opener has been unmounted.
const openers = new WeakMap<HTMLDialogElement, HTMLElement[]>()

export function Modal({
  locale,
  title,
  close,
  children,
  className = '',
}: {
  locale: Locale
  title: string
  close: () => void
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close while the dialog is still connected so the browser restores focus
  // to its opener, including when a progress dialog replaces another dialog.
  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    const parent = opener?.closest('dialog')
    const targets = opener instanceof HTMLElement ? [opener] : []
    if (parent) targets.push(...(openers.get(parent) ?? []))
    openers.set(dialog, targets)
    dialog.showModal()
    return () => {
      dialog.close()
      // WebKit can leave focus on the body after closing a focused iframe.
      queueMicrotask(() => {
        if (document.activeElement === document.body) {
          targets.find((target) => target.isConnected)?.focus({ preventScroll: true })
        }
      })
    }
  }, [])
  return (
    <dialog
      className={'modal ' + className}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        // React can bubble a nested dialog's cancel to the dialog underneath.
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
        }
      }}
      aria-label={title}
    >
      <div className="dialog-header">
        <h2>{title}</h2>
        <button
          type="button"
          aria-label={bilingual(locale)('Close', '关闭')}
          className="button icon quiet"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export interface Job {
  label: string
  value?: number
  controller: AbortController
}

export function Progress({ job, locale }: { job: Job; locale: Locale }) {
  const t = bilingual(locale)
  return (
    <Modal className="progress-dialog" locale={locale} title={job.label} close={() => job.controller.abort()}>
      <div className="dialog-body">
        <progress aria-label={job.label} max={1} value={job.value} />
        <div className="space">
          <span className="muted">
            {job.value === undefined
              ? t('Working on this device…', '正在本机处理…')
              : Math.floor(job.value * 100) + '%'}
          </span>
          <button className="button small" onClick={() => job.controller.abort()}>
            {t('Cancel', '取消')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export interface AlertMessage {
  message: string
  error?: boolean
  warning?: boolean
}
export function Toast({ info, close, locale }: { info: AlertMessage; close: () => void; locale: Locale }) {
  return (
    <div
      className={'toast' + (info.error ? ' error' : info.warning ? ' warning' : '')}
      role={info.error ? 'alert' : 'status'}
    >
      {info.error || info.warning ? <CircleAlert size={19} /> : <Check size={18} />}
      <span>{info.message}</span>
      <button type="button" onClick={close} aria-label={bilingual(locale)('Dismiss', '知道了')}>
        <X size={17} />
      </button>
    </div>
  )
}
