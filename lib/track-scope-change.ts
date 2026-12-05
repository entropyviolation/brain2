/**
 * lib/track-scope-change.ts — Did the Tracking views change, beyond a pen's "last used" stamp?
 *
 * Every new block stamps its pen's `lastUsedAt` (`stampPenUse` in `lib/time-tracking-store.ts`), which makes a new
 * `scopes` array. Syncs that read `scopes !== previous.scopes` as "the pens changed" then redid all their work on
 * every block. The habit sync re-checked every habit over all history, about 1 s on the main thread for each
 * accepted BIM line, so typing froze while a card filed (2026-12-05). This check ignores the stamp alone.
 */
import type { TrackPen, TrackScope } from "@/lib/time-tracking-store"

/** A pen without its "last used" stamp. */
function penShape(pen: TrackPen): string {
  const { lastUsedAt: _used, ...rest } = pen
  return JSON.stringify(rest)
}

/** True when a view or pen changed in any field but `lastUsedAt`. Unchanged objects are skipped by identity. */
export function scopesChangedBeyondUse(before: TrackScope[], after: TrackScope[]): boolean {
  if (before === after) return false
  if (before.length !== after.length) return true
  return after.some((scope, i) => {
    const old = before[i]!
    if (scope === old) return false
    if (scope.id !== old.id || scope.pens.length !== old.pens.length) return true
    const { pens: _a, ...restNew } = scope
    const { pens: _b, ...restOld } = old
    if (JSON.stringify(restNew) !== JSON.stringify(restOld)) return true
    return scope.pens.some((pen, j) => pen !== old.pens[j] && penShape(pen) !== penShape(old.pens[j]!))
  })
}
