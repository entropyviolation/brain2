/**
 * lib/graph-integrity/read.ts — Probation and reversals over this device's ledger cache
 *
 * The pure parts live in `probation.ts` and `reversal.ts`. This file hands them the item history
 * (`allItemActivity`) and the Gardener's Accepts (`loadGardenerVerdicts`). Placement prompts call
 * `unconfirmedListsNow` when they build their snapshot.
 */
import { loadGardenerVerdicts, type GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import { allItemActivity } from "@/lib/item-activity"
import type { Task } from "@/lib/types"
import { useGraphIntegrityStore } from "./settings"
import { DEFAULT_PROBATION_LIVE_DAYS, liveDaysFromLedger, localDay, unconfirmedListIds, type ProbationOptions } from "./probation"

/** `gardener:<id>` for every tidy-up the person accepted. Auto-applied ones are not a yes. */
export function acceptedFromVerdicts(rows: readonly GardenerVerdictRow[]): Set<string> {
  const out = new Set<string>()
  for (const r of rows) if (r.verdict === "accept") out.add(`gardener:${r.tidyUpId}`) // the id `gardenerReasons` puts on the write
  return out
}

/** The person's live-day count (G3b), else the default. */
export function probationDaysNow(): number {
  try {
    return useGraphIntegrityStore.getState().probationDays || DEFAULT_PROBATION_LIVE_DAYS
  } catch {
    return DEFAULT_PROBATION_LIVE_DAYS
  }
}

export function probationOptionsNow(now = new Date(), probationDays = probationDaysNow()): ProbationOptions & { all: ReturnType<typeof allItemActivity> } {
  const all = allItemActivity()
  return { all, liveDays: liveDaysFromLedger(all), today: localDay(now.toISOString()), probationDays, accepted: acceptedFromVerdicts(loadGardenerVerdicts()) }
}

/** Per item, the list ids a machine placed and the person has not confirmed. Empty when the cache is empty. */
export function unconfirmedListsNow(items: readonly Pick<Task, "id" | "lists" | "links" | "type">[], now = new Date()): Map<string, string[]> {
  try {
    const { all, ...opts } = probationOptionsNow(now)
    return unconfirmedListIds(items, all, opts)
  } catch {
    return new Map()
  }
}
