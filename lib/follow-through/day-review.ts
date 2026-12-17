/**
 * lib/follow-through/day-review.ts — Day's end: predicted against happened, nudges, thought weather
 *
 * Pure. Three blocks, each left out when there is nothing real to say. A step with no held
 * guess for today is skipped. The percent is the chance a person was shown (`shownP`), rounded
 * the same way as the findings. An open step says still open. A nudge says the strategy name
 * and settled or waiting. Thought weather counts today's cues by cluster name. No number,
 * deadline, or outcome is invented.
 *
 * Plan: `docs/PREDICT_AND_STEER_PLAN.md` (In review).
 */
import { strategyById } from "@/lib/strategy-library/strategies"
import { dayKey } from "./read"
import { rungGate, shownP, type Prediction } from "./predict"
import { VERDICT_LABEL, type Verdict } from "./types"

/** Same rounding as `pct` in `learn.ts`. */
const pct = (x: number) => `${Math.round(x * 100)}%`

export interface DayReviewStep {
  id: string
  /** 0-based place in its plan. The line keeps that number. */
  order: number
  what: string
  verdict: Verdict
}

/** The offer fields this line may read. The outcome mark is not one of them. */
export interface DayReviewOffer {
  strategyId: string
  day: string
  settled: boolean
}

export interface DayReviewCue {
  at: string
  cluster: number
}

export interface DayReviewInput {
  day: string
  steps: readonly DayReviewStep[]
  /** Every held guess, so the rung gate can see the scored days. */
  predictions: readonly Prediction[]
  /** Gate window. Defaults to now. */
  now?: Date
  offers: readonly DayReviewOffer[]
  cues: readonly DayReviewCue[]
  /** Cluster index → the name a person sees. */
  names?: Readonly<Record<number, string>>
}

const happened = (v: Verdict) => (v === "open" ? VERDICT_LABEL.open : v)

function predictedBlock(input: DayReviewInput): string {
  const use = rungGate(input.predictions, input.now ?? new Date()).use
  const held = new Map<string, Prediction>()
  for (const p of input.predictions) {
    if (p.day !== input.day || !p.stepId) continue
    held.set(p.stepId, p)
  }
  const lines: string[] = []
  for (const s of input.steps) {
    const p = held.get(s.id)
    if (!p) continue
    const chance = shownP(p, use)
    if (!Number.isFinite(chance)) continue
    lines.push(`  ${s.order + 1}. ${s.what} — said ${pct(chance)}, happened ${happened(s.verdict)}`)
  }
  return lines.length ? `Predicted against happened:\n${lines.join("\n")}` : ""
}

function nudgeBlock(day: string, offers: readonly DayReviewOffer[]): string {
  const parts: string[] = []
  for (const o of offers) {
    if (o.day !== day) continue
    const name = strategyById(o.strategyId)?.name
    if (!name) continue
    parts.push(`${name}, ${o.settled ? "settled" : "waiting"}`)
  }
  return parts.length ? `Nudges: ${parts.join("; ")}.` : ""
}

function weatherBlock(day: string, cues: readonly DayReviewCue[], names: Readonly<Record<number, string>>): string {
  const byName = new Map<string, { n: number; cluster: number }>()
  for (const c of cues) {
    if (!Number.isInteger(c.cluster) || c.cluster < 0) continue
    const t = new Date(c.at).getTime()
    if (!Number.isFinite(t) || dayKey(new Date(t)) !== day) continue
    const given = names[c.cluster]?.trim()
    const name = given || `cluster ${c.cluster + 1}`
    const row = byName.get(name) ?? { n: 0, cluster: c.cluster }
    row.n += 1
    byName.set(name, row)
  }
  if (!byName.size) return ""
  const rows = [...byName.entries()].sort((a, b) => b[1].n - a[1].n || a[1].cluster - b[1].cluster || a[0].localeCompare(b[0]))
  return `Thought weather: ${rows.map(([name, row]) => `${name} ${row.n}`).join(", ")}.`
}

/** The three blocks, joined. Empty when each one has nothing to say. */
export function dayReview(input: DayReviewInput): string {
  return [predictedBlock(input), nudgeBlock(input.day, input.offers), weatherBlock(input.day, input.cues, input.names ?? {})].filter(Boolean).join("\n")
}
