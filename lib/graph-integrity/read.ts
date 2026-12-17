/**
 * lib/graph-integrity/read.ts — Probation over a ledger
 *
 * The pure parts live in `probation.ts`. This file hands them the item history and the Gardener's Accepts.
 * On this device that history is the ledger cache (`allItemActivity`). The phone hub's snapshot has no cache
 * of its own: `unconfirmedFromPersist` reads the same ledger out of the persist dump the hub holds.
 * Placement prompts call `unconfirmedStructureNow` when they build their snapshot.
 */
import { loadGardenerVerdicts, type GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import { allItemActivity, type ItemActivityEntry } from "@/lib/item-activity"
import type { Task } from "@/lib/types"
import { useGraphIntegrityStore } from "./settings"
import { DEFAULT_PROBATION_LIVE_DAYS, liveDaysFromLedger, localDay, unconfirmedLinkIds, unconfirmedListIds, unconfirmedTypes, type ProbationOptions } from "./probation"

export interface OpenStructure {
  lists: Map<string, string[]>
  links: Map<string, string[]>
  /** The type id, when it is still unconfirmed. */
  types: Map<string, string[]>
}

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

function openStructure(items: readonly Pick<Task, "id" | "lists" | "links" | "type">[], all: Record<string, readonly ItemActivityEntry[]>, opts: ProbationOptions): OpenStructure {
  return { lists: unconfirmedListIds(items, all, opts), links: unconfirmedLinkIds(items, all, opts), types: unconfirmedTypes(items, all, opts) }
}

/** Per item, list ids, link targets and the type a machine placed and the person has not confirmed. */
export function unconfirmedStructureNow(items: readonly Pick<Task, "id" | "lists" | "links" | "type">[], now = new Date()): OpenStructure {
  try {
    const { all, ...opts } = probationOptionsNow(now)
    return openStructure(items, all, opts)
  } catch {
    return { lists: new Map(), links: new Map(), types: new Map() }
  }
}

/** Per item, the list ids a machine placed and the person has not confirmed. Empty when the cache is empty. */
export function unconfirmedListsNow(items: readonly Pick<Task, "id" | "lists" | "links" | "type">[], now = new Date()): Map<string, string[]> {
  return unconfirmedStructureNow(items, now).lists
}

function dumpJson(dump: Record<string, string>, keys: readonly string[]): unknown {
  for (const key of keys) {
    const raw = dump[key]
    if (!raw) continue
    try {
      return JSON.parse(raw) as unknown
    } catch {
      /* the next alias */
    }
  }
  return null
}

/**
 * The same open structure, read from a persist dump (`snapshotFromPersistItems`). The phone hub has no ledger
 * cache in memory; the dump carries this device's item history, the probation setting and the Gardener's Accepts.
 * A dump with no history leaves everything unlabeled (there is nothing to say about it).
 */
export function unconfirmedFromPersist(dump: Record<string, string>, items: readonly Pick<Task, "id" | "lists" | "links" | "type">[], now = new Date()): OpenStructure {
  const activity = dumpJson(dump, ["brain2-item-activity", "cogs-item-activity"])
  const all = activity && typeof activity === "object" && !Array.isArray(activity) ? (activity as Record<string, ItemActivityEntry[]>) : {}
  const settings = dumpJson(dump, ["brain2-graph-integrity", "cogs-graph-integrity"]) as { state?: { probationDays?: number } } | null
  const verdicts = dumpJson(dump, ["brain2-gardener-verdicts-v1"])
  const rows = Array.isArray(verdicts) ? (verdicts as GardenerVerdictRow[]) : []
  const opts: ProbationOptions = {
    liveDays: liveDaysFromLedger(all),
    today: localDay(now.toISOString()),
    probationDays: settings?.state?.probationDays || DEFAULT_PROBATION_LIVE_DAYS,
    accepted: acceptedFromVerdicts(rows),
  }
  return openStructure(items, all, opts)
}
