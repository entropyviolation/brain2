/**
 * lib/modas/learning/stop.ts — Pause proposals that are not improving (M6, pure)
 *
 * If neither precision nor recall improved over 30 nights, proposals pause. A person can restart them.
 * A night with either number missing does not count toward the 30, and a window that still lacks one of
 * the two numbers does not pause: there is nothing to compare.
 */
export interface ScorePoint {
  night: string
  precision: number | null
  recall: number | null
}

export const STOP_DAYS = 30

/** True when the last `days` comparable nights improved on neither number. */
export function proposalsShouldPause(history: readonly ScorePoint[], days = STOP_DAYS): boolean {
  const comparable = history.filter((h) => h.precision !== null && h.recall !== null)
  if (comparable.length < days) return false
  const window = comparable.slice(-days)
  const first = window[0]!
  const last = window[window.length - 1]!
  const up = (a: number | null, b: number | null) => a !== null && b !== null && b > a
  return !up(first.precision, last.precision) && !up(first.recall, last.recall)
}

export const STOP_LINE = "Proposals are paused. Neither precision nor recall improved over 30 nights. Restart them whenever you want."
