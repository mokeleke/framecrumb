import type { Evidence } from './visual'

export type Match = {
  previous: number
  next: number | null
  confidence: 'high' | 'review' | 'missing'
  /** Visual similarity from 0 to 1. Zero for an unassigned step. */
  score: number
}

const FLOOR = 0.5

// Weighted common subsequence. Skipping either side costs nothing. A strong
// correspondence is worth more than several weak guesses wedged around it.
function optimum(weights: number[][], omitRow = -1, omitCol = -1) {
  const n = weights.length,
    m = weights[0].length
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  for (let i = n - 1; i >= 0; --i) {
    for (let j = m - 1; j >= 0; --j) {
      const w = i === omitRow && j === omitCol ? 0 : weights[i][j]
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], w + best[i + 1][j + 1])
    }
  }
  return best
}

export function align(pairs: Evidence[][]): Match[] {
  const results: Match[] = pairs.map((_, previous) => ({
    previous,
    next: null,
    confidence: 'missing',
    score: 0,
  }))
  if (!pairs.length || !pairs[0].length) return results
  const n = pairs.length,
    m = pairs[0].length
  const rows = pairs.map((row) => Math.max(...row.map((pair) => pair.score)))
  const cols = pairs[0].map((_, j) => Math.max(...pairs.map((row) => row[j].score)))
  const weights = pairs.map((row, i) =>
    row.map(({ score }, j) => {
      const strongest = Math.max(rows[i], cols[j])
      // A duplicate of one step is not a substitute for a deleted neighbour.
      if (score <= FLOOR || strongest - score > (strongest >= 0.99 ? 0.02 : 0.18)) return 0
      return (score - FLOOR) ** 2
    }),
  )
  const best = optimum(weights)
  for (let i = 0, j = 0; i < n && j < m;) {
    if (weights[i][j] && best[i][j] === weights[i][j] + best[i + 1][j + 1]) {
      const { score, clear } = pairs[i][j]
      // A candidate must stand out in both directions and survive a second
      // alignment with this pair excluded. Crossed unique frames can still
      // have two equally good *sequences*.
      const unique =
        !pairs[i].some((p, k) => k !== j && p.score > score - 0.05) &&
        !pairs.some((row, k) => k !== i && row[j].score > score - 0.05)
      const high = clear && score >= 0.975 && unique && best[0][0] - optimum(weights, i, j)[0][0] > 0.04
      results[i] = { previous: i, next: j, confidence: high ? 'high' : 'review', score }
      ++i
      ++j
    } else if (best[i][j + 1] > best[i + 1][j]) ++j
    else ++i
  }
  return results
}
