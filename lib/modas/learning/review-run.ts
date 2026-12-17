/**
 * lib/modas/learning/review-run.ts — Last night's sensor calls: the store, the nightly run, Accept and No (M6)
 *
 * `runSensorReview` runs in sleep's Replay stage after the weight step. It backtests every proposed sensor over the
 * last `BACKTEST_DAYS` of the Stream (`backtest.ts`), then asks `reviewSensors` (`review.ts`) what to put to the
 * person. The calls and tonight's backtests are kept in `brain2-sensor-review` (scoped to the vault by
 * `persistKey`), shown on the Sensors sheet. Accept goes through the sensor door (`setSensorOn`), one undo step.
 * No is kept by id, so it is not asked again until the sensor changes. Accepting or refusing a promotion
 * counts toward the scorecard's accept rate. No model call.
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { keepPersisted } from "@/lib/persist-keep"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { addDays } from "@/lib/episodes/detect"
import { liveStreamRange } from "@/lib/stream/read"
import { useTaskStore } from "@/lib/task-store"
import { currentModas } from "@/lib/modas/moda-run"
import { currentActivationSettings } from "@/lib/modas/activation/settings"
import { namesFor } from "@/lib/modas/activation/live"
import { useSensorCountsStore } from "@/lib/modas/sensors/counters"
import { currentSensors, setSensorOn } from "@/lib/modas/sensors/sensor-run"
import { backtestSensor, labelsFromSeen, type Backtest } from "./backtest"
import { useSensorLearnStore } from "./learn-run"
import { reviewSensors, type SensorCall } from "./review"

/** Days of Stream a backtest replays (the plan's 120). */
export const BACKTEST_DAYS = 120

interface SensorReviewState {
  /** The night the calls were made for, `YYYY-MM-DD`, or "". */
  night: string
  calls: SensorCall[]
  /** Tonight's backtests, by sensor id, for the Sensors sheet. */
  backtests: Record<string, Backtest>
  dismissed: Record<string, true>
  setNight: (night: string, calls: SensorCall[], backtests: Record<string, Backtest>) => void
  drop: (id: string) => void
  dismiss: (id: string) => void
}

export const useSensorReviewStore = create<SensorReviewState>()(
  persist(
    (set) => ({
      night: "",
      calls: [],
      backtests: {},
      dismissed: {},
      setNight: (night, calls, backtests) => set({ night, calls, backtests }),
      drop: (id) => set((s) => ({ calls: s.calls.filter((c) => c.id !== id) })),
      dismiss: (id) => set((s) => ({ calls: s.calls.filter((c) => c.id !== id), dismissed: { ...s.dismissed, [id]: true } })),
    }),
    { name: persistKey("sensor-review"), storage: createCogsJSONStorage(), version: 1, migrate: keepPersisted<SensorReviewState> },
  ),
)

/** Tonight's backtests and calls. Returns counts for the SleepRun. */
export function runSensorReview(night: string, now: Date): { backtested: number; promote: number; retire: number } {
  const sensors = currentSensors()
  const proposed = sensors.filter((s) => s.status === "proposed")
  const backtests = new Map<string, Backtest>()
  if (proposed.length) {
    const rows = [...liveStreamRange(addDays(night, -(BACKTEST_DAYS - 1)), night).values()].flat()
    const modas = currentModas()
    const settings = currentActivationSettings()
    const names = namesFor(useTaskStore.getState().tasks, modas, sensors)
    const labels = labelsFromSeen(useSensorCountsStore.getState().seen)
    for (const candidate of proposed) backtests.set(candidate.id, backtestSensor({ candidate, rows, sensors, modas, settings, names, labels }))
  }
  const { counts, pinned } = useSensorCountsStore.getState()
  const store = useSensorReviewStore.getState()
  const calls = reviewSensors({ sensors, counts, pinned, backtests, dismissed: new Set(Object.keys(store.dismissed)), now })
  store.setNight(night, calls, Object.fromEntries(backtests))
  return {
    backtested: backtests.size,
    promote: calls.filter((c) => c.action === "promote").length,
    retire: calls.filter((c) => c.action === "retire").length,
  }
}

/** Accept one call. False when the sensor changed since the night (the call is dropped, not applied). */
export function acceptSensorCall(id: string): boolean {
  const store = useSensorReviewStore.getState()
  const call = store.calls.find((c) => c.id === id)
  if (!call) return false
  if (call.action === "promote") useSensorLearnStore.getState().notePromote(true)
  store.drop(id)
  const now = currentSensors().find((s) => s.id === call.sensorId)
  if (!now || now.version !== call.version) return false
  return setSensorOn(call.sensorId, call.action === "promote")
}

export function dismissSensorCall(id: string): void {
  const store = useSensorReviewStore.getState()
  const call = store.calls.find((c) => c.id === id)
  if (call?.action === "promote") useSensorLearnStore.getState().notePromote(false)
  store.dismiss(id)
}
