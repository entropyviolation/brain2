/**
 * lib/graph-integrity/tripwire.ts — Run the G5 tripwire over this device's ledger cache
 *
 * `track-record.ts` is the pure part. This reads the item history, the G4 reversals and the Gardener's verdicts,
 * asks which writers apply by themselves now (`settings.ts`), and puts any writer that trips on hold.
 * The Gardener calls it right before it applies anything by itself, with the writes it is about to make as `pending`,
 * so a night that would pass the cap trips before it writes.
 */
"use client"

import { loadGardenerVerdicts } from "@/lib/bim-scorecard/gardener"
import { loadReversals } from "@/lib/bim-scorecard/reversals"
import { allItemActivity } from "@/lib/item-activity"
import { machineWrites } from "./reversal"
import { autoWriters, useGraphIntegrityStore } from "./settings"
import { trackRecord, tripwires, type Trip, type WriterWeek } from "./track-record"

const NIGHT_MS = 24 * 3_600_000

/** The weekly table now, from the cache. */
export function trackRecordNow(): WriterWeek[] {
  return trackRecord(allItemActivity(), loadReversals(), loadGardenerVerdicts())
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
