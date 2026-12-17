/**
 * lib/agents/cost-rollup.ts — What a lane's turns actually cost
 *
 * Pure. C0 of `docs/AGENT_COST_PLAN.md`. Reads traces that already exist: no store, no network.
 * A live scorecard can print `costRollup` later. Until real turns are passed in, it has nothing to say.
 *
 * The time split is Ollama's own durations, already on each `model-reply` (`loadMs`, `promptMs`, `evalMs`).
 * Old traces omit them. A call whose reload is the largest part is `cold`. A call whose prompt is the
 * largest part is `prefix`. Generation being largest carries no mark: that reading is what C10 waits on.
 */

import { takenBy, type Trace, type TraceEvent } from "./trace"

export type CostMark = "cold" | "prefix"

export interface TimeSplit {
  loadMs: number
  promptMs: number
  /** Generated tokens. Ollama's `eval_duration`. */
  evalMs: number
  /** First-seen order, one of each. */
  marks: CostMark[]
}

interface CallTimes {
  loadMs?: number
  promptMs?: number
  evalMs?: number
  tokensIn?: number
  tokensOut?: number
  cached?: boolean
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

/** The optional times and tokens on one model-reply. Null when the event is not a model call. */
export function callTimes(event: TraceEvent): CallTimes | null {
  if (event.kind !== "model-reply" || !event.model) return null
  const d = event.data
  if (d === null || d === undefined || typeof d !== "object" || Array.isArray(d)) return {}
  const row = d as Record<string, unknown>
  return {
    ...(num(row.loadMs) !== undefined ? { loadMs: num(row.loadMs) } : {}),
    ...(num(row.promptMs) !== undefined ? { promptMs: num(row.promptMs) } : {}),
    ...(num(row.evalMs) !== undefined ? { evalMs: num(row.evalMs) } : {}),
    ...(num(row.tokensIn) !== undefined ? { tokensIn: num(row.tokensIn) } : {}),
    ...(num(row.tokensOut) !== undefined ? { tokensOut: num(row.tokensOut) } : {}),
    ...(row.cached === true ? { cached: true } : {}),
  }
}

/** `cold` or `prefix` when that part is strictly the largest. A tie, or generation winning, is no mark. */
export function callMark(times: CallTimes): CostMark | null {
  const load = times.loadMs
  const prompt = times.promptMs
  const evalMs = times.evalMs
  if (load === undefined && prompt === undefined && evalMs === undefined) return null
  const l = load ?? 0
  const p = prompt ?? 0
  const e = evalMs ?? 0
  if (l > p && l > e) return "cold"
  if (p > l && p > e) return "prefix"
  return null
}

/** Summed across the turn. Null when no call reported a split, so an old trace stays unmarked. */
export function timeSplit(events: readonly TraceEvent[]): TimeSplit | null {
  let loadMs = 0
  let promptMs = 0
  let evalMs = 0
  let any = false
  const marks: CostMark[] = []
  for (const event of events) {
    const times = callTimes(event)
    if (!times) continue
    if (times.loadMs === undefined && times.promptMs === undefined && times.evalMs === undefined) continue
    any = true
    loadMs += times.loadMs ?? 0
    promptMs += times.promptMs ?? 0
    evalMs += times.evalMs ?? 0
    const mark = callMark(times)
    if (mark && !marks.includes(mark)) marks.push(mark)
  }
  return any ? { loadMs, promptMs, evalMs, marks } : null
}

/** One clause for the Thought popup's Models row. Milliseconds, never scaled to seconds. */
export function modelTimeClause(events: readonly TraceEvent[]): string | null {
  const split = timeSplit(events)
  if (!split) return null
  const clause = `reload ${Math.round(split.loadMs)}ms · prompt ${Math.round(split.promptMs)}ms · generated ${Math.round(split.evalMs)}ms`
  return split.marks.length ? `${clause} · ${split.marks.join(", ")}` : clause
}

export interface LaneCost {
  lane: string
  /** Turns this lane took. */
  count: number
  /** Share of those turns that made at least one model call. */
  modelShare: number
  /** Share of model calls answered from the prompt cache (exact or intent). 0 when the lane made none. */
  cacheShare: number
  /** Nearest-rank p50 of each turn's tokens. Left out when no call reported any. */
  p50TokensIn?: number
  p50TokensOut?: number
  /** Nearest-rank p50 of each turn's summed prompt and generation time. Left out when none reported a split. */
  p50PromptMs?: number
  p50EvalMs?: number
}

/** Nearest-rank percentile, the same reading as `lib/ask-bench/run.ts`. */
function p50(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.5 * sorted.length) - 1)]!
}

interface Bucket {
  count: number
  withModel: number
  calls: number
  cached: number
  tokensIn: number[]
  tokensOut: number[]
  promptMs: number[]
  evalMs: number[]
}

/**
 * Per lane, from finished traces. A turn no lane took is left out. The lane is `takenBy`.
 * Tokens and times are summed per turn, then the p50 is across turns. A turn that did not
 * report a number is left out of that p50, not counted as zero.
 */
export function costRollup(traces: readonly Trace[]): LaneCost[] {
  const buckets = new Map<string, Bucket>()
  for (const trace of traces) {
    const lane = takenBy(trace)
    if (!lane) continue
    const bucket = buckets.get(lane) ?? { count: 0, withModel: 0, calls: 0, cached: 0, tokensIn: [], tokensOut: [], promptMs: [], evalMs: [] }
    bucket.count += 1
    let calls = 0
    let tokIn = 0
    let tokOut = 0
    let sawTokens = false
    let prompt = 0
    let evalMs = 0
    let sawTime = false
    for (const event of trace.events) {
      const times = callTimes(event)
      if (!times) continue
      calls += 1
      if (times.cached) bucket.cached += 1
      if (times.tokensIn !== undefined || times.tokensOut !== undefined) {
        sawTokens = true
        tokIn += times.tokensIn ?? 0
        tokOut += times.tokensOut ?? 0
      }
      if (times.loadMs !== undefined || times.promptMs !== undefined || times.evalMs !== undefined) {
        sawTime = true
        prompt += times.promptMs ?? 0
        evalMs += times.evalMs ?? 0
      }
    }
    if (calls) bucket.withModel += 1
    bucket.calls += calls
    if (sawTokens) {
      bucket.tokensIn.push(tokIn)
      bucket.tokensOut.push(tokOut)
    }
    if (sawTime) {
      bucket.promptMs.push(prompt)
      bucket.evalMs.push(evalMs)
    }
    buckets.set(lane, bucket)
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([lane, b]) => ({
      lane,
      count: b.count,
      modelShare: b.count ? b.withModel / b.count : 0,
      cacheShare: b.calls ? b.cached / b.calls : 0,
      ...(b.tokensIn.length ? { p50TokensIn: p50(b.tokensIn), p50TokensOut: p50(b.tokensOut) } : {}),
      ...(b.promptMs.length ? { p50PromptMs: p50(b.promptMs), p50EvalMs: p50(b.evalMs) } : {}),
    }))
}
