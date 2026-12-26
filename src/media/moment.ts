import { visualDistance, type Sample } from './detection'

export type Moment = { time: number; span?: number }

export function momentTimes(duration: number, { time, span = 2 }: Moment) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Invalid video duration.')
  if (!Number.isFinite(time) || time < 0 || time > duration)
    throw new RangeError('Choose a moment within the recording.')
  if (!Number.isFinite(span) || span < 0.25 || span > 6)
    throw new RangeError('Choose a window between 0.25 and 6 seconds.')

  // Keep the exact requested time on the grid. A short window also works deep
  // inside a long recording. Never request a frame one past the end.
  const end = duration - Math.min(0.001, duration / 2)
  const middle = Math.min(time, end)
  const left = Math.max(0, time - span / 2)
  const right = Math.min(end, time + span / 2)
  const step = Math.max(0.02, span / 50)
  const before = Math.min(25, Math.ceil((middle - left) / step))
  const after = Math.min(25, Math.ceil((right - middle) / step))
  const times: number[] = []
  for (let i = 0; i < before; ++i) times.push(left + ((middle - left) * i) / before)
  times.push(middle)
  for (let i = 1; i <= after; ++i) times.push(i === after ? right : middle + ((right - middle) * i) / after)
  return times
}

/** Preserve brief, reversible changes that would be noise in a tutorial. */
export function selectMoments(samples: Sample[], time: number, limit = 6) {
  if (!Number.isInteger(limit) || limit < 3 || limit > 6)
    throw new RangeError('Use a limit of 3 to 6 frames.')
  if (samples.length < 2) return { selected: samples.slice(), changed: false }
  const pivot = samples.reduce((a, b) => (Math.abs(a.time - time) <= Math.abs(b.time - time) ? a : b))
  const groups: Sample[] = []
  let start = 0
  for (let i = 1; i <= samples.length; ++i) {
    if (i < samples.length && visualDistance(samples[start], samples[i]) < 6) continue
    // Bracket a brief change closely. A long static lead-in or tail would
    // otherwise make a 100 ms reset look several seconds apart in the strip.
    const representative =
      start === 0 ? i - 1 : i === samples.length ? start : Math.floor((start + i - 1) / 2)
    groups.push(
      pivot.time >= samples[start].time && pivot.time <= samples[i - 1].time
        ? pivot
        : samples[representative],
    )
    start = i
  }
  if (groups.length === 1) {
    const mid =
      pivot === samples[0] || pivot === samples.at(-1) ? samples[Math.floor(samples.length / 2)] : pivot
    return { selected: [...new Set([samples[0], mid, samples.at(-1)!])], changed: false }
  }
  if (groups.length <= limit) return { selected: groups, changed: true }

  // Retain the frame the author picked, plus both ends. Prefer a different
  // state between two similar screens over another view of the same state.
  const chosen = [...new Set([0, groups.indexOf(pivot), groups.length - 1])]
  while (chosen.length < limit) {
    let next = -1,
      best = -1
    for (let k = 1; k < chosen.length; k++) {
      const a = groups[chosen[k - 1]],
        b = groups[chosen[k]]
      for (let i = chosen[k - 1] + 1; i < chosen[k]; i++) {
        const s = groups[i]
        const difference = Math.min(visualDistance(s, a), visualDistance(s, b))
        const gap = Math.min(s.time - a.time, b.time - s.time)
        const score = Math.log2(2 + difference) * Math.sqrt(gap)
        if (score > best) {
          best = score
          next = i
        }
      }
    }
    chosen.push(next)
    chosen.sort((a, b) => a - b)
  }
  return { selected: chosen.map((i) => groups[i]), changed: true }
}
