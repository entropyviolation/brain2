/**
 * lib/modas/learning/nightly.ts — The nightly weight step, inside sleep's Replay stage (M6)
 *
 * `planWeightSteps` is pure: for each live sensor and target it runs `nextWeight` over the counts at the sensor's
 * current version. A moved target is written back with its counts folded into the prior (`a += hits`,
 * `b += misses`) and `version` bumped, so the rule keeps giving the same posterior and the next step needs
 * `minTrials` fresh trials. The old version keeps its counts for the trace and the backtest. A proposed (machine)
 * sensor, a retired one, and a pinned target are left alone. `runWeightStep` writes through the sensor door, one
 * undo step per sensor. No model call.
 */
"use client"

import { countsOf, useSensorCountsStore, type SensorCounts } from "@/lib/modas/sensors/counters"
import { applyLearnedTargets, currentSensors } from "@/lib/modas/sensors/sensor-run"
import type { Sensor, SensorTarget } from "@/lib/modas/sensors/sensor-type"
import { nextWeight } from "./weights"

export interface WeightPlan {
  sensorId: string
  targets: SensorTarget[]
  /** One line per moved target, with its numbers. */
  lines: string[]
}

export interface WeightPlanResult {
  plans: WeightPlan[]
  /** Targets looked at / held for too few trials / held as pinned. */
  looked: number
  fewTrials: number
  pinned: number
}

export function planWeightSteps(
  sensors: readonly Sensor[],
  counts: Readonly<Record<string, SensorCounts>>,
  pinned: Readonly<Record<string, true>>,
  opts: { minTrials?: number; maxStep?: number } = {},
): WeightPlanResult {
  const out: WeightPlanResult = { plans: [], looked: 0, fewTrials: 0, pinned: 0 }
  for (const s of sensors) {
    if (s.status !== "live" || s.machine) continue
    const lines: string[] = []
    const targets = s.targets.map((t) => {
      out.looked++
      const c = countsOf(counts, s, t.modaId)
      const step = nextWeight(t, c, { ...opts, pinned: !!pinned[`${s.id}|${t.modaId}`] })
      if (step.held === "pinned") out.pinned++
      if (step.held === "few-trials") out.fewTrials++
      if (!step.moved) return t
      lines.push(`${s.title} → ${t.modaId}: ${t.weight} → ${step.weight} (${step.line})`)
      return { ...t, weight: step.weight, a: t.a + c.hits, b: t.b + c.misses }
    })
    if (lines.length) out.plans.push({ sensorId: s.id, targets, lines })
  }
  return out
}

/** Apply tonight's step. Returns what moved, for the SleepRun. Never throws into sleep's other stages. */
export function runWeightStep(): { sensorsMoved: number; targetsMoved: number; looked: number; fewTrials: number; pinned: number } {
  const { counts, pinned } = useSensorCountsStore.getState()
  const r = planWeightSteps(currentSensors(), counts, pinned)
  let sensorsMoved = 0
  let targetsMoved = 0
  for (const p of r.plans) {
    if (applyLearnedTargets(p.sensorId, p.targets)) {
      sensorsMoved++
      targetsMoved += p.lines.length
    }
  }
  return { sensorsMoved, targetsMoved, looked: r.looked, fewTrials: r.fewTrials, pinned: r.pinned }
}
