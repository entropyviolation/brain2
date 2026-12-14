/**
 * lib/modas/learning/weights.ts — The nightly weight step (pure)
 *
 * M6. `counted = (hits + a) / (hits + misses + a + b)` (the rule `targetMath` shows). A target with fewer than
 * `minTrials` keeps its current weight. A weight moves at most `maxStep` (0.1) a night, so one bad day cannot swing
 * it. Only a weight a person did not set by hand is moved: a pinned target is left alone. Never blocks, only shifts.
 */
import { MIN_TRIALS, targetMath, type SensorCounts } from "@/lib/modas/sensors/counters"
import type { SensorTarget } from "@/lib/modas/sensors/sensor-type"

export const MAX_WEIGHT_STEP = 0.1

export interface WeightStep {
  weight: number
  /** What the rule gives with no step cap, or the current weight when there are too few trials. */
  target: number
  moved: boolean
  /** Why it stayed, or "". */
  held: "" | "few-trials" | "pinned"
  line: string
}

const unit = (n: number): number => Math.max(0, Math.min(1, n))

export function nextWeight(
  target: Pick<SensorTarget, "weight" | "a" | "b">,
  counts: SensorCounts,
  opts: { minTrials?: number; maxStep?: number; pinned?: boolean } = {},
): WeightStep {
  const minTrials = opts.minTrials ?? MIN_TRIALS
  const maxStep = opts.maxStep ?? MAX_WEIGHT_STEP
  const m = targetMath(target, counts, minTrials)
  if (opts.pinned) return { weight: target.weight, target: target.weight, moved: false, held: "pinned", line: m.line }
  if (!m.enough) return { weight: target.weight, target: target.weight, moved: false, held: "few-trials", line: m.line }
  const delta = Math.max(-maxStep, Math.min(maxStep, m.counted - target.weight))
  const weight = unit(Math.round((target.weight + delta) * 1e6) / 1e6)
  return { weight, target: m.counted, moved: weight !== target.weight, held: "", line: `${m.line}; step ${Math.round(delta * 1000) / 1000} (cap ${maxStep})` }
}
