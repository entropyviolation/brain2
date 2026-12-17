/**
 * lib/reviewer-bimby/used.ts — Was Brain2 used on a day? (pure)
 *
 * The day review costs real tokens, so it runs only on a day the person used Brain2 themselves. A row counts when
 * the person made it: a BIM chat line, a Telegram line to BIM, an item they made or edited, or a block they painted.
 * Rows a machine made never count: phone sync (texts, calls, places), Screen Time, sleep and Health imports, and
 * ledger lines a model or rule wrote. Those still reach the week review.
 */
import type { StreamRow } from "@/lib/stream/stream"
import type { UseCheck } from "./types"

/** Rows the person made that a day needs before its review runs. A setting (`useReviewerStore.minUseRows`). */
export const MIN_USE_ROWS = 3

export function byPerson(row: StreamRow): boolean {
  if (row.machine) return false
  if (row.source === "chat" || row.source === "ingest" || row.source === "activity" || row.source === "item") return true
  return row.source === "block" && row.order === "recorded"
}

export function checkUse(rows: readonly StreamRow[], min = MIN_USE_ROWS): UseCheck {
  const bySource: Record<string, number> = {}
  let n = 0
  for (const r of rows) {
    if (!byPerson(r)) continue
    n += 1
    bySource[r.source] = (bySource[r.source] ?? 0) + 1
  }
  return { used: n >= min, rows: n, min, bySource }
}

export const skipReason = (u: UseCheck): string => `Brain2 not used: ${u.rows} of ${u.min} rows written by you`
