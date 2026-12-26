import type { Guide, Mark } from './types'
import type { Recipe } from './cli/recipe'

/** Editor -> CLI. Select a concrete input contract and emit only an allowlist of
 * fields. Keeping the original text and coordinates separate from screenshots
 * lets a maintainer review a small, readable diff before regenerating a guide. */
export function reusableConfig(guide: Guide): { kind: 'video' | 'trace' | 'images'; recipe: Recipe } {
  const { steps } = guide
  const first = steps[0]
  const trace = first.trace && steps.every((s) => s.trace?.id === first.trace!.id) ? first.trace : undefined
  const timed =
    !!first.videoId &&
    steps.every(
      (step, i) =>
        step.videoId === first.videoId && step.time !== null && (!i || step.time > steps[i - 1].time!),
    )
  const kind = trace ? 'trace' : timed ? 'video' : 'images'
  return {
    kind,
    recipe: {
      version: 1,
      title: guide.title,
      trace: trace ? { locale: trace.locale, length: trace.length } : undefined,
      steps: steps.map((step) => {
        const marks: Mark[] = [
          ...(step.burned ?? []).map((m) => ({ kind: 'mask' as const, ...m })),
          ...step.marks,
        ]
        const automatic = trace && step.pin?.x === step.hint?.x && step.pin?.y === step.hint?.y
        return {
          from: trace ? step.trace!.position : undefined,
          expect: trace ? step.trace!.action : undefined,
          at: timed ? step.time! : undefined,
          title: step.title,
          note: step.note,
          pin: automatic ? undefined : (step.pin ?? null),
          marks: marks.length ? marks : undefined,
        }
      }),
    },
  }
}
