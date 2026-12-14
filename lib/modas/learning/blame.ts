/**
 * lib/modas/learning/blame.ts — Which fired sensors were needed for a proposal (pure, no model)
 *
 * M6 of `docs/MODELS_AND_SENSORS_PLAN.md`. A hit, miss, accept or reject lands only on the sensors that were
 * needed: recompute the moda's score without each fired sensor (leave-one-out, from the votes on the trace). A
 * sensor is needed if the score drops below the bar without it. If none is needed alone (redundant sensors), each
 * excite sensor takes `1 / fired`. Inhibitors are never blamed for a proposal they did not stop. A strong, right
 * sensor is not punished for a weak co-firing one.
 */
import { combine } from "@/lib/modas/activation/combine"
import type { FiredVote } from "@/lib/modas/activation/types"

export interface Blame {
  sensorId: string
  version: number
  /** 1 when needed alone, `1 / fired` when shared, 0 when not needed. */
  share: number
  /** True when the score fell below the bar without it. */
  needed: boolean
  /** The score without this sensor. */
  without: number
}

/**
 * `bar` is `notice`, or `escalate` when the proposal came from the small-model reader.
 * Only excite votes are blamed; an inhibitor that fired and did not stop the proposal gets nothing.
 */
export function blameNeeded(modaId: string, votes: readonly FiredVote[], bar: number): Blame[] {
  const excite = votes.filter((v) => v.polarity !== "inhibit")
  if (!excite.length) return []
  const rows = excite.map((v) => {
    const rest = votes.filter((o) => o !== v)
    const without = combine(modaId, rest).score
    return { v, without, needed: without < bar }
  })
  const needed = rows.filter((r) => r.needed).length
  const shared = needed === 0
  return rows.map(({ v, without, needed: n }) => ({
    sensorId: v.sensorId,
    version: v.version,
    needed: n,
    without,
    share: shared ? 1 / rows.length : n ? 1 : 0,
  }))
}
