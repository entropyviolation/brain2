/**
 * lib/graph-integrity/probation.ts — Which machine-made structure the person has not confirmed (G3)
 *
 * Graph integrity G3 (`docs/GRAPH_INTEGRITY_PLAN.md`). A list membership, link or type that a machine wrote is
 * `unconfirmed` until the person accepts it, edits that same field, or keeps it through `probationDays` live days.
 * A live day is a day the person did something (a person row anywhere in the ledger, or any extra day the caller
 * knows was live); absence only counts on those days, so a week away confirms nothing.
 *
 * Computed when read, from the item history (`lib/item-activity.ts`). No new store. Pure: no stores, no clock.
 * Rows from before G3 carry no ids, so a fact with no row that placed it reads `legacy` and counts as confirmed:
 * there is nothing to say about it.
 */
import { itemWriteActor } from "@/lib/item-write-source"
import type { ItemActivityEntry } from "@/lib/item-activity"
import type { Task } from "@/lib/types"

/** The three kinds of structure later placement models read as the map. */
export type StructureKind = "list" | "link" | "type"

export interface StructureFact {
  kind: StructureKind
  itemId: string
  /** A list id, a link's target id, or a type id. */
  target: string
}

export type StandingWhy =
  /** The person placed it. */
  | "person"
  /** No row says who placed it (before G3). */
  | "legacy"
  /** A machine placed it and the person said yes (a Gardener Accept, an approved run). */
  | "accepted"
  /** A machine placed it and the person later edited that field and kept it. */
  | "edited"
  /** A machine placed it and it stayed through enough live days. */
  | "kept"
  /** A machine placed it and none of the above yet. */
  | "probation"

export interface FactStanding {
  fact: StructureFact
  confirmed: boolean
  why: StandingWhy
  /** The ledger row that placed it, when known. */
  placedBy?: ItemActivityEntry
  /** Live days since it was placed (machine-made facts only). */
  liveDaysKept: number
}

/** Default live days a machine-made fact stays unconfirmed. A per-person setting may pass another. */
export const DEFAULT_PROBATION_LIVE_DAYS = 7

/** The words a placement prompt shows beside an unconfirmed fact. */
export const UNCONFIRMED_LABEL = "unconfirmed, machine-made"

export interface ProbationOptions {
  /** Local day keys (YYYY-MM-DD) the person was live. */
  liveDays: ReadonlySet<string>
  /** Today's local day key. */
  today: string
  probationDays?: number
  /**
   * Ids the person said yes to: a `derivedFrom` id (`gardener:<tidy-up id>`) or a run id. A placing row that
   * names one reads `accepted`.
   */
  accepted?: ReadonlySet<string>
}

const FIELD: Record<StructureKind, string> = { list: "lists", link: "links", type: "type" }

/** Local day key of an ISO time. */
export function localDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Oldest first; equal times keep write order. */
export function chronological(rows: readonly ItemActivityEntry[]): ItemActivityEntry[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => (a.row.at === b.row.at ? a.index - b.index : a.row.at < b.row.at ? -1 : 1))
    .map((x) => x.row)
}

/** The item's structure as it stands now. */
export function itemStructure(item: Pick<Task, "id" | "lists" | "links" | "type">): StructureFact[] {
  const out: StructureFact[] = []
  for (const id of new Set(item.lists ?? [])) out.push({ kind: "list", itemId: item.id, target: id })
  for (const id of new Set((item.links ?? []).map((l) => l.targetId).filter(Boolean))) out.push({ kind: "link", itemId: item.id, target: id })
  if (typeof item.type === "string" && item.type.trim()) out.push({ kind: "type", itemId: item.id, target: item.type })
  return out
}

/** True when this row put `fact` on the item (a change that added it, or the create that made it with it). */
export function rowPlaces(row: ItemActivityEntry, fact: Pick<StructureFact, "kind" | "target">): boolean {
  const field = FIELD[fact.kind]
  if (row.changes.some((c) => c.field === field && c.added?.includes(fact.target))) return true
  if (!row.create || !row.structure) return false
  const s = row.structure
  return fact.kind === "list" ? !!s.lists?.includes(fact.target) : fact.kind === "link" ? !!s.links?.includes(fact.target) : s.type === fact.target
}

/** True when this row took `fact` off the item. */
export function rowRemoves(row: ItemActivityEntry, fact: Pick<StructureFact, "kind" | "target">): boolean {
  return row.changes.some((c) => c.field === FIELD[fact.kind] && c.removed?.includes(fact.target))
}

/** Index (in `rows`, oldest first) of the last row that placed `fact`, or -1. */
export function placingIndex(rows: readonly ItemActivityEntry[], fact: Pick<StructureFact, "kind" | "target">): number {
  for (let i = rows.length - 1; i >= 0; i--) if (rowPlaces(rows[i]!, fact)) return i
  return -1
}

/** A row's actor. Rows with no attribution (legacy free-string source) count as the person's. */
export function rowActor(row: ItemActivityEntry): "person" | "machine" {
  return row.attribution ? itemWriteActor(row.attribution) : "person"
}

/** Live days after `fromDay`, up to and including `today`. */
export function liveDaysSince(fromDay: string, today: string, liveDays: ReadonlySet<string>): number {
  let n = 0
  for (const d of liveDays) if (d > fromDay && d <= today) n += 1
  return n
}

/** How one fact stands. `rows` is the item's history, any order. */
export function factStanding(rows: readonly ItemActivityEntry[], fact: StructureFact, opts: ProbationOptions): FactStanding {
  const ordered = chronological(rows)
  const at = placingIndex(ordered, fact)
  if (at < 0) return { fact, confirmed: true, why: "legacy", liveDaysKept: 0 }
  const placedBy = ordered[at]!
  if (rowActor(placedBy) === "person") return { fact, confirmed: true, why: "person", placedBy, liveDaysKept: 0 }
  const kept = liveDaysSince(localDay(placedBy.at), opts.today, opts.liveDays)
  const accepted = opts.accepted
  const yes =
    !!accepted &&
    ((placedBy.attribution?.runId && accepted.has(placedBy.attribution.runId)) || (placedBy.derivedFrom ?? []).some((id) => accepted.has(id)))
  if (yes) return { fact, confirmed: true, why: "accepted", placedBy, liveDaysKept: kept }
  const field = FIELD[fact.kind]
  const edited = ordered.slice(at + 1).some((r) => rowActor(r) === "person" && r.changes.some((c) => c.field === field))
  if (edited) return { fact, confirmed: true, why: "edited", placedBy, liveDaysKept: kept }
  const need = opts.probationDays ?? DEFAULT_PROBATION_LIVE_DAYS
  if (kept >= need) return { fact, confirmed: true, why: "kept", placedBy, liveDaysKept: kept }
  return { fact, confirmed: false, why: "probation", placedBy, liveDaysKept: kept }
}

/** Every fact on the item and how it stands. */
export function itemStandings(
  item: Pick<Task, "id" | "lists" | "links" | "type">,
  rows: readonly ItemActivityEntry[],
  opts: ProbationOptions,
): FactStanding[] {
  if (!rows.length) return itemStructure(item).map((fact) => ({ fact, confirmed: true, why: "legacy" as const, liveDaysKept: 0 }))
  return itemStructure(item).map((fact) => factStanding(rows, fact, opts))
}

/** Days with at least one person row anywhere in the ledger. */
export function liveDaysFromLedger(all: Record<string, readonly ItemActivityEntry[]>): Set<string> {
  const days = new Set<string>()
  for (const rows of Object.values(all)) {
    if (!Array.isArray(rows)) continue
    for (const row of rows) if (row?.at && rowActor(row) === "person") days.add(localDay(row.at))
  }
  return days
}

/**
 * Per item: the targets of `kind` (list ids, link targets, or the type id) that a machine placed and the person
 * has not confirmed. Items with none are left out.
 */
export function unconfirmedTargets(
  items: readonly Pick<Task, "id" | "lists" | "links" | "type">[],
  all: Record<string, readonly ItemActivityEntry[]>,
  opts: ProbationOptions,
  kind: StructureKind,
): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const item of items) {
    const rows = all[item.id]
    if (!rows?.length) continue
    const open = itemStructure(item)
      .filter((f) => f.kind === kind && !factStanding(rows, f, opts).confirmed)
      .map((f) => f.target)
    if (open.length) out.set(item.id, open)
  }
  return out
}

/** Per item: the list ids that are machine-made and unconfirmed. Items with none are left out. */
export function unconfirmedListIds(
  items: readonly Pick<Task, "id" | "lists" | "links" | "type">[],
  all: Record<string, readonly ItemActivityEntry[]>,
  opts: ProbationOptions,
): Map<string, string[]> {
  return unconfirmedTargets(items, all, opts, "list")
}

/** Per item: link targets a machine placed and the person has not confirmed. */
export function unconfirmedLinkIds(
  items: readonly Pick<Task, "id" | "lists" | "links" | "type">[],
  all: Record<string, readonly ItemActivityEntry[]>,
  opts: ProbationOptions,
): Map<string, string[]> {
  return unconfirmedTargets(items, all, opts, "link")
}

/** Per item: the type id, when a machine set it and the person has not confirmed it. */
export function unconfirmedTypes(
  items: readonly Pick<Task, "id" | "lists" | "links" | "type">[],
  all: Record<string, readonly ItemActivityEntry[]>,
  opts: ProbationOptions,
): Map<string, string[]> {
  return unconfirmedTargets(items, all, opts, "type")
}
