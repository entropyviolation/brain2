/**
 * lib/graph-integrity/settings.ts — The person's graph integrity settings and the writers on hold
 *
 * Per person, never code numbers (G3b, G5): how many live days put a machine-made fact past probation, and the
 * tripwire's floor, spike and night caps. `paused` holds the writers whose auto-apply the tripwire turned off, each
 * with its line for the morning card, until the person turns it back on.
 *
 * A writer that applies by itself asks `autoApplyAllowed(name)` first. The Gardener does today
 * (`lib/gardener/store.ts`); a BIMBY that starts applying alone joins with `registerAutoApplier`.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { DEFAULT_HUNCH_OPTIONS, type HunchOptions } from "@/lib/hunches/find"
import { DEFAULT_PROBATION_LIVE_DAYS } from "./probation"
import type { Trip, TripwireSettings } from "./track-record"

export const DEFAULT_TRIPWIRE: TripwireSettings = {
  floor: 0.6,
  floorWeeks: 4,
  minWritten: 10,
  spikeMin: 4,
  spikeFactor: 3,
  nightCap: 40,
}

interface GraphIntegrityState {
  probationDays: number
  tripwire: TripwireSettings
  /** G9: how many sightings keep a hunch, offer it, and retire it. Missing on an older save: the defaults. */
  hunches?: HunchOptions
  /** Writer name → the trip that turned its auto-apply off. */
  paused: Record<string, Trip>
  setProbationDays: (n: number) => void
  setTripwire: (patch: Partial<TripwireSettings>) => void
  setHunches: (patch: Partial<HunchOptions>) => void
  pause: (trips: readonly Trip[]) => void
  resume: (writer: string) => void
}

function clampHunches(h: HunchOptions): HunchOptions {
  const minCount = Math.max(1, Math.round(h.minCount) || DEFAULT_HUNCH_OPTIONS.minCount)
  return {
    lookbackDays: Math.max(1, Math.round(h.lookbackDays) || DEFAULT_HUNCH_OPTIONS.lookbackDays),
    minCount,
    promoteAt: Math.max(minCount, Math.round(h.promoteAt) || DEFAULT_HUNCH_OPTIONS.promoteAt),
    retireDays: Math.max(1, Math.round(h.retireDays) || DEFAULT_HUNCH_OPTIONS.retireDays),
  }
}

export const useGraphIntegrityStore = create<GraphIntegrityState>()(
  persist(
    (set) => ({
      probationDays: DEFAULT_PROBATION_LIVE_DAYS,
      tripwire: DEFAULT_TRIPWIRE,
      hunches: DEFAULT_HUNCH_OPTIONS,
      paused: {},
      setProbationDays: (n) => set({ probationDays: Math.max(1, Math.round(n) || DEFAULT_PROBATION_LIVE_DAYS) }),
      setTripwire: (patch) => set((s) => ({ tripwire: { ...s.tripwire, ...patch } })),
      setHunches: (patch) => set((s) => ({ hunches: clampHunches({ ...DEFAULT_HUNCH_OPTIONS, ...s.hunches, ...patch }) })),
      pause: (trips) =>
        set((s) => {
          if (!trips.length) return s
          const paused = { ...s.paused }
          for (const t of trips) if (!paused[t.writer]) paused[t.writer] = t
          return { paused }
        }),
      resume: (writer) =>
        set((s) => {
          const { [writer]: _gone, ...paused } = s.paused
          return { paused }
        }),
    }),
    { name: persistKey("graph-integrity"), storage: createCogsJSONStorage(), version: 1 },
  ),
)

/** Writers that apply by themselves, and whether they are applying now. */
const appliers = new Map<string, () => boolean>()

export function registerAutoApplier(writer: string, isOn: () => boolean): void {
  appliers.set(writer, isOn)
}

/** The writers applying by themselves right now. */
export function autoWriters(): Set<string> {
  const out = new Set<string>()
  for (const [writer, isOn] of appliers) {
    try {
      if (isOn()) out.add(writer)
    } catch {}
  }
  return out
}

/** The person's hunch thresholds (G9), else the defaults. */
export function hunchOptionsNow(): HunchOptions {
  try {
    return clampHunches({ ...DEFAULT_HUNCH_OPTIONS, ...useGraphIntegrityStore.getState().hunches })
  } catch {
    return { ...DEFAULT_HUNCH_OPTIONS }
  }
}

/** False while the tripwire holds this writer. */
export function autoApplyAllowed(writer: string): boolean {
  return !useGraphIntegrityStore.getState().paused[writer]
}

/** The morning lines: one per writer on hold. */
export function pausedLines(): { writer: string; line: string }[] {
  return Object.values(useGraphIntegrityStore.getState().paused).map((t) => ({ writer: t.writer, line: `Auto-apply is off for ${t.writer}. ${t.line}` }))
}
