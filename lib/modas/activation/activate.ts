/**
 * lib/modas/activation/activate.ts — `activate(row, ctx)`: which modas this row wakes, and why (pure)
 *
 * M5. Runs every live sensor whose scope matches the row's source, combines the votes per moda (`combine.ts`), and
 * ranks the modas past `notice`: the top `k` are woken, the rest are recorded as outranked. Nothing is written here.
 * A target naming `self` means the person's `self` moda. An archived moda is never woken.
 */
import { selfModa, SELF, type Moda } from "@/lib/modas/moda-type"
import { sensorReads, type Sensor } from "@/lib/modas/sensors/sensor-type"
import { combine, termsOf, type VoteInput } from "./combine"
import { fireSensor } from "./fire"
import { thresholdsOf } from "./settings"
import type { ActivationResult, ActivationRow, ActivationSettings, ModaActivation, ReaderContext } from "./types"

export interface ActivateContext extends ReaderContext {
  sensors: readonly Sensor[]
  modas: readonly Moda[]
  settings: ActivationSettings
  /** Sensor id to its fired rate over the last 30 days (`trace.ts` `baseRates`). Missing reads 0. */
  rates?: ReadonlyMap<string, number>
  /** Re-entry depth of this row. 0 for a Stream row. */
  depth?: number
}

/** Every live sensor that reads this row's source, and what it returned. */
export function fireAll(row: ActivationRow, ctx: Pick<ActivateContext, "sensors" | "names">): {
  fired: Map<string, number>
  notRun: { sensorId: string; why: string }[]
} {
  const live = ctx.sensors.filter((s) => s.status === "live" && sensorReads(s, row.source))
  const fired = new Map<string, number>()
  const notRun: { sensorId: string; why: string }[] = []
  const note = (s: Sensor, r: ReturnType<typeof fireSensor>) => {
    if (!r) return
    if ("notRun" in r) notRun.push({ sensorId: s.id, why: r.notRun })
    else if (r.strength > 0) fired.set(s.id, Math.min(1, r.strength))
  }
  for (const s of live) if (s.kind !== "composite") note(s, fireSensor(s, row, ctx))
  // Composites of composites: a few passes settle any chain without a cycle.
  const composites = live.filter((s) => s.kind === "composite")
  for (let pass = 0; pass < 3 && composites.length; pass++) {
    for (const s of composites) {
      if (fired.has(s.id)) continue
      const r = fireSensor(s, row, ctx, fired)
      if (r && "strength" in r && r.strength > 0) fired.set(s.id, r.strength)
      else if (r && "notRun" in r && pass === 0) notRun.push({ sensorId: s.id, why: r.notRun })
    }
  }
  return { fired, notRun }
}

export function activate(row: ActivationRow, ctx: ActivateContext): ActivationResult {
  const { settings } = ctx
  const { fired, notRun } = fireAll(row, ctx)
  const me = selfModa(ctx.modas)
  const modaById = new Map(ctx.modas.map((m) => [m.id, m]))
  const resolve = (id: string): Moda | null => (id === SELF ? me : (modaById.get(id) ?? null))

  const votes = new Map<string, VoteInput[]>()
  for (const s of ctx.sensors) {
    const strength = fired.get(s.id)
    if (strength === undefined) continue
    for (const t of s.targets) {
      const moda = resolve(t.modaId)
      if (!moda || moda.status === "archived" || t.weight <= 0) continue
      const list = votes.get(moda.id) ?? []
      list.push({
        sensorId: s.id,
        version: s.version,
        title: s.title,
        family: s.family,
        polarity: s.polarity,
        strength,
        weight: t.weight,
        firedRate: ctx.rates?.get(s.id) ?? 0,
      })
      votes.set(moda.id, list)
    }
  }

  const scored: ModaActivation[] = [...votes.entries()]
    .map(([modaId, v]) => {
      const c = combine(modaId, termsOf(v, settings.baseRateCap))
      const th = thresholdsOf(settings, modaId)
      return { ...c, ...th, fate: "below" as const, escalated: false }
    })
    .sort((a, b) => b.score - a.score || a.modaId.localeCompare(b.modaId))

  const woken: string[] = []
  const outranked: string[] = []
  const k = Math.max(0, Math.floor(settings.topK))
  const modas = scored.map((m): ModaActivation => {
    if (m.score < m.notice || m.score <= 0) return m
    if (woken.length < k) {
      woken.push(m.modaId)
      return { ...m, fate: "woken", escalated: m.score >= m.escalate }
    }
    outranked.push(m.modaId)
    return { ...m, fate: "outranked" }
  })

  return {
    address: row.address,
    source: row.source,
    depth: ctx.depth ?? 0,
    modas,
    woken,
    outranked,
    fired: ctx.sensors.filter((s) => fired.has(s.id)).map((s) => ({ sensorId: s.id, version: s.version, strength: fired.get(s.id)! })),
    notRun,
  }
}
