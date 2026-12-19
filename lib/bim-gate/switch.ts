/**
 * lib/bim-gate/switch.ts — Whether a learned step has earned the right to act (L2 of `docs/LEARN_AND_PRUNE_PLAN.md`)
 *
 * Pure. The switch rule in the plan's §7, as numbers:
 *
 * - **Frozen holdout.** About 15% of days, picked by a salted hash of the day, so a day's place never moves when new
 *   days arrive. Never trained on. Changing `HOLDOUT_SALT` is a rotation: say so in the plan when it happens.
 * - **Negative flips.** Lines the live router got right that the new one gets wrong. Accuracy can rise while these
 *   grow, and people notice the breaks (Yan et al. 2021; Bansal et al. 2019).
 * - **Exact McNemar.** On the lines where exactly one side is right: is "new right, old wrong" more common than the
 *   reverse by more than chance?
 * - **Upper bound.** The one-sided 95% exact (Clopper–Pearson) upper bound on the flip rate. With 0 flips in n
 *   lines it is close to 3 / n (the "rule of three").
 *
 * Shadow agreement alone is not accuracy: the live router is deterministic, so where the two disagree only a label
 * says who was right. Every pair here has a label.
 */

/** Rotating the holdout means changing this. Last set 2026-12-18. */
export const HOLDOUT_SALT = "h1-2026-12-18"
export const HOLDOUT_SHARE = 0.15

/** §7 starting values. Not taken from a paper: tune per kind. */
export const SWITCH_RULE = {
  /** Labelled holdout lines a kind needs before it may switch. */
  minHoldout: 300,
  /** Labelled disagreements from live shadow. Not measured offline yet. */
  minLiveDisagreements: 30,
  /** Negative-flip rate on lines that are not pinned. */
  maxNfr: 0.01,
  /** The 95% upper bound on that rate. */
  maxNfrUpper: 0.02,
  /** One-sided exact McNemar p. */
  alpha: 0.05,
} as const

/**
 * FNV-1a, 32 bit, then murmur3's finalizer: stable across runs and machines. Without the finalizer, dates that differ
 * only in their last digits share their high bits, and a whole month landed on one side (found 2026-12-18).
 */
function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

/** Whether a day (or, for an undated line, its key) sits in the frozen holdout. */
export function inHoldout(dayOrKey: string, share = HOLDOUT_SHARE, salt = HOLDOUT_SALT): boolean {
  return hash32(`${salt}\u0000${dayOrKey}`) / 0x1_0000_0000 < share
}

/** Rows split by the frozen holdout. Undated rows are placed by their key. */
export function splitHoldout<R extends { day?: string; key: string }>(rows: readonly R[], share = HOLDOUT_SHARE, salt = HOLDOUT_SALT): { train: R[]; holdout: R[] } {
  const train: R[] = []
  const holdout: R[] = []
  for (const r of rows) (inHoldout(r.day ?? `key:${r.key}`, share, salt) ? holdout : train).push(r)
  return { train, holdout }
}

/** One labelled line, judged by both sides. */
export interface FlipPair {
  oldRight: boolean
  newRight: boolean
  /** The person confirmed or corrected this line, or it is a golden turn: no flip is allowed here. */
  pinned?: boolean
}

export interface FlipTally {
  n: number
  oldRight: number
  newRight: number
  /** Old right, new wrong. */
  negative: number
  /** Old wrong, new right. */
  positive: number
  /** Negative flips on pinned lines. */
  pinnedNegative: number
  pinned: number
  /** negative / n. */
  nfr: number
  /** One-sided 95% upper bound on the flip rate. */
  nfrUpper: number
  /** One-sided exact McNemar p that positive > negative. 1 when there is no disagreement. */
  p: number
}

function logChoose(n: number, k: number): number {
  let s = 0
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i)
  return s
}

/** P(X ≤ k) for X ~ Binomial(n, p). */
export function binomCdf(k: number, n: number, p: number): number {
  if (k < 0) return 0
  if (k >= n) return 1
  if (p <= 0) return 1
  if (p >= 1) return 0
  let sum = 0
  for (let i = 0; i <= k; i++) sum += Math.exp(logChoose(n, i) + i * Math.log(p) + (n - i) * Math.log(1 - p))
  return Math.min(1, sum)
}

/** One-sided exact upper bound on a rate with `k` events in `n` trials (Clopper–Pearson), at `1 - alpha`. */
export function rateUpper(k: number, n: number, alpha = 0.05): number {
  if (n <= 0) return 1
  if (k >= n) return 1
  let lo = k / n
  let hi = 1
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (binomCdf(k, n, mid) > alpha) lo = mid
    else hi = mid
  }
  return hi
}

/**
 * One-sided exact McNemar: `b` lines only the new side got right, `c` only the old side. The chance of `b` or more
 * of `b + c` under a fair coin.
 */
export function mcnemarExact(b: number, c: number): number {
  const n = b + c
  if (n === 0) return 1
  return 1 - binomCdf(b - 1, n, 0.5)
}

export function tallyFlips(pairs: readonly FlipPair[], alpha = 0.05): FlipTally {
  let oldRight = 0
  let newRight = 0
  let negative = 0
  let positive = 0
  let pinnedNegative = 0
  let pinned = 0
  for (const x of pairs) {
    if (x.oldRight) oldRight++
    if (x.newRight) newRight++
    if (x.pinned) pinned++
    if (x.oldRight && !x.newRight) {
      negative++
      if (x.pinned) pinnedNegative++
    }
    if (!x.oldRight && x.newRight) positive++
  }
  const n = pairs.length
  return { n, oldRight, newRight, negative, positive, pinnedNegative, pinned, nfr: n ? negative / n : 0, nfrUpper: rateUpper(negative, n, alpha), p: mcnemarExact(positive, negative) }
}

export interface SwitchVerdict {
  /** Every rule holds. Live disagreements are a separate gate the caller checks. */
  pass: boolean
  /** Why not, one short reason per rule that failed. Empty when it passes. */
  why: string[]
}

/** The §7 rule on one tally. `liveDisagreements` is the labelled shadow count, when known. */
export function switchVerdict(t: FlipTally, liveDisagreements?: number, rule = SWITCH_RULE): SwitchVerdict {
  const why: string[] = []
  if (t.n < rule.minHoldout) why.push(`${t.n} holdout lines, needs ${rule.minHoldout}`)
  if (t.pinnedNegative > 0) why.push(`${t.pinnedNegative} flips on pinned lines`)
  if (t.nfr > rule.maxNfr) why.push(`flip rate ${pctOf(t.nfr)} over ${pctOf(rule.maxNfr)}`)
  if (t.nfrUpper >= rule.maxNfrUpper) why.push(`flip bound ${pctOf(t.nfrUpper)} not under ${pctOf(rule.maxNfrUpper)}`)
  if (!(t.positive > t.negative && t.p < rule.alpha)) why.push(`not better: +${t.positive} / −${t.negative}, p ${t.p.toFixed(3)}`)
  if (liveDisagreements === undefined) why.push("live disagreements not measured")
  else if (liveDisagreements < rule.minLiveDisagreements) why.push(`${liveDisagreements} live disagreements, needs ${rule.minLiveDisagreements}`)
  return { pass: why.length === 0, why }
}

const pctOf = (x: number) => `${(x * 100).toFixed(1)}%`

/** A markdown table: one row per group (a kind, or "all"), with the verdict's reasons. */
export function formatSwitchTable(rows: readonly { group: string; t: FlipTally; live?: number }[]): string {
  const out = [
    "| Group | Lines | Pinned | Old right | New right | −flips | +flips | Flip rate (95% bound) | McNemar p | Switch |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---|",
  ]
  for (const { group, t, live } of rows) {
    const v = switchVerdict(t, live)
    out.push(
      `| ${group} | ${t.n} | ${t.pinned} | ${t.oldRight} | ${t.newRight} | ${t.negative}${t.pinnedNegative ? ` (${t.pinnedNegative} pinned)` : ""} | ${t.positive} | ${pctOf(t.nfr)} (${pctOf(t.nfrUpper)}) | ${t.p.toFixed(3)} | ${v.pass ? "yes" : `no: ${v.why.join("; ")}`} |`,
    )
  }
  return out.join("\n")
}
