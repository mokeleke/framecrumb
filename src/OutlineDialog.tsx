import { useEffect, useRef, useState } from 'react'
import { bilingual, clock, stepTitle } from './model'
import { emptyInstructions, NOTE_LIMIT, planInstructions } from './outline'
import { Thumbnail } from './Thumbnail'
import { MAX_STEPS, type Guide, type Locale } from './types'
import { Modal } from './ui'

interface Props {
  locale: Locale
  guide: Guide
  initial?: string
  close: () => void
  apply: (guide: Guide) => void
}

export function OutlineDialog({ locale, guide, initial = '', close, apply }: Props) {
  const t = bilingual(locale)
  const [text, write] = useState(initial)
  const [clean, strip] = useState(true)
  const [selected, select] = useState(() => emptyInstructions(guide))
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    input.current?.focus()
  }, [])
  const plan = planInstructions(guide, text, selected, clean)
  const all = selected.size === guide.steps.length
  const hasNotes = guide.steps.some((s) => s.note.trim())

  function toggle(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    select(next)
  }

  function status() {
    if (plan.count > MAX_STEPS)
      return t(`Keep up to ${MAX_STEPS} lines.`, `清单最多支持 ${MAX_STEPS} 条说明。`)
    if (plan.tooLong)
      return t(
        `Shorten item ${plan.tooLong} to ${NOTE_LIMIT} characters or fewer.`,
        `第 ${plan.tooLong} 条说明超过 ${NOTE_LIMIT} 字，请缩短。`,
      )
    if (plan.extra)
      return t(
        `${plan.extra} unmatched. Select more steps or remove lines.`,
        `有 ${plan.extra} 条未匹配，请多选步骤或减少行数。`,
      )
    if (!plan.count) return t('Existing instructions are skipped by default.', '默认跳过已有说明的步骤。')
    if (!plan.changed) return t('The instructions already match.', '说明与现有内容相同。')
    if (plan.replaced)
      return t(`Existing instructions to replace · ${plan.replaced}`, `将替换 ${plan.replaced} 条已有说明`)
    return t('Review the text for private details.', '请检查文字中是否有隐私信息。')
  }

  return (
    <Modal locale={locale} title={t('Paste a list', '粘贴清单')} close={close} className="outline-dialog">
      <div className="dialog-body">
        <div className="outline-source">
          <label htmlFor="outline-lines">{t('One instruction per line', '每行一条操作说明')}</label>
          <p id="outline-help">
            {t(
              'Lines go to checked steps in order. Blank lines are skipped.',
              '按顺序填入勾选的步骤，自动跳过空行。',
            )}
          </p>
          <textarea
            id="outline-lines"
            className="outline-input"
            ref={input}
            value={text}
            rows={6}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="outline-help"
            placeholder={t(
              '1. Open settings\n2. Choose Notifications\n3. Turn on the weekly digest',
              '1、打开设置\n2、选择通知\n3、开启每周摘要',
            )}
            onChange={(e) => write(e.target.value)}
          />
          <label className="outline-clean">
            <input type="checkbox" checked={clean} onChange={(e) => strip(e.target.checked)} />
            {t('Remove list markers', '去掉行首编号和列表符号')}
          </label>
        </div>
        <div className="outline-preview">
          <div className="space">
            <strong>
              {t('Selected', '已选')} · {selected.size}/{guide.steps.length}
            </strong>
            <button
              className="text-button"
              onClick={() =>
                select(
                  !all
                    ? new Set(guide.steps.map((s) => s.id))
                    : hasNotes
                      ? emptyInstructions(guide)
                      : new Set(),
                )
              }
            >
              {!all
                ? t('Select all steps', '选择全部步骤')
                : hasNotes
                  ? t('Only blank steps', '只选空白步骤')
                  : t('Clear selection', '取消全选')}
            </button>
          </div>
          <div className="outline-steps" role="group" aria-label={t('Steps to fill', '填入说明的步骤')}>
            {guide.steps.map((step, i) => {
              const note = plan.notes[i]
              const replacing = note !== undefined && !!step.note.trim() && note !== step.note
              return (
                <label key={step.id} className={note === undefined ? '' : 'assigned'}>
                  <input
                    type="checkbox"
                    checked={selected.has(step.id)}
                    onChange={() => toggle(step.id)}
                    aria-label={t(`Use step ${i + 1}`, `选择第 ${i + 1} 步`)}
                    aria-describedby={`outline-row-${i}`}
                  />
                  <Thumbnail step={step} />
                  <span id={`outline-row-${i}`}>
                    <strong>
                      {step.title.trim() && `${i + 1}. `}
                      {stepTitle(step, i, locale)}
                      {step.time !== null && <code> · {clock(step.time)}</code>}
                    </strong>
                    {replacing && (
                      <span className="outline-old">
                        {t('Replaces “', '将替换「')}
                        {step.note}
                        {t('”', '」')}
                      </span>
                    )}
                    {note !== undefined ? (
                      <span className="outline-new">{note}</span>
                    ) : (
                      <span className="outline-idle">
                        {step.note.trim() || t('No instructions', '暂无说明')}
                      </span>
                    )}
                  </span>
                </label>
              )
            })}
          </div>
        </div>
      </div>
      <div className="dialog-actions">
        <span role="status" className={plan.extra || plan.tooLong || plan.replaced ? 'outline-warning' : ''}>
          {status()}
        </span>
        <button className="button" onClick={close}>
          {t('Cancel', '取消')}
        </button>
        <button
          className="button primary"
          disabled={!plan.next}
          onClick={() => plan.next && apply(plan.next)}
        >
          {t(`Apply (${plan.changed})`, `应用（${plan.changed}）`)}
        </button>
      </div>
    </Modal>
  )
}
