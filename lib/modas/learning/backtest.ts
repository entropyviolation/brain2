/**
 * lib/modas/learning/backtest.ts — Run one sensor over past rows before anyone trusts it (M6, pure)
 *
 * The backtest step of sleep's Replay stage (`docs/MODELS_AND_SENSORS_PLAN.md` "Learning (M6)", step 2). Code only,
 * no model call. The candidate is run as if it were live, over the rows given (sleep passes the last 120 days of the
 * Stream), with the person's other live sensors and the one combiner. It counts:
 * - `fired`: rows it fired on, and `coverage`, that over every row it could read;
 * - `changed`: rows where adding it changed which modas woke;
 * - `hits` / `misses`: rows it fired on that a person already judged for a moda it votes for (Right, Keep, Done
 *   are kept; Wrong, Not a loop are dropped). `precision = hits / (hits + misses)`.
 * Labels come from the counters' `seen` ledger (`lib/modas/sensors/counters.ts`): a decision a person made, never a
 * model's guess (law 11). Base rates are from the replay itself (`replayRates`), with the candidate in it.
 * `golden` lists the Told golden turns the candidate would also read (`golden.ts`). A promote refuses those.
 */
import { selfModa, SELF, type Moda } from "@/lib/modas/moda-type"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import { activate, fireAll } from "@/lib/modas/activation/activate"
import { replayRates } from "@/lib/modas/activation/shadow-report"
import type { ActivationRow, ActivationSettings } from "@/lib/modas/activation/types"
import { goldenFailures } from "./golden"
import { OUTCOMES_OF, type Decision } from "./outcome-map"

/** One judged (row, moda): did a person keep what was read from it, or drop it? */
export type Verdict = "kept" | "dropped"

/** `address -> modaId -> verdict`. A row judged both ways reads as dropped: a miss is the safer count. */
export type Labels = ReadonlyMap<string, ReadonlyMap<string, Verdict>>

/**
 * Labels from the counters' `seen` keys, `<addresses>|<modaId>|<decision>` (`recordOutcome`). A key that does not
 * parse is skipped.
 */
export function labelsFromSeen(seen: Readonly<Record<string, true>>): Map<string, Map<string, Verdict>> {
  const out = new Map<string, Map<string, Verdict>>()
  for (const key of Object.keys(seen)) {
    const parts = key.split("|")
    if (parts.length < 3) continue
    const decision = parts.pop() as Decision
    const modaId = parts.pop()!
    const outcomes = OUTCOMES_OF[decision]
    if (!outcomes || !modaId) continue
    const verdict: Verdict = outcomes.includes("rejected") ? "dropped" : "kept"
    for (const address of parts.join("|").split(",")) {
      if (!address) continue
      const byModa = out.get(address) ?? new Map<string, Verdict>()
      if (byModa.get(modaId) !== "dropped") byModa.set(modaId, verdict)
      out.set(address, byModa)
    }
  }
  return out
}

export interface BacktestInput {
  candidate: Sensor
  rows: readonly ActivationRow[]
  /** The person's other sensors. A copy of the candidate in here is ignored. */
  sensors: readonly Sensor[]
  modas: readonly Moda[]
  settings: ActivationSettings
  names: Readonly<Record<string, readonly string[]>>
  labels: Labels
}

export interface Backtest {
  sensorId: string
  version: number
  rows: number
  /** Rows in the candidate's scope. */
  inScope: number
  fired: number
  /** `fired / inScope`. */
  coverage: number
  changed: number
  hits: number
  misses: number
  /** `hits + misses`. */
  trials: number
  /** `hits / trials`, or null with no trials. */
  precision: number | null
  /** Days the rows span. */
  days: number
  /** The numbers as one line, for the card and the math sheet. */
  line: string
  /** Told golden turns this sensor would also read. Empty means it passed. */
  golden: string[]
}

const pct = (n: number): string => `${Math.round(n * 1000) / 10}%`

export function backtestSensor(input: BacktestInput): Backtest {
  const live: Sensor = { ...input.candidate, status: "live" }
  const others = input.sensors.filter((s) => s.id !== live.id)
  const withIt = [...others, live]
  const rates = replayRates(input.rows, { sensors: withIt, names: input.names })
  const ratesWithout = replayRates(input.rows, { sensors: others, names: input.names })
  const me = selfModa(input.modas)
  const targets = new Set(live.targets.map((t) => (t.modaId === SELF ? (me?.id ?? SELF) : t.modaId)))

  let inScope = 0
  let fired = 0
  let changed = 0
  let hits = 0
  let misses = 0
  for (const row of input.rows) {
    if (live.scope.length && !live.scope.includes(row.source)) continue
    inScope++
    if (!fireAll(row, { sensors: withIt, names: input.names }).fired.has(live.id)) continue
    fired++
    const base = { modas: input.modas, settings: input.settings, names: input.names }
    const a = activate(row, { ...base, sensors: others, rates: ratesWithout }).woken
    const b = activate(row, { ...base, sensors: withIt, rates }).woken
    if (a.length !== b.length || a.some((m, i) => m !== b[i])) changed++
    const judged = input.labels.get(row.address)
    if (!judged) continue
    for (const modaId of targets) {
      const v = judged.get(modaId)
      if (v === "kept") hits++
      else if (v === "dropped") misses++
    }
  }
  const trials = hits + misses
  const precision = trials ? hits / trials : null
  const coverage = inScope ? fired / inScope : 0
  const days = new Set(input.rows.map((r) => r.day)).size
  const golden = goldenFailures(live)
  const line =
    `fired on ${fired} of ${inScope} rows (${pct(coverage)}) over ${days} days · changed what woke on ${changed} · ` +
    (trials ? `${hits} kept, ${misses} dropped: precision ${pct(precision!)}` : "no judged rows yet") +
    (golden.length ? ` · fails ${golden.length} golden ${golden.length === 1 ? "turn" : "turns"}` : "")
  return { sensorId: live.id, version: live.version, rows: input.rows.length, inScope, fired, coverage, changed, hits, misses, trials, precision, days, line, golden }
}
