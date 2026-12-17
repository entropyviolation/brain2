/**
 * lib/modas/learning/outcome-map.ts — What each decision counts on a sensor (M6, pure)
 *
 * Setting-free, shown on the math sheet: right = accepted + hit; keep, done, accepted = accepted; wrong, not-a-loop =
 * rejected + miss; rejected = rejected. `recordOutcome` (`outcome.ts`) counts with it; the backtest reads the same
 * mapping back from the `seen` ledger.
 */
import type { SensorOutcome } from "@/lib/modas/sensors/counters"

export type Decision = "right" | "wrong" | "keep" | "done" | "not-a-loop" | "accepted" | "rejected"

export const OUTCOMES_OF: Record<Decision, readonly SensorOutcome[]> = {
  right: ["accepted", "hit"],
  keep: ["accepted"],
  done: ["accepted"],
  accepted: ["accepted"],
  wrong: ["rejected", "miss"],
  "not-a-loop": ["rejected", "miss"],
  rejected: ["rejected"],
}
