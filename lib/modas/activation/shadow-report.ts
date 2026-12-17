/**
 * lib/modas/activation/shadow-report.ts — Is activation ready to leave shadow? (pure)
 *
 * M5 exit criteria (`docs/MODELS_AND_SENSORS_PLAN.md` M5 step 10). Two sources:
 * - **Replay.** Every chat row in the window is run through `runActivation` with the person's sensors and modas and
 *   the Told reader registered on `self`. Base rates come from the replay itself, so the result does not depend on how
 *   long the switch was on. From it: share of rows past `notice`, mean modas woken per waking row, caps per day, and
 *   the Told agreement: per row, the told sentences read through activation against the old path. Every difference
 *   is listed (address and kinds; the sentence only when asked).
 * - **Trace.** Days the live switch has been in `shadow` (at least 14 before `on`), and live caps when there are any.
 * Counts and addresses only by default: run it locally and never commit its output.
 */
import type { Moda } from "@/lib/modas/moda-type"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import { fireAll } from "./activate"
import { runActivation, type CapHit } from "./run"
import type { TraceEntry } from "./trace"
import type { ActivationRow, ActivationSettings, ModaReader } from "./types"

export const SHADOW_DEFAULTS = {
  /** Share of rows past `notice` for any moda must be under this. */
  maxNoticeShare: 0.3,
  /** Mean modas woken per row that woke anything must be under this. */
  maxMeanWoken: 2,
  /** Told agreement must be at least this. */
  minToldAgreement: 0.98,
  /** Budget caps hit per day, on average, must be at most this. */
  maxCapsPerDay: 1,
  /** Days of live shadow before `on`. */
  minShadowDays: 14,
}

/** Competition is not a budget cap; it is counted apart. */
const BUDGET_CAPS: ReadonlySet<CapHit["cap"]> = new Set(["model-day", "model-source", "day-time", "depth"])

export interface ToldDiff {
  address: string
  day: string
  /** Kinds the old path read. */
  old: string[]
  /** Kinds read through activation. */
  via: string[]
  /** Whether activation woke `self` on this row. */
  woke: boolean
  /** The sentences, only with `withText`. */
  text?: string[]
}

export interface Criterion {
  id: "notice-share" | "mean-woken" | "told-agreement" | "caps-per-day" | "shadow-days"
  label: string
  value: number
  bar: number
  /** `under`: value < bar. `at-least`: value >= bar. `at-most`: value <= bar. */
  rule: "under" | "at-least" | "at-most"
  pass: boolean
}

export interface ShadowReport {
  rows: number
  days: number
  sensors: number
  modas: number
  passedNotice: number
  wokeAny: number
  meanWoken: number
  outranked: number
  caps: Partial<Record<CapHit["cap"], number>>
  /** Rows where the old path read something, or activation did. */
  toldRows: number
  toldSame: number
  diffs: ToldDiff[]
  /** Sensors by how often they fired over the replayed rows. */
  firedRates: { sensorId: string; rate: number }[]
  shadowDays: number
  liveCapsPerDay: number | null
  criteria: Criterion[]
  ready: boolean
}

export interface ShadowInput {
  rows: readonly ActivationRow[]
  sensors: readonly Sensor[]
  modas: readonly Moda[]
  settings: ActivationSettings
  names: Readonly<Record<string, readonly string[]>>
  /** The Told reader (`toldModaReader`); its proposals are the activation side of the comparison. */
  toldReader: ModaReader
  /** Other readers that run beside it (the subject reader). */
  readers?: readonly ModaReader[]
  trace?: readonly TraceEntry[]
  withText?: boolean
  bars?: Partial<typeof SHADOW_DEFAULTS>
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

function criterion(id: Criterion["id"], label: string, value: number, bar: number, rule: Criterion["rule"]): Criterion {
  const pass = rule === "under" ? value < bar : rule === "at-least" ? value >= bar : value <= bar
  return { id, label, value, bar, rule, pass }
}

/** Base rates from a replay: rows each live sensor fired on over rows in its scope. Shared with the M6 backtest. */
export function replayRates(
  rows: readonly ActivationRow[],
  ctx: { sensors: readonly Sensor[]; names: Readonly<Record<string, readonly string[]>> },
): Map<string, number> {
  const inScope = new Map<string, number>()
  const firedOn = new Map<string, number>()
  for (const row of rows) {
    const { fired } = fireAll(row, ctx)
    for (const s of ctx.sensors) {
      if (s.status !== "live" || (s.scope.length && !s.scope.includes(row.source))) continue
      inScope.set(s.id, (inScope.get(s.id) ?? 0) + 1)
      if (fired.has(s.id)) firedOn.set(s.id, (firedOn.get(s.id) ?? 0) + 1)
    }
  }
  const rates = new Map<string, number>()
  for (const [id, n] of inScope) rates.set(id, (firedOn.get(id) ?? 0) / n)
  return rates
}

export function shadowReport(input: ShadowInput): ShadowReport {
  const bars = { ...SHADOW_DEFAULTS, ...input.bars }
  const rows = input.rows
  const days = new Set(rows.map((r) => r.day))

  const rates = replayRates(rows, input)

  const readers = [input.toldReader, ...(input.readers ?? [])]
  let passedNotice = 0
  let wokeAny = 0
  let wokenTotal = 0
  let outranked = 0
  let toldRows = 0
  let toldSame = 0
  const caps: Partial<Record<CapHit["cap"], number>> = {}
  const diffs: ToldDiff[] = []

  for (const row of rows) {
    const ctx = { sensors: input.sensors, modas: input.modas, settings: input.settings, names: input.names, rates }
    const run = runActivation(row, ctx, { readers, allowModel: false })
    const first = run.results[0]
    const woken = run.results.flatMap((r) => r.woken)
    if (first && (first.woken.length || first.outranked.length)) passedNotice += 1
    if (woken.length) ((wokeAny += 1), (wokenTotal += woken.length))
    outranked += run.results.reduce((n, r) => n + r.outranked.length, 0)
    for (const c of run.caps) caps[c.cap] = (caps[c.cap] ?? 0) + 1

    if (row.source !== "chat") continue
    // The old path: the Told reader on every chat line, woken or not.
    const old = input.toldReader.read(row, input.modas[0] ?? ({ id: "self" } as Moda), { names: input.names })
    const via = run.proposals.filter((p) => p.readerId === input.toldReader.id)
    if (!old.length && !via.length) continue
    toldRows += 1
    const oldKeys = old.map((p) => `${p.kind}|${p.text}`)
    const viaKeys = via.map((p) => `${p.kind}|${p.text}`)
    if (same(oldKeys, viaKeys)) toldSame += 1
    else {
      const selfId = input.modas.find((m) => m.kind === "self")?.id
      diffs.push({
        address: row.address,
        day: row.day,
        old: old.map((p) => p.kind),
        via: via.map((p) => p.kind),
        woke: !!selfId && woken.includes(selfId),
        ...(input.withText ? { text: [...new Set([...old, ...via].map((p) => p.text))] } : {}),
      })
    }
  }

  const budgetCaps = Object.entries(caps).reduce((n, [k, v]) => n + (BUDGET_CAPS.has(k as CapHit["cap"]) ? (v ?? 0) : 0), 0)
  const shadowEntries = (input.trace ?? []).filter((e) => e.mode === "shadow")
  const shadowDays = new Set(shadowEntries.map((e) => e.day)).size
  const liveCaps = shadowEntries.reduce((n, e) => n + (e.full?.caps.filter((c) => BUDGET_CAPS.has(c.cap)).length ?? 0), 0)
  const liveCapsPerDay = shadowDays ? liveCaps / shadowDays : null

  const share = rows.length ? passedNotice / rows.length : 0
  const meanWoken = wokeAny ? wokenTotal / wokeAny : 0
  const agreement = toldRows ? toldSame / toldRows : 1
  const capsPerDay = liveCapsPerDay ?? (days.size ? budgetCaps / days.size : 0)

  const criteria = [
    criterion("notice-share", "rows past notice for any moda", share, bars.maxNoticeShare, "under"),
    criterion("mean-woken", "modas woken per waking row", meanWoken, bars.maxMeanWoken, "under"),
    criterion("told-agreement", "Told through activation equals the old path", agreement, bars.minToldAgreement, "at-least"),
    criterion("caps-per-day", liveCapsPerDay == null ? "budget caps per day (replay)" : "budget caps per day (live)", capsPerDay, bars.maxCapsPerDay, "at-most"),
    criterion("shadow-days", "days of live shadow", shadowDays, bars.minShadowDays, "at-least"),
  ]

  return {
    rows: rows.length,
    days: days.size,
    sensors: input.sensors.filter((s) => s.status === "live").length,
    modas: input.modas.length,
    passedNotice,
    wokeAny,
    meanWoken,
    outranked,
    caps,
    toldRows,
    toldSame,
    diffs,
    firedRates: [...rates.entries()].map(([sensorId, rate]) => ({ sensorId, rate })).sort((a, b) => b.rate - a.rate),
    shadowDays,
    liveCapsPerDay,
    criteria,
    ready: criteria.every((c) => c.pass),
  }
}

const pct = (n: number): string => `${(n * 100).toFixed(1)}%`
const num = (n: number): string => (Math.round(n * 1000) / 1000).toString()

/** The report as plain lines. */
export function shadowLines(r: ShadowReport): string[] {
  const out: string[] = []
  out.push(`rows ${r.rows} over ${r.days} days · ${r.sensors} live sensors · ${r.modas} modas`)
  out.push(`past notice ${r.passedNotice} · woke anything ${r.wokeAny} · outranked ${r.outranked}`)
  const caps = Object.entries(r.caps).map(([k, v]) => `${k} ${v}`)
  out.push(`caps ${caps.length ? caps.join(", ") : "none"}`)
  out.push("")
  out.push("exit criteria")
  for (const c of r.criteria) {
    const shown = c.id === "notice-share" || c.id === "told-agreement" ? pct(c.value) : num(c.value)
    const bar = c.id === "notice-share" || c.id === "told-agreement" ? pct(c.bar) : num(c.bar)
    const rule = c.rule === "under" ? "<" : c.rule === "at-least" ? ">=" : "<="
    out.push(`  ${c.pass ? "pass" : "FAIL"}  ${c.label}: ${shown} (needs ${rule} ${bar})`)
  }
  out.push(`  ${r.ready ? "ready for on" : "stay in shadow"}`)
  out.push("")
  out.push(`told rows ${r.toldRows} · same ${r.toldSame} · differ ${r.diffs.length}`)
  for (const d of r.diffs) {
    out.push(`  ${d.day} ${d.address} · old [${d.old.join(", ")}] · via [${d.via.join(", ")}] · ${d.woke ? "self woke" : "self not woken"}`)
    for (const t of d.text ?? []) out.push(`      ${t}`)
  }
  if (r.firedRates.length) {
    out.push("")
    out.push("fired rate per sensor (replay)")
    for (const f of r.firedRates) out.push(`  ${pct(f.rate)}  ${f.sensorId}`)
  }
  return out
}
