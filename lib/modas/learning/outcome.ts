/**
 * lib/modas/learning/outcome.ts — Turn one decision into counts on the sensors it needed (M6)
 *
 * `blameShares` is pure: it reads the votes the trace kept for the rows a claim stands on, runs leave-one-out
 * (`blame.ts`), and returns each sensor's share. One claim counts once in total, however many rows it cites.
 * `recordOutcome` is the store side: it finds the trace, the self moda and the sensors, and calls `countOutcome`
 * once per (address, moda, decision). Never throws into a caller. A claim with no trace line (made before shadow, or
 * with the switch off) counts nothing.
 *
 * Mapping (setting-free, shown on the math sheet): right = accepted + hit; keep, done, accepted = accepted;
 * wrong, not-a-loop = rejected + miss; rejected = rejected. `changed` and `scoped` corrections count nothing: the
 * sensor was right, the world moved.
 */
"use client"

import { currentModas } from "@/lib/modas/moda-run"
import { selfModa, SELF } from "@/lib/modas/moda-type"
import { currentActivationSettings, thresholdsOf } from "@/lib/modas/activation/settings"
import { useActivationTraceStore, type TraceEntry } from "@/lib/modas/activation/trace"
import { useSensorCountsStore, type SensorOutcome } from "@/lib/modas/sensors/counters"
import { currentSensors } from "@/lib/modas/sensors/sensor-run"
import { blameNeeded } from "./blame"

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

export interface BlameShare {
  sensorId: string
  version: number
  /** 0 to 1 over the whole claim. */
  share: number
}

/** Each excite sensor's share of one claim, from the trace lines at the rows it stands on. */
export function blameShares(entries: readonly TraceEntry[], addresses: readonly string[], modaId: string, bar: number): BlameShare[] {
  const want = new Set(addresses)
  const lines = entries.filter((e) => want.has(e.address) && e.full?.votes?.some((v) => v.modaId === modaId))
  if (!lines.length) return []
  const sum = new Map<string, BlameShare>()
  for (const e of lines) {
    const votes = e.full!.votes!.find((v) => v.modaId === modaId)!.votes
    for (const b of blameNeeded(modaId, votes, bar)) {
      if (b.share <= 0) continue
      const key = `${b.sensorId}|${b.version}`
      const was = sum.get(key) ?? { sensorId: b.sensorId, version: b.version, share: 0 }
      sum.set(key, { ...was, share: was.share + b.share / lines.length })
    }
  }
  return [...sum.values()]
}

/** Count a decision on the sensors it needed. Returns how many (sensor, outcome) counts were written. */
export function recordOutcome(input: { addresses: readonly string[]; decision: Decision; modaId?: string; escalated?: boolean }): number {
  try {
    const addresses = [...new Set(input.addresses.filter(Boolean))]
    if (!addresses.length) return 0
    const modas = currentModas()
    const moda = input.modaId && input.modaId !== SELF ? input.modaId : (selfModa(modas)?.id ?? "")
    if (!moda) return 0
    const key = `${[...addresses].sort().join(",")}|${moda}|${input.decision}`
    const counts = useSensorCountsStore.getState()
    if (counts.seen[key]) return 0
    const settings = currentActivationSettings()
    const th = thresholdsOf(settings, moda)
    const shares = blameShares(useActivationTraceStore.getState().entries, addresses, moda, input.escalated ? th.escalate : th.notice)
    if (!shares.length) return 0
    counts.markSeen(key)
    const sensors = new Map(currentSensors().map((s) => [s.id, s]))
    let n = 0
    for (const sh of shares) {
      const target = sensors.get(sh.sensorId)?.targets.find((t) => t.modaId === moda || (t.modaId === SELF && moda === selfModa(modas)?.id))
      if (!target) continue
      for (const o of OUTCOMES_OF[input.decision]) {
        counts.countOutcome(sh.sensorId, target.modaId, sh.version, o, sh.share)
        n++
      }
    }
    return n
  } catch (e) {
    console.warn("[modas] outcome", e)
    return 0
  }
}
