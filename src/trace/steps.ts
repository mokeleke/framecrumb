import type { Locale, Point } from '../types'
import type { Shot, Timeline } from './events'

export type Selection = {
  shot: Shot
  time: number
  caption: string
  point?: Point
  delayed?: Shot
  navigation?: boolean
  interaction?: boolean
  scrolled?: boolean
  result?: boolean
}

function preceding(shots: Shot[], at: number) {
  let low = 0,
    high = shots.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (shots[mid].at <= at) low = mid + 1
    else high = mid
  }
  return shots[low - 1] as Shot | undefined
}

function sample<T>(list: T[], limit: number): T[] {
  if (list.length <= limit) return list
  if (limit <= 1) return list.slice(0, limit)
  return Array.from({ length: limit }, (_, i) => list[Math.round((i * (list.length - 1)) / (limit - 1))])
}

function plan({ pages, actions, popups }: Timeline, locale: Locale): Selection[] {
  const result = locale === 'zh' ? '查看结果' : 'Review the result'
  const selected: Selection[] = []
  const onlyPage = pages.size === 1 ? pages.keys().next().value : undefined
  let previousNavigation = false
  for (const [index, action] of actions.entries()) {
    const page = action.page ?? onlyPage
    const shots = page ? (pages.get(page) ?? []) : []
    const end = action.end ?? action.start
    const input = Math.max(action.start, Math.min(end, action.input ?? action.start))
    const next = actions[index + 1]?.start ?? Infinity
    if (action.navigation) {
      // Wait for the page to paint, but don't use a subsequent click's result.
      const shot = preceding(shots, Math.min(end + 1200, next)) ?? action.after
      if (shot && shot.at >= action.start) {
        selected.push({ shot, caption: action.label, time: shot.at, navigation: true })
        previousNavigation = true
      }
      continue
    }

    const candidate = preceding(shots, input)
    // An explicit action screenshot is more reliable than the throttled filmstrip.
    // Don't put a click marker over an unrelated or post-click image.
    const shot = action.before ?? (candidate && input - candidate.at <= 15000 ? candidate : undefined)
    if (shot) {
      if (previousNavigation && selected.at(-1)?.shot.file === shot.file) selected.pop()
      // WebKit can deliver the first paint milliseconds after sending the
      // input event. Keep a candidate only while the action is in flight and
      // a separate result frame exists. The pixel check happens on decode.
      const late = preceding(shots, Math.min(end, input + 80))
      const later = preceding(shots, Math.min(end + 6000, next))
      const delayed = !action.before && late && late.at > input && later && later.at > end ? late : undefined
      // A click can cause Playwright to bring a distant element into view
      // between filmstrip frames. Its point belongs to the new viewport.
      const scrolled =
        action.scrolledAt !== undefined && shot.at < action.scrolledAt && action.scrolledAt <= input
      const caption = scrolled ? (locale === 'zh' ? '滚动前的页面' : 'Page before scrolling') : action.label
      selected.push({
        shot,
        delayed,
        time: input,
        caption,
        point: scrolled ? undefined : action.point,
        interaction: true,
        scrolled,
      })
      previousNavigation = false
    }

    if (index + 1 === actions.length || !shot) {
      const until = Math.min(end + 6000, next)
      let last = preceding(shots, until)
      if (!last || last.at <= input || (action.after && action.after.at > last.at)) last = action.after
      if (page && index + 1 === actions.length) {
        // A popup opened by the last click can be the actual destination.
        for (const [child, popup] of popups) {
          if (popup.opener === page && popup.at >= action.start && popup.at <= end + 1000) {
            last = preceding(pages.get(child) ?? [], until) ?? last
          }
        }
      }
      if (last && last.at > input && last.at <= until && last.file !== selected.at(-1)?.shot.file) {
        selected.push({ shot: last, time: last.at, caption: result, result: true })
        previousNavigation = false
      }
    }
  }
  if (selected.length) return selected
  // Some archives contain only frames, or have no unambiguous action-to-page
  // link. Keep an editable filmstrip rather than inventing interactions.
  const frames = [...pages.values()].flat().sort((a, b) => a.at - b.at)
  const stills = sample(frames, 5)
  return stills.map((shot, i) => ({
    shot,
    time: shot.at,
    caption: i + 1 === stills.length ? result : locale === 'zh' ? '查看页面' : 'Review the page',
  }))
}

export function selectSteps(timelines: Timeline[], limit: number, locale: Locale): Selection[] {
  const plans = timelines
    .map((timeline) => ({ timeline, steps: plan(timeline, locale) }))
    .filter((p) => p.steps.length)
  // Different browsers can have unrelated monotonic clocks. When all origins
  // are present, use the wall time only for alignment and return relative seconds.
  const align = plans.every(({ timeline: t }) => t.wallTime !== undefined && t.origin !== undefined)
  let first = Infinity
  const items: Selection[] = []
  for (const { timeline, steps } of plans) {
    const origin = timeline.origin ?? steps[0].time
    const offset = align ? timeline.wallTime! - origin : 0
    first = Math.min(first, origin + offset)
    for (const item of steps) items.push({ ...item, time: item.time + offset })
  }
  items.sort((a, b) => a.time - b.time)
  const limited =
    limit === 1 && items.length ? [items.find((s) => s.point) ?? items[0]] : sample(items, limit)
  return limited.map((item) => ({ ...item, time: Math.round(Math.max(0, item.time - first) * 1000) / 1e6 }))
}
