/**
 * lib/modas/sensors/counters.ts — Sensor counts in their own store, keyed by sensor, target and version
 *
 * M4 of `docs/MODELS_AND_SENSORS_PLAN.md`. Firing would otherwise rewrite a versioned, synced Item on every row, so
 * counts live here, under `brain2-sensor-counts` (scoped to the signed-in vault by `persistKey`). Sleep's Prune stage
 * will fold them into a summary on the Item once a night (**Planned**, M6). A count never changes a weight here:
 * `targetMath` shows what the update rule would give, beside the weight a person set.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import type { Sensor, SensorTarget } from "./sensor-type"

export interface SensorCounts {
  hits: number
  misses: number
  accepted: number
  rejected: number
  /** Rows it fired on, whatever came of them. */
  fired: number
  /** ISO time it last fired, or "". */
  firedLast: string
}

export type SensorOutcome = "hit" | "miss" | "accepted" | "rejected"

export const EMPTY_COUNTS: SensorCounts = { hits: 0, misses: 0, accepted: 0, rejected: 0, fired: 0, firedLast: "" }

/** A sensor with fewer trials than this keeps its prior and cannot be promoted (M6). */
export const MIN_TRIALS = 5

export function counterKey(sensorId: string, modaId: string, version: number): string {
  return `${sensorId}|${modaId}|v${version}`
}

interface SensorCountsState {
  counts: Record<string, SensorCounts>
  /** One row fired the sensor: `fired` and `firedLast` on each target at this version. */
  countFired: (sensor: Pick<Sensor, "id" | "version" | "targets">, at: string) => void
  /** An outcome on one (sensor, target) pair. `amount` may be fractional (shared blame, M6). */
  countOutcome: (sensorId: string, modaId: string, version: number, outcome: SensorOutcome, amount?: number) => void
  clearSensor: (sensorId: string) => void
  /** Outcomes already counted, by `<address>|<modaId>|<outcome>`, so one decision is never counted twice (M6). */
  seen: Record<string, true>
  /** True the first time a key is marked, false after. */
  markSeen: (key: string) => boolean
  /** Targets whose weight a person set by hand, `<sensorId>|<modaId>`. The nightly step leaves them alone (M6). */
  pinned: Record<string, true>
  pin: (sensorId: string, modaId: string) => void
  unpin: (sensorId: string, modaId: string) => void
}

const OUTCOME_FIELD: Record<SensorOutcome, keyof Omit<SensorCounts, "firedLast" | "fired">> = {
  hit: "hits",
  miss: "misses",
  accepted: "accepted",
  rejected: "rejected",
}

export const useSensorCountsStore = create<SensorCountsState>()(
  persist(
    (set) => ({
      counts: {},
      seen: {},
      pinned: {},
      pin: (sensorId, modaId) => set((s) => ({ pinned: { ...s.pinned, [`${sensorId}|${modaId}`]: true } })),
      unpin: (sensorId, modaId) =>
        set((s) => {
          const { [`${sensorId}|${modaId}`]: _gone, ...rest } = s.pinned
          return { pinned: rest }
        }),
      markSeen: (key) => {
        if (useSensorCountsStore.getState().seen[key]) return false
        set((s) => ({ seen: { ...s.seen, [key]: true } }))
        return true
      },
      countFired: (sensor, at) =>
        set((s) => {
          const next = { ...s.counts }
          for (const t of sensor.targets) {
            const key = counterKey(sensor.id, t.modaId, sensor.version)
            const was = next[key] ?? EMPTY_COUNTS
            next[key] = { ...was, fired: was.fired + 1, firedLast: at > was.firedLast ? at : was.firedLast }
          }
          return { counts: next }
        }),
      countOutcome: (sensorId, modaId, version, outcome, amount = 1) =>
        set((s) => {
          if (!Number.isFinite(amount) || amount <= 0) return s
          const key = counterKey(sensorId, modaId, version)
          const was = s.counts[key] ?? EMPTY_COUNTS
          const field = OUTCOME_FIELD[outcome]
          return { counts: { ...s.counts, [key]: { ...was, [field]: was[field] + amount } } }
        }),
      clearSensor: (sensorId) =>
        set((s) => ({ counts: Object.fromEntries(Object.entries(s.counts).filter(([k]) => !k.startsWith(`${sensorId}|`))) })),
    }),
    { name: persistKey("sensor-counts"), storage: createCogsJSONStorage(), version: 1, migrate: keepPersisted<SensorCountsState> },
  ),
)

/** The counts for one target at the sensor's current version. */
export function countsOf(counts: Readonly<Record<string, SensorCounts>>, sensor: Pick<Sensor, "id" | "version">, modaId: string): SensorCounts {
  return counts[counterKey(sensor.id, modaId, sensor.version)] ?? EMPTY_COUNTS
}

export interface TargetMath {
  /** `a / (a + b)`. */
  prior: number
  trials: number
  /** `(hits + a) / (hits + misses + a + b)`. */
  counted: number
  /** True when `trials >= MIN_TRIALS`, so the counted weight could replace the prior. */
  enough: boolean
  /** The rule with this target's numbers in it. */
  line: string
}

const r3 = (n: number): string => (Math.round(n * 1000) / 1000).toString()

/** The update rule (M6), shown with this target's numbers. Pure; changes nothing. */
export function targetMath(target: Pick<SensorTarget, "a" | "b">, c: SensorCounts, minTrials = MIN_TRIALS): TargetMath {
  const { a, b } = target
  const trials = c.hits + c.misses
  const prior = a / (a + b)
  const counted = (c.hits + a) / (trials + a + b)
  const enough = trials >= minTrials
  const line = `(${r3(c.hits)} + ${r3(a)}) / (${r3(c.hits)} + ${r3(c.misses)} + ${r3(a)} + ${r3(b)}) = ${r3(counted)}`
  return { prior, trials, counted, enough, line }
}
