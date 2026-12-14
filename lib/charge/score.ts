/**
 * lib/charge/score.ts — Charge per Thread, against the person's own baseline (pure, code only, no model)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §8. The baseline is this person's own Threads in the window: for each indicator, the
 * median count and the spread above it (upper quartile less median, at least 1). A Thread's charge is the sum over
 * indicators of how many spreads it sits above the median. The same counts can be charged for one person and
 * ordinary for another.
 *
 * A Thread is **charged** when the baseline has at least `MIN_BASELINE` Threads in play, its charge reaches
 * `CHARGE_MIN`, and at least `MIN_INDICATORS` indicators sit above their median. One loud indicator alone is not
 * charge; Jung looked for several indicators on one word.
 */
import { countIndicators, INDICATORS, median, type ChargeInput, type Counts, type Indicator, type ThreadCounts } from "./indicators"

export const MIN_BASELINE = 5
export const CHARGE_MIN = 4
export const MIN_INDICATORS = 2

export interface Baseline {
  /** Threads in play: those that came up at least once, or were asked about. */
  threads: number
  median: Counts
  spread: Counts
}

export interface ChargeRow extends ThreadCounts {
  /** Sum of spreads above the median, two decimals. 0 when nothing sits above. */
  charge: number
  /** Indicators above their median. */
  above: Indicator[]
  charged: boolean
  /** 1 = most charged. Ties broken by key, so the order is stable. */
  rank: number
}

export interface ChargeBoard {
  baseline: Baseline
  rows: ChargeRow[]
}

const inPlay = (t: ThreadCounts) => !!t.seenFirst || t.counts.skipped > 0

function quantile(values: readonly number[], q: number): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const at = (s.length - 1) * q
  const lo = Math.floor(at)
  return s[lo]! + (s[Math.ceil(at)]! - s[lo]!) * (at - lo)
}

export function baselineOf(threads: readonly ThreadCounts[]): Baseline {
  const live = threads.filter(inPlay)
  const med = {} as Counts
  const spread = {} as Counts
  for (const k of INDICATORS) {
    const values = live.map((t) => t.counts[k])
    med[k] = median(values)
    spread[k] = Math.max(1, quantile(values, 0.75) - med[k])
  }
  return { threads: live.length, median: med, spread }
}

export interface ChargeTerm {
  indicator: Indicator
  count: number
  /** Your median over Threads in play. */
  median: number
  /** Upper quartile less median, at least 1. */
  spread: number
  /** (count - median) / spread when the count sits above the median and is not 0; else 0. */
  term: number
  above: boolean
}

export interface ChargeExplained {
  terms: ChargeTerm[]
  /** Σ term, unrounded. */
  rawCharge: number
  /** `rawCharge` to two decimals: what the board shows and judges. */
  charge: number
  above: Indicator[]
  thresholds: { minBaseline: number; chargeMin: number; minIndicators: number }
  /** Which gates passed: enough Threads for a baseline, charge high enough, enough indicators above. */
  gates: { baseline: boolean; charge: boolean; indicators: boolean }
  charged: boolean
  formula: string
}

/**
 * Every number behind one Thread's charge (M0, the math sheet): per indicator its count, your median and spread,
 * and its term; the sum; the three thresholds and which passed. `scoreThreads` calls this, so the shown math and
 * the judged math are the same code. No change to how charge is judged.
 */
export function explainCharge(thread: Pick<ThreadCounts, "counts">, baseline: Baseline): ChargeExplained {
  let raw = 0
  const above: Indicator[] = []
  const terms = INDICATORS.map((k) => {
    const count = thread.counts[k]
    const over = count - baseline.median[k]
    const isAbove = over > 0 && count > 0
    const term = isAbove ? over / baseline.spread[k] : 0
    if (isAbove) {
      above.push(k)
      raw += term
    }
    return { indicator: k, count, median: baseline.median[k], spread: baseline.spread[k], term, above: isAbove }
  })
  const charge = Math.round(raw * 100) / 100
  const gates = { baseline: baseline.threads >= MIN_BASELINE, charge: charge >= CHARGE_MIN, indicators: above.length >= MIN_INDICATORS }
  return {
    terms,
    rawCharge: raw,
    charge,
    above,
    thresholds: { minBaseline: MIN_BASELINE, chargeMin: CHARGE_MIN, minIndicators: MIN_INDICATORS },
    gates,
    charged: gates.baseline && gates.charge && gates.indicators,
    formula: "charge = sum over indicators above the median of (count - median) / spread",
  }
}

/** Charge for counted Threads against a baseline. Sorted most charged first. */
export function scoreThreads(threads: readonly ThreadCounts[], baseline: Baseline = baselineOf(threads)): ChargeRow[] {
  const rows = threads.filter(inPlay).map((t) => {
    const { charge, above, charged } = explainCharge(t, baseline)
    return { ...t, charge, above, charged, rank: 0 }
  })
  rows.sort((a, b) => b.charge - a.charge || a.thread.key.localeCompare(b.thread.key))
  rows.forEach((r, i) => (r.rank = i + 1))
  return rows
}

/** Count and score in one call. */
export function chargeBoard(input: ChargeInput): ChargeBoard {
  const counted = countIndicators(input)
  const baseline = baselineOf(counted)
  return { baseline, rows: scoreThreads(counted, baseline) }
}

/** A Thread's charge on a board, 0 when it is not there. For the ask budget (S10) and the Council (S12). */
export function chargeIn(board: Pick<ChargeBoard, "rows">, threadKey: string): number {
  return board.rows.find((r) => r.thread.key === threadKey)?.charge ?? 0
}
