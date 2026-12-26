import type { Guide } from './types'

type Entry = { guide: Guide; selected: string }
export type Session = Entry & { past: Entry[]; future: Entry[]; group?: string; saved?: Guide }
export type Action =
  | { type: 'start'; guide: Guide; index?: number; clean: boolean }
  | { type: 'change'; guide: Guide; selected?: string; group?: string }
  | { type: 'select'; selected: string }
  | { type: 'saved'; guide: Guide }
  | { type: 'undo' | 'redo' | 'break' | 'close' }

function entry({ guide, selected }: Session): Entry {
  return { guide, selected }
}

export function sessionReducer(session: Session | null, action: Action): Session | null {
  if (action.type === 'close') return null
  if (action.type === 'start') {
    const { guide, index = 0, clean } = action
    return { guide, selected: guide.steps[index].id, past: [], future: [], saved: clean ? guide : undefined }
  }
  if (!session) return session
  switch (action.type) {
    case 'change': {
      if (action.guide === session.guide) return session
      const join = action.group !== undefined && action.group === session.group
      const past = join ? session.past : [...session.past.slice(-59), entry(session)]
      const selected = action.selected ?? session.selected
      return { ...session, past, guide: action.guide, selected, future: [], group: action.group }
    }
    case 'select':
      return { ...session, selected: action.selected, group: undefined }
    case 'saved':
      return { ...session, saved: action.guide, group: undefined }
    case 'break':
      return { ...session, group: undefined }
    case 'undo':
    case 'redo': {
      const undo = action.type === 'undo'
      const from = undo ? 'past' : 'future'
      const to = undo ? 'future' : 'past'
      const other = session[from].at(-1)
      if (!other) return session
      return {
        ...session,
        ...other,
        group: undefined,
        [from]: session[from].slice(0, -1),
        [to]: [...session[to], entry(session)],
      }
    }
  }
}
