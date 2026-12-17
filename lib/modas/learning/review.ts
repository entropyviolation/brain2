/**
 * lib/modas/learning/review.ts — Promote and retire, as calls a person answers (M6, pure)
 *
 * Steps 3 and 4 of sleep's Replay stage (`docs/MODELS_AND_SENSORS_PLAN.md` "Learning (M6)"):
 * - **Promote.** A proposed sensor whose backtest has at least `minTrials` judged rows and precision at or above
 *   `promoteBar` (0.8) is put to the person. Accept makes it `live` and clears `machine`.
 * - **Retire.** A live sensor that has not fired in `idleDays` (90) and is older than that, or whose every target has
 *   enough trials and a counted weight under `retireBar` (0.3), is put to the person. Accept switches it off. Counts
 *   are kept. A target a person set by hand is never called weak.
 * The plan had Retire write `retired` by itself. It is a call here instead: nothing big is written without a card,
 * and a seed sensor going quiet may only mean a quiet month. Each call has a stable id keyed by version, so a No
 * sticks until the sensor changes. A sensor that fails a Told golden turn is not promoted. Auto-apply per job
 * stays off: nothing here writes by itself.
 */
import { counterKey, EMPTY_COUNTS, targetMath, MIN_TRIALS, type SensorCounts } from "@/lib/modas/sensors/counters"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import type { Backtest } from "./backtest"

export const REVIEW_DEFAULTS = { minTrials: MIN_TRIALS, promoteBar: 0.8, retireBar: 0.3, idleDays: 90 }

export interface SensorCall {
  /** `promote:<id>:v<version>` or `retire-idle:` / `retire-weak:`. Stable across nights. */
  id: string
  action: "promote" | "retire"
  sensorId: string
  version: number
  title: string
  /** What changes, one plain line. */
  line: string
  /** Why code thinks so, with the numbers. Never empty. */
  reason: string
}

export interface ReviewInput {
  sensors: readonly Sensor[]
  counts: Readonly<Record<string, SensorCounts>>
  pinned: Readonly<Record<string, true>>
  /** Tonight's backtests, by sensor id. A proposed sensor without one is not called. */
  backtests: ReadonlyMap<string, Backtest>
  dismissed: ReadonlySet<string>
  now: Date
  opts?: Partial<typeof REVIEW_DEFAULTS>
}

const DAY_MS = 86_400_000

/** The last time any version of the sensor fired, or "". */
export function lastFired(sensorId: string, counts: Readonly<Record<string, SensorCounts>>): string {
  let last = ""
  for (const [k, c] of Object.entries(counts)) if (k.startsWith(`${sensorId}|`) && c.firedLast > last) last = c.firedLast
  return last
}

export function reviewSensors(input: ReviewInput): SensorCall[] {
  const o = { ...REVIEW_DEFAULTS, ...input.opts }
  const now = input.now.getTime()
  const out: SensorCall[] = []
  const push = (c: SensorCall) => {
    if (!input.dismissed.has(c.id)) out.push(c)
  }

  for (const s of input.sensors) {
    if (s.status === "proposed") {
      const bt = input.backtests.get(s.id)
      if (!bt || bt.version !== s.version || bt.precision === null || bt.golden.length) continue
      if (bt.trials < o.minTrials || bt.precision < o.promoteBar) continue
      push({
        id: `promote:${s.id}:v${s.version}`,
        action: "promote",
        sensorId: s.id,
        version: s.version,
        title: s.title,
        line: `Switch on the sensor ${s.title}`,
        reason: `Backtest: ${bt.line}. The bar is ${Math.round(o.promoteBar * 100)}% over at least ${o.minTrials} judged rows.`,
      })
      continue
    }
    if (s.status !== "live") continue

    const created = Date.parse(s.createdOn)
    const fired = lastFired(s.id, input.counts)
    const firedAt = fired ? Date.parse(fired) : NaN
    const oldEnough = Number.isFinite(created) && now - created >= o.idleDays * DAY_MS
    if (oldEnough && (!Number.isFinite(firedAt) || now - firedAt >= o.idleDays * DAY_MS)) {
      push({
        id: `retire-idle:${s.id}:v${s.version}`,
        action: "retire",
        sensorId: s.id,
        version: s.version,
        title: s.title,
        line: `Switch off the sensor ${s.title}`,
        reason: fired
          ? `It has not fired in ${Math.floor((now - firedAt) / DAY_MS)} days (last ${fired.slice(0, 10)}). The bar is ${o.idleDays}.`
          : `It has never fired since it was made on ${s.createdOn.slice(0, 10)}. The bar is ${o.idleDays} days.`,
      })
      continue
    }

    const free = s.targets.filter((t) => !input.pinned[`${s.id}|${t.modaId}`])
    if (!free.length || free.length !== s.targets.length) continue
    const maths = free.map((t) => ({ t, m: targetMath(t, input.counts[counterKey(s.id, t.modaId, s.version)] ?? EMPTY_COUNTS, o.minTrials) }))
    if (!maths.every(({ m }) => m.enough && m.counted < o.retireBar)) continue
    push({
      id: `retire-weak:${s.id}:v${s.version}`,
      action: "retire",
      sensorId: s.id,
      version: s.version,
      title: s.title,
      line: `Switch off the sensor ${s.title}`,
      reason: `Its counted weight is under ${o.retireBar} for every subject it votes for: ${maths.map(({ t, m }) => `${t.modaId} ${m.line}`).join("; ")}.`,
    })
  }
  return out
}

/** "2 to switch on, 1 to switch off", or "". */
export function reviewHeadline(calls: readonly SensorCall[]): string {
  const on = calls.filter((c) => c.action === "promote").length
  const off = calls.length - on
  return [on ? `${on} to switch on` : "", off ? `${off} to switch off` : ""].filter(Boolean).join(", ")
}
