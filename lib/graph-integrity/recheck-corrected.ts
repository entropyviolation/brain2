/**
 * lib/graph-integrity/recheck-corrected.ts — Recheck what was built on a corrected machine write (G7)
 *
 * Undoing a whole run already walks forward (`undo-apply.ts`). This is the other door: the person corrects one
 * machine write that is not a claim (takes off a list, a link or a type, or deletes an item a machine made).
 * The walk is the Correct BIMBY's `madeFrom`. Each open record it finds gets a recheck note. Nothing is undone.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { madeFrom, type ClaimChange, type ReasonLedger, type RecordLike } from "@/lib/correct/plan"
import { formatLocalDateKey } from "@/lib/date-utils"
import { allItemActivity } from "@/lib/item-activity"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { readClaim, type SelfClaim } from "@/lib/modas/claim"
import { useTaskStore } from "@/lib/task-store"
import type { ReversalRow } from "./reversal"

const BY: ItemWriteAttribution = { surface: "bim", name: "Recheck", actor: "person" }

let writing = false

/** Seeds for the walk: the ledger row, the Gardener tidy-up it came from, and the item when the correction deleted it. */
function seedsOf(rows: readonly ReversalRow[]): string[] {
  const seeds = new Set<string>()
  for (const r of rows) {
    if (r.placedRowId) seeds.add(r.placedRowId)
    if (r.tidyUpId) seeds.add(`gardener:${r.tidyUpId}`)
    if (r.kind === "item") seeds.add(r.itemId)
  }
  return [...seeds]
}

/**
 * Mark open records made from these reversals. The items the correction itself changed are left alone.
 * Returns the marks it wrote. A recheck write does not reverse structure, so this does not call itself.
 */
export function recheckCorrectedWrites(rows: readonly ReversalRow[], now = new Date()): ClaimChange[] {
  if (writing || !rows.length) return []
  const seeds = seedsOf(rows)
  if (!seeds.length) return []
  writing = true
  try {
    const tasks = useTaskStore.getState().tasks
    const claims = tasks
      .filter((t) => t.type === CLAIM_TYPE_ID)
      .map(readClaim)
      .filter((c): c is SelfClaim => !!c)
    const today = formatLocalDateKey(now)
    const note = `built on a ${rows[0]?.writer ?? "machine"} write corrected ${today}`
    const touched = new Set(rows.map((r) => r.itemId))
    const found = madeFrom(seeds, tasks as unknown as RecordLike[], allItemActivity() as ReasonLedger, claims, today, note).filter((c) => !touched.has(c.id))
    if (!found.length) return []
    runAsAction("Recheck", () => {
      for (const c of found) {
        const item = useTaskStore.getState().tasks.find((t) => t.id === c.id)
        if (item) commitItemEdit(c.id, { attributes: { ...(item.attributes ?? {}), ...c.set } }, BY, "recorded")
      }
    })
    return found
  } finally {
    writing = false
  }
}
