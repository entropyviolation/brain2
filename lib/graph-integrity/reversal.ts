/**
 * lib/graph-integrity/reversal.ts — When the person undoes a machine write, that is a No (G4)
 *
 * Graph integrity G4 (`docs/GRAPH_INTEGRITY_PLAN.md`). Only an active reversal counts: the person moves an item off a
 * list a machine put it on, unlinks a machine-made link, changes a machine-set type, or deletes an item a machine
 * made, inside `windowDays` (default 14) of that write. Never opening it records nothing.
 *
 * Pure: reads the item's history and the new row, returns verdict rows. `lib/item-activity.ts` and the task
 * store's delete call it; `lib/bim-scorecard/reversals.ts` keeps the rows.
 */
import { itemWriteSurfaceLabel, type ItemWriteAttribution } from "@/lib/item-write-source"
import type { ItemActivityEntry } from "@/lib/item-activity"
import { chronological, placingIndex, rowActor, type StructureKind } from "./probation"

export const DEFAULT_REVERSAL_WINDOW_DAYS = 14

const DAY_MS = 86_400_000

const KIND_OF_FIELD: Record<string, StructureKind> = { lists: "list", links: "link", type: "type" }

export type ReversalHow = "moved" | "removed" | "unlinked" | "retyped" | "deleted"

export interface ReversalRow {
  /** Stable: the reversing row (or delete) and the fact, so a resend is kept once. */
  id: string
  at: string
  verdict: "reverted"
  itemId: string
  /** The writer judged: the attribution's name (a BIMBY, the Gardener), else its surface label. */
  writer: string
  surface: string
  runId?: string
  /** What was undone. `item` for a delete of an item a machine made. */
  kind: StructureKind | "item"
  /** List id, link target id, type id, or the item id for a delete. */
  target: string
  how: ReversalHow
  /** When the machine wrote it, and that ledger row's id. */
  placedAt: string
  placedRowId: string
  /** Set when the Gardener wrote it: the tidy-up id from `gardener:<id>`. */
  tidyUpId?: string
}

/** The name a verdict is filed under. */
export function writerOf(attribution: ItemWriteAttribution | undefined): string {
  if (!attribution) return "unknown"
  return attribution.name?.trim() || itemWriteSurfaceLabel(attribution.surface)
}

function tidyUpOf(row: ItemActivityEntry): string | undefined {
  const hit = (row.derivedFrom ?? []).find((id) => id.startsWith("gardener:"))
  return hit ? hit.slice("gardener:".length) : undefined
}

function within(placedAt: string, at: string, windowDays: number): boolean {
  const a = Date.parse(placedAt)
  const b = Date.parse(at)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false
  return b >= a && b - a <= windowDays * DAY_MS
}

function verdict(placedBy: ItemActivityEntry, base: Omit<ReversalRow, "verdict" | "writer" | "surface" | "placedAt" | "placedRowId">): ReversalRow {
  const a = placedBy.attribution
  const tidyUpId = tidyUpOf(placedBy)
  return {
    ...base,
    verdict: "reverted",
    writer: writerOf(a),
    surface: a?.surface ?? "unknown",
    ...(a?.runId ? { runId: a.runId } : {}),
    placedAt: placedBy.at,
    placedRowId: placedBy.id,
    ...(tidyUpId ? { tidyUpId } : {}),
  }
}

/**
 * The reversals one new row makes. `existing` is the item's history before it. Only a person row can reverse;
 * a machine undoing a machine is not the person's No.
 */
export function reversalsFor(
  existing: readonly ItemActivityEntry[],
  entry: ItemActivityEntry,
  windowDays = DEFAULT_REVERSAL_WINDOW_DAYS,
): ReversalRow[] {
  if (rowActor(entry) !== "person") return []
  const removedAny = entry.changes.some((c) => c.removed?.length && KIND_OF_FIELD[c.field])
  if (!removedAny) return []
  const ordered = chronological(existing)
  const out: ReversalRow[] = []
  for (const change of entry.changes) {
    const kind = KIND_OF_FIELD[change.field]
    if (!kind || !change.removed?.length) continue
    for (const target of change.removed) {
      const at = placingIndex(ordered, { kind, target })
      if (at < 0) continue
      const placedBy = ordered[at]!
      if (rowActor(placedBy) !== "machine" || !within(placedBy.at, entry.at, windowDays)) continue
      const how: ReversalHow = kind === "link" ? "unlinked" : kind === "type" ? "retyped" : change.added?.length ? "moved" : "removed"
      out.push(verdict(placedBy, { id: `rev:${entry.id}:${kind}:${target}`, at: entry.at, itemId: entry.itemId, kind, target, how }))
    }
  }
  return out
}

/**
 * A delete is a reversal when a machine made the item inside the window. `frame` is the write frame open at the
 * delete: a machine frame (the Gardener merging, the Lists BIMBY tidying) is not the person's No.
 */
export function deleteReversal(
  existing: readonly ItemActivityEntry[],
  itemId: string,
  at: string,
  frameActor: "person" | "machine" | undefined,
  windowDays = DEFAULT_REVERSAL_WINDOW_DAYS,
): ReversalRow | null {
  if (frameActor === "machine") return null
  const made = chronological(existing).find((r) => r.create)
  if (!made || rowActor(made) !== "machine" || !within(made.at, at, windowDays)) return null
  return verdict(made, { id: `rev:delete:${itemId}:${at}`, at, itemId, kind: "item", target: itemId, how: "deleted" })
}

/** Per writer, the machine structural writes in the ledger: each list, link or type placed, and each item made. */
export function machineWrites(all: Record<string, readonly ItemActivityEntry[]>, since?: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const rows of Object.values(all)) {
    if (!Array.isArray(rows)) continue
    for (const row of rows) {
      if (!row?.at || (since && row.at < since) || rowActor(row) !== "machine") continue
      let n = row.create ? 1 : 0
      for (const c of row.changes) if (KIND_OF_FIELD[c.field]) n += c.added?.length ?? 0
      if (n) out.set(writerOf(row.attribution), (out.get(writerOf(row.attribution)) ?? 0) + n)
    }
  }
  return out
}
