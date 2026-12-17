/**
 * lib/graph-integrity/tripwire.ts — Run the G5 tripwire, and read the weekly table
 *
 * `track-record.ts` is the pure part. The tripwire reads this device's ledger cache: it decides before a write,
 * and the weeks it judges are the ones this device just made. The weekly table joins that cache with the vault
 * (`trackRecordJoined`), the same way History and the Gardener's rates do, so a row the cache dropped still counts.
 * With the hub down the vault side is empty and the table is the cache alone.
 */
"use client"

import { gardenerVerdictLedgerRow, loadGardenerVerdicts, type GardenerVerdictRow } from "@/lib/bim-scorecard/gardener"
import { loadReversals } from "@/lib/bim-scorecard/reversals"
import { allItemActivity, type ItemActivityEntry } from "@/lib/item-activity"
import { mergeLedgerRows } from "@/lib/ledger-sync"
import { machineWrites, type ReversalRow } from "./reversal"
import { autoWriters, useGraphIntegrityStore } from "./settings"
import { trackRecord, tripwires, type Trip, type WriterWeek } from "./track-record"

const NIGHT_MS = 24 * 3_600_000

export interface TrackVault {
  activity?: readonly ItemActivityEntry[]
  reversals?: readonly ReversalRow[]
  verdicts?: readonly (GardenerVerdictRow & { id: string })[]
}

function byItem(rows: readonly ItemActivityEntry[]): Record<string, ItemActivityEntry[]> {
  const out: Record<string, ItemActivityEntry[]> = {}
  for (const r of rows) {
    if (!r?.itemId) continue
    ;(out[r.itemId] ??= []).push(r)
  }
  return out
}

/** The weekly table from the cache alone. The tripwire uses this; it does not wait on the hub. */
export function trackRecordNow(): WriterWeek[] {
  return trackRecord(allItemActivity(), loadReversals(), loadGardenerVerdicts())
}

/**
 * The weekly table with the vault's rows joined in, once each by id. `vault` is what `fetchLedgerRows` returned
 * for item history, writer reversals and Gardener verdicts. Empty arrays leave the cache.
 */
export function trackRecordJoined(vault: TrackVault = {}): WriterWeek[] {
  const activity = mergeLedgerRows(Object.values(allItemActivity()).flat(), vault.activity ?? [])
  const reversals = mergeLedgerRows(loadReversals(), vault.reversals ?? [])
  const verdicts = mergeLedgerRows(loadGardenerVerdicts().map(gardenerVerdictLedgerRow), vault.verdicts ?? [])
  return trackRecord(byItem(activity), reversals, verdicts)
}

/**
 * Check every writer applying by itself; put the ones that trip on hold. Returns the new trips.
 * `pending`: writes a writer is about to make tonight, counted against its cap.
 */
export function checkTripwires(now = new Date(), pending: Record<string, number> = {}): Trip[] {
  const g = useGraphIntegrityStore.getState()
  const auto = autoWriters()
  for (const w of Object.keys(g.paused)) auto.delete(w)
  if (!auto.size) return []
  const all = allItemActivity()
  const night = machineWrites(all, new Date(now.getTime() - NIGHT_MS).toISOString())
  for (const [w, n] of Object.entries(pending)) night.set(w, (night.get(w) ?? 0) + n)
  const trips = tripwires(trackRecord(all, loadReversals(), loadGardenerVerdicts()), night, auto, g.tripwire, now)
  g.pause(trips)
  return trips
}
