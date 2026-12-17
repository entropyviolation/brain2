/**
 * lib/follow-through/predict.ts — Held predictions on steps, and how they scored (P0, S9 for steps)
 *
 * Pure. When a step is said, Brain2 writes down how likely it is to get done, before anything happens. Later,
 * once the step has a confirmed verdict, the guess is scored. A guess is never changed after it is held.
 *
 * The model is base rates: the share of your confirmed steps that were done (or done late), first over all steps,
 * then for the step's hedge, then for its hedge and resistance band. Each level is pulled toward the one above it
 * by `SHRINK` pretend cases, so a band with three steps does not swing to 0% or 100%.
 *
 * Plan: `docs/PREDICT_AND_STEER_PLAN.md` (P0).
 */
import { allSteps, type Feeling, type Hedge, type Ledger, type Step } from "./types"

/** Bumped whenever the way `pDone` is computed changes, so scores never mix two models. */
export const PREDICT_MODEL = "base-v1"

/** Pretend cases a level borrows from the level above it. */
export const SHRINK = 4

/** A step is held only when its plan was said this recently. Older plans (mined, re-read) already know their end. */
export const HOLD_WINDOW_HOURS = 24

/** Fewer scored predictions than this and the scorecard says "not enough yet". */
export const MIN_SCORED = 10

export type PushBand = "low" | "mid" | "high" | "unknown"

export interface Prediction {
  stepId: string
  intentionId: string
  /** ISO time it was held. */
  at: string
  /** Day key of the plan. */
  day: string
  model: string
  /** Chance the step gets done (on time or late). */
  pDone: number
  /** The overall done share at hold time: what the model is measured against. */
  pBase: number
  hedge: Hedge
  push: PushBand
  /** Confirmed steps the rates were counted from. */
  n: number
  /** Whether the person was shown the number. Nothing shows it in P0; kept so its effect can be measured later. */
  shown: boolean
  /** Set once, when scored. 1 done or late, 0 displaced or dropped. */
  outcome?: 0 | 1
  scoredAt?: string
}

const isDone = (s: Step) => s.verdict === "done" || s.verdict === "late"
const settled = (s: Step) => s.standing === "confirmed" && s.verdict !== "open"

export function pushBand(resistance: number | undefined): PushBand {
  if (resistance === undefined) return "unknown"
  return resistance <= 1 ? "low" : resistance === 2 ? "mid" : "high"
}

/** The step's push from the latest standing feeling before it. */
export function stepPush(feelings: readonly Feeling[], stepId: string): PushBand {
  const f = feelings.filter((x) => x.phase === "before" && x.stepId === stepId && x.standing !== "rejected" && x.resistance !== undefined).at(-1)
  return pushBand(f?.resistance)
}

/** `(done + SHRINK x prior) / (n + SHRINK)`. */
const shrunk = (done: number, n: number, prior: number) => (done + SHRINK * prior) / (n + SHRINK)

export interface Rates {
  n: number
  base: number
  pDone: (hedge: Hedge, push: PushBand) => number
}

/** Base rates from the person's confirmed, settled steps. With none, every guess is 0.5. */
export function baseRates(l: Ledger): Rates {
  const rows = allSteps(l)
    .filter(settled)
    .map((s) => ({ hedge: s.hedge, push: stepPush(l.feelings, s.id), done: isDone(s) }))
  const base = shrunk(rows.filter((r) => r.done).length, rows.length, 0.5)
  return {
    n: rows.length,
    base,
    pDone: (hedge, push) => {
      const h = rows.filter((r) => r.hedge === hedge)
      const pH = shrunk(h.filter((r) => r.done).length, h.length, base)
      const hp = h.filter((r) => r.push === push)
      return shrunk(hp.filter((r) => r.done).length, hp.length, pH)
    },
  }
}

/** Day key in local time. */
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/**
 * New predictions for open steps said in the last `HOLD_WINDOW_HOURS` that have none yet.
 * `held` is the set of step ids that already have one.
 */
export function holdPredictions(l: Ledger, held: ReadonlySet<string>, now: Date): Prediction[] {
  const since = now.getTime() - HOLD_WINDOW_HOURS * 3600_000
  const fresh = l.intentions.filter((i) => {
    const t = new Date(i.at).getTime()
    return Number.isFinite(t) && t >= since && t <= now.getTime() + 60_000
  })
  const todo = fresh.flatMap((i) => i.steps.filter((s) => s.verdict === "open" && s.standing !== "rejected" && !held.has(s.id)).map((s) => ({ i, s })))
  if (!todo.length) return []
  const rates = baseRates(l)
  const at = now.toISOString()
  return todo.map(({ i, s }) => {
    const push = stepPush(l.feelings, s.id)
    return {
      stepId: s.id,
      intentionId: i.id,
      at,
      day: i.day || dayKey(new Date(i.at)),
      model: PREDICT_MODEL,
      pDone: round(rates.pDone(s.hedge, push)),
      pBase: round(rates.base),
      hedge: s.hedge,
      push,
      n: rates.n,
      shown: false,
    }
  })
}

const round = (x: number) => Math.round(x * 1000) / 1000

/** Outcomes for held predictions whose step now has a confirmed verdict. Returns only the ones that changed. */
export function scorePredictions(preds: readonly Prediction[], l: Ledger, now: Date): Prediction[] {
  const steps = new Map(allSteps(l).map((s) => [s.id, s]))
  const at = now.toISOString()
  const out: Prediction[] = []
  for (const p of preds) {
    if (p.outcome !== undefined) continue
    const s = steps.get(p.stepId)
    if (!s || !settled(s)) continue
    out.push({ ...p, outcome: isDone(s) ? 1 : 0, scoredAt: at })
  }
  return out
}

export interface CalibrationBin {
  /** Lower edge of the bin, 0, 0.2, 0.4, 0.6, 0.8. */
  from: number
  n: number
  /** Mean guess in the bin. */
  said: number
  /** Share that happened. */
  happened: number
}

export interface Scorecard {
  model: string
  scored: number
  /** Held, not scored yet. */
  waiting: number
  /** Mean squared error of `pDone`. Lower is better; 0.25 is a coin. */
  brier: number | null
  /** The same for `pBase`, the overall rate. */
  brierBase: number | null
  /** Always saying 0.5. */
  brierCoin: number
  bins: CalibrationBin[]
  ready: boolean
  line: string
}

const sq = (x: number) => x * x
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/** How the held predictions of one model did. */
export function scorecard(preds: readonly Prediction[], model = PREDICT_MODEL): Scorecard {
  const mine = preds.filter((p) => p.model === model)
  const done = mine.filter((p): p is Prediction & { outcome: 0 | 1 } => p.outcome !== undefined)
  const waiting = mine.length - done.length
  const bins: CalibrationBin[] = [0, 0.2, 0.4, 0.6, 0.8].map((from) => {
    const inBin = done.filter((p) => p.pDone >= from && (from === 0.8 ? p.pDone <= 1 : p.pDone < from + 0.2))
    return { from, n: inBin.length, said: inBin.length ? round(mean(inBin.map((p) => p.pDone))) : 0, happened: inBin.length ? round(mean(inBin.map((p) => p.outcome))) : 0 }
  })
  if (!done.length) {
    return { model, scored: 0, waiting, brier: null, brierBase: null, brierCoin: 0.25, bins, ready: false, line: `Predictions: none scored yet, ${waiting} waiting.` }
  }
  const brier = round(mean(done.map((p) => sq(p.pDone - p.outcome))))
  const brierBase = round(mean(done.map((p) => sq(p.pBase - p.outcome))))
  const ready = done.length >= MIN_SCORED
  const line = ready
    ? `Predictions: ${done.length} scored, Brier ${brier.toFixed(3)} (overall rate ${brierBase.toFixed(3)}, coin 0.250). ${brier < brierBase ? "Base rates beat the overall rate." : "Base rates do not beat the overall rate yet."}`
    : `Predictions: not enough yet, ${done.length} of ${MIN_SCORED} scored, ${waiting} waiting.`
  return { model, scored: done.length, waiting, brier, brierBase, brierCoin: 0.25, bins, ready, line }
}
