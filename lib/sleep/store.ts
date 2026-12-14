/**
 * lib/sleep/store.ts — The sleep switch, the per-stage switches, and the last nights slept
 *
 * Off by default (each slice ships behind a setting). While off, the night jobs run from their own hooks as before.
 * While on, sleep owns the night: those hooks stand down (`sleepOwnsTheNight`) and `useSleepNight` runs them as
 * stages. This file imports no job, so a job's module can ask `sleepOwnsTheNight()` without an import cycle.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { SLEEP_STAGES, type SleepRun, type SleepStage } from "./types"

/** Nights of `SleepRun` kept on this device. */
export const SLEEP_RUNS_KEPT = 30

interface SleepState {
  enabled: boolean
  /** A stage switched off is recorded as skipped, "Switched off". */
  stages: Record<SleepStage, boolean>
  /** Cost of one model call, for the estimate. 0 while models run locally; set it when sleep uses a rented GPU. */
  costPerModelCall: number
  /** Newest last. */
  runs: SleepRun[]
  setEnabled: (on: boolean) => void
  setStage: (stage: SleepStage, on: boolean) => void
  setCostPerModelCall: (cost: number) => void
  addRun: (run: SleepRun) => void
}

const allOn = () => Object.fromEntries(SLEEP_STAGES.map((s) => [s, true])) as Record<SleepStage, boolean>

export const useSleepStore = create<SleepState>()(
  persist(
    (set) => ({
      enabled: false,
      stages: allOn(),
      costPerModelCall: 0,
      runs: [],
      setEnabled: (on) => set({ enabled: on }),
      setStage: (stage, on) => set((s) => ({ stages: { ...s.stages, [stage]: on } })),
      setCostPerModelCall: (cost) => set({ costPerModelCall: Number.isFinite(cost) && cost > 0 ? cost : 0 }),
      addRun: (run) => set((s) => ({ runs: [...s.runs.filter((r) => !(r.night === run.night && r.by === run.by)), run].slice(-SLEEP_RUNS_KEPT) })),
    }),
    {
      name: persistKey("sleep"),
      storage: createCogsJSONStorage(),
      version: 1,
      migrate: keepPersisted<SleepState>,
      // A stage added later starts on.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SleepState>
        return { ...current, ...p, stages: { ...allOn(), ...(p.stages ?? {}) } }
      },
    },
  ),
)

/** True while sleep runs the night jobs; their own hooks stand down. */
export function sleepOwnsTheNight(): boolean {
  return useSleepStore.getState().enabled
}

/** The newest night slept (not counting Run now), or null. */
export function lastNightSlept(runs: readonly SleepRun[] = useSleepStore.getState().runs): SleepRun | null {
  for (let i = runs.length - 1; i >= 0; i -= 1) if (runs[i]!.by !== "run-now") return runs[i]!
  return null
}
