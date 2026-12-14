/**
 * lib/selves/store.ts — Kept snapshots and the Mirror's switches
 *
 * Snapshots are kept per month (`brain2-selves`). A past month, once kept, is never rewritten; the month in
 * progress is retaken on each pass. The Mirror is off by default (law 10, §17), and its weekly option is kept only
 * while it is on. Not now puts a line off for `SNOOZE_DAYS`.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { dayOf, type ClaimItemLike } from "@/lib/self-image/claim"
import { backfillSnapshots, monthOf, snapshotOf, type SelfSnapshot } from "./snapshot"

export const SNOOZE_DAYS = 30

interface SelvesState {
  snapshots: Record<string, SelfSnapshot>
  mirror: boolean
  weekly: boolean
  lastShown?: string
  snoozed: Record<string, string>
  setMirror: (on: boolean) => void
  setWeekly: (on: boolean) => void
  markShown: (day: string) => void
  snooze: (lineId: string, untilDay: string) => void
  putSnapshots: (list: readonly SelfSnapshot[]) => void
}

export const useSelvesStore = create<SelvesState>()(
  persist(
    (set) => ({
      snapshots: {},
      mirror: false,
      weekly: false,
      snoozed: {},
      // Off turns weekly off too, so the Mirror never comes back by itself.
      setMirror: (on) => set(on ? { mirror: true } : { mirror: false, weekly: false }),
      setWeekly: (on) => set((s) => ({ weekly: s.mirror && on })),
      markShown: (day) => set({ lastShown: day }),
      snooze: (lineId, untilDay) => set((s) => ({ snoozed: { ...s.snoozed, [lineId]: untilDay } })),
      putSnapshots: (list) => set((s) => ({ snapshots: { ...s.snapshots, ...Object.fromEntries(list.map((x) => [x.month, x])) } })),
    }),
    { name: persistKey("selves"), storage: createCogsJSONStorage(), version: 1 },
  ),
)

/**
 * Keep this month's snapshot, and backfill any month before it that has none. Returns every kept snapshot by
 * month. Safe to call on every read.
 */
export function keepSnapshots(items: readonly ClaimItemLike[], now = new Date()): Record<string, SelfSnapshot> {
  const today = dayOf(now)
  const s = useSelvesStore.getState()
  const have = new Set(Object.keys(s.snapshots))
  const month = monthOf(today)
  // A month kept while it was in progress is closed out once, on its last day's terms.
  const stale = [...have].filter((m) => m < month && s.snapshots[m]!.at < `${m}-28` && s.snapshots[m]!.how === "kept")
  for (const m of stale) have.delete(m)
  const filled = backfillSnapshots(items, today, have).map((x) => (stale.includes(x.month) ? { ...x, how: "kept" as const } : x))
  const current = { ...snapshotOf(items, month, today), how: "kept" as const }
  s.putSnapshots([...filled, current])
  return useSelvesStore.getState().snapshots
}
