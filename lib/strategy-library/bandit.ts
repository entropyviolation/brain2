/**
 * lib/strategy-library/bandit.ts — Thompson sampling, the 20% explore, and the outcome mark (pure)
 *
 * Each arm is a Beta posterior with the same `a, b` shape as a sensor prior. A draw picks the
 * exploit arm. `EXPLORE_RATE` of picks call `leastTried`, the rotation Overcome already uses.
 * Started in the window is half a hit, done in the window is a hit, still stuck is a miss.
 * Silence is a miss only after the window. A dropped step is never a pick and never a miss.
 */
import { leastTried } from "@/lib/overcome-bimby/experiment"
import { isCheckIn } from "@/lib/follow-through/check-in"
import type { Action, Feeling } from "@/lib/follow-through/types"
import type { Barrier } from "@/lib/overcome-bimby/types"
import {
  EXPLORE_RATE,
  MUTE_RUN,
  STRATEGY_DAILY_CAP,
  STRATEGY_PRIOR,
  STRATEGY_WINDOW_MIN,
  hourBand,
  strategyEnabled,
  type HourBand,
  type Strategy,
  type StrategyPrefs,
} from "./strategies"

export interface ArmScore {
  a: number
  b: number
  /** Consecutive mutes in this context. */
  mutes: number
  /** Three mutes in a row turned this arm down here. */
  down: boolean
}

export const freshArm = (): ArmScore => ({ ...STRATEGY_PRIOR, mutes: 0, down: false })

export interface StrategyTrace {
  strategyId: string
  /** The line that is said. */
  line: string
  /** Barrier, step kind, hour band, and explore or exploit. */
  why: string
  mode: "explore" | "exploit"
  /** Posterior mean `a / (a + b)` before this pick. */
  score: number
  a: number
  b: number
  context: string
}

const WINDOW_MS = STRATEGY_WINDOW_MIN * 60_000

export function contextKey(barrier: string, stepKind: string, band: HourBand): string {
  return `${barrier}|${stepKind || "-"}|${band}`
}

export function armPulls(score: ArmScore | undefined): number {
  if (!score) return 0
  return score.a + score.b - (STRATEGY_PRIOR.a + STRATEGY_PRIOR.b)
}

export function armMean(score: ArmScore): number {
  const t = score.a + score.b
  return t > 0 ? Math.round((score.a / t) * 1000) / 1000 : 0
}

function normal(rng: () => number): number {
  const u = Math.max(rng(), Number.EPSILON)
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** Gamma(shape, 1). Marsaglia and Tsang; shape under 1 boosts a Gamma(shape+1) draw. */
function gamma(shape: number, rng: () => number): number {
  if (shape < 1) return gamma(shape + 1, rng) * Math.pow(Math.max(rng(), Number.EPSILON), 1 / shape)
  const d = shape - 1 / 3
  const c = 1 / Math.sqrt(9 * d)
  for (;;) {
    let x = 0
    let v = 0
    do {
      x = normal(rng)
      v = 1 + c * x
    } while (v <= 0)
    v = v * v * v
    const u = rng()
    if (u < 1 - 0.0331 * x * x * x * x) return d * v
    if (Math.log(Math.max(u, Number.EPSILON)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v
  }
}

/** One draw from Beta(`a`, `b`). */
export function sampleBeta(a: number, b: number, rng: () => number): number {
  const x = gamma(a, rng)
  const y = gamma(b, rng)
  const s = x + y
  return s > 0 ? x / s : 0.5
}

export interface PickInput {
  catalog: readonly Strategy[]
  prefs: StrategyPrefs
  /** Scores for this context only, keyed by strategy id. */
  scores: Readonly<Record<string, ArmScore>>
  barrier: Barrier
  stepKind: string
  now: Date
  rng?: () => number
  /** A step dropped on purpose is never nudged. */
  dropped?: boolean
  /** No live step to nudge. */
  idle?: boolean
  quiet?: boolean
  /** When set, stop after `STRATEGY_DAILY_CAP` offers today. */
  capped?: boolean
  offersToday?: number
}

export function pickArm(input: PickInput): StrategyTrace | null {
  if (input.dropped || input.idle || input.quiet) return null
  if (input.capped && (input.offersToday ?? 0) >= STRATEGY_DAILY_CAP) return null
  const fits = input.catalog.filter((row) => {
    if (!strategyEnabled(row, input.prefs) || input.scores[row.id]?.down) return false
    return !row.helps.length || row.helps.includes(input.barrier)
  })
  if (!fits.length) return null
  const rng = input.rng ?? Math.random
  const explore = rng() < EXPLORE_RATE
  const chosen = explore
    ? leastTried(fits, (id) => armPulls(input.scores[id]), (row) => input.catalog.indexOf(row))
    : thompson(fits, input.scores, rng)
  if (!chosen) return null
  const score = input.scores[chosen.id] ?? freshArm()
  const band = hourBand(input.now)
  const context = contextKey(input.barrier, input.stepKind, band)
  const mode = explore ? "explore" : "exploit"
  return {
    strategyId: chosen.id,
    line: chosen.line,
    why: `${input.barrier} · ${input.stepKind || "any step"} · ${band} · ${mode}`,
    mode,
    score: armMean(score),
    a: score.a,
    b: score.b,
    context,
  }
}

function thompson(pool: readonly Strategy[], scores: Readonly<Record<string, ArmScore>>, rng: () => number): Strategy {
  let best = pool[0]!
  let draw = -1
  for (const row of pool) {
    const score = scores[row.id] ?? freshArm()
    const sample = sampleBeta(score.a, score.b, rng)
    if (sample > draw) {
      draw = sample
      best = row
    }
  }
  return best
}

export function bumpArm(arm: ArmScore, mark: { reward: number; mute: boolean }): ArmScore {
  const mutes = mark.mute ? arm.mutes + 1 : 0
  return {
    a: arm.a + mark.reward,
    b: arm.b + (1 - mark.reward),
    mutes,
    down: arm.down || mutes >= MUTE_RUN,
  }
}

export interface OutcomeInput {
  offeredAt: number
  now: number
  /** Dropped on purpose: never a miss. */
  dropped?: boolean
  stuck?: boolean
  mute?: boolean
  /** Done inside the window. */
  done?: boolean
  /** Check-in, timer, or matching action inside the window. */
  started?: boolean
}

export type OutcomeMark = { count: false } | { count: true; reward: number; mute: boolean }

/**
 * Half a hit for a start in the window, a full hit for done, a miss for still stuck.
 * Silence counts only once the window has closed. Dropped counts nothing.
 */
export function scoreOutcome(input: OutcomeInput): OutcomeMark {
  if (input.dropped) return { count: false }
  if (input.mute) return { count: true, reward: 0, mute: true }
  if (input.stuck) return { count: true, reward: 0, mute: false }
  if (input.done) return { count: true, reward: 1, mute: false }
  if (input.started) return { count: true, reward: 0.5, mute: false }
  if (input.now - input.offeredAt < WINDOW_MS) return { count: false }
  return { count: true, reward: 0, mute: false }
}

function inWindow(offeredAt: number, at: number): boolean {
  return at >= offeredAt && at - offeredAt <= WINDOW_MS
}

/** A check-in, a matching action, or a timer start already on the books inside the window. */
export function startedInWindow(input: {
  offeredAt: number
  stepId?: string
  feelings?: readonly Feeling[]
  actions?: readonly Action[]
  timerAt?: number | null
}): boolean {
  if (input.timerAt != null && inWindow(input.offeredAt, input.timerAt)) return true
  const stepId = input.stepId
  if (!stepId) return false
  if ((input.actions ?? []).some((a) => a.stepId === stepId && inWindow(input.offeredAt, new Date(a.at).getTime()))) return true
  return (input.feelings ?? []).some((f) => {
    if (!isCheckIn(f) || !inWindow(input.offeredAt, new Date(f.at).getTime())) return false
    return f.stepId === stepId || (input.actions ?? []).some((a) => a.id === f.actionId && a.stepId === stepId)
  })
}
