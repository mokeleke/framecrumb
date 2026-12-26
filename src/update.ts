import type { Guide, Step } from './types'
import { replacement } from './model'

export interface Choice {
  previous: number
  next: number | null
  confidence: 'high' | 'review' | 'missing'
  score: number
}

export function reviseGuide(
  current: Guide,
  incoming: Step[],
  choices: (number | null)[],
  extras: number[],
): Guide {
  const steps: Step[] = []
  const todo = [...new Set(extras)].filter((n) => incoming[n] && !choices.includes(n)).sort((a, b) => a - b)
  for (const [i, previous] of current.steps.entries()) {
    const n = choices[i]
    if (n === null || !incoming[n]) {
      steps.push(previous)
      continue
    }
    while (todo.length && todo[0] < n) steps.push(incoming[todo.shift()!])
    const frame = incoming[n]
    steps.push({
      ...previous,
      ...replacement(previous, frame, frame.videoId),
      trace: frame.trace,
      pin: frame.pin ?? previous.pin,
    })
  }
  for (const n of todo) steps.push(incoming[n])
  return { ...current, steps }
}
