/**
 * lib/bim-scorecard/self-image.ts — The Self-image section of the scorecard (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §23, "How we know it works". The numbers that can be counted today:
 *
 * - **Correction rate.** Share of shown claims marked Wrong. Shown: every claim that is not your own correction.
 *   Wrong: a tombstone made by a correction (`rejected`, `by: corrected`).
 * - **Answer rate.** Share of questions about you answered from evidence, and how many of those were right.
 * - **Calibration.** Claims shown at strength 0.8 should be right about 80% of the time. Bins by strength, the
 *   Brier score, and the expected calibration error (ECE: the gap between strength and hit rate, weighted by bin).
 * - **Recovery** (synthetic lives, `lib/synthetic-lives/`): precision and recall per claim kind and per loop kind,
 *   and whether a life change closed its claim (`until`) without a wrong tombstone.
 *
 * Prediction accuracy (§23 item 1) waits on the running self's predictors; words per accepted claim and model cost per
 * day have no counter yet.
 */
import { claimHolds, claimStrength, readClaim, type ClaimItemLike } from "@/lib/self-image/claim"

export interface Recovery {
  /** True things of this kind. */
  truth: number
  /** True things a reader found. */
  found: number
  /** Things the readers put out of this kind. */
  shown: number
  /** Of those, how many match a true thing. */
  right: number
}

export interface CalibrationBin {
  lo: number
  hi: number
  n: number
  right: number
  /** Mean strength of the claims in the bin. */
  mean: number
}

export interface ClaimCalibration {
  bins: CalibrationBin[]
  n: number
  brier: number | null
  ece: number | null
}

export interface ChangeCheck {
  /** Life changes read as `changed`. */
  readChanged: number
  /** Changed claims closed with `until` on the day said, not tombstoned. */
  closed: number
  of: number
  /** Claims that were true and got a `rejected` tombstone anyway. */
  wrongTombstones: number
  /** A closed claim written back as holding afterwards. */
  reDerived: number
}

export interface SelfImageSection {
  source: string
  correction: { wrong: number; shown: number }
  answers: { asked: number; answered: number; right: number }
  calibration: ClaimCalibration
  /** Your own forecasts (open loops of kind `expect`). */
  forecasts?: { scored: number; right: number; brier: number | null }
  claims?: Record<string, Recovery>
  loops?: Record<string, Recovery>
  /** Recall by the source a true claim shows in (told, calendar, block, spend). */
  bySource?: Record<string, Recovery>
  change?: ChangeCheck
  /** Dropped duties (forgotten) that "what am I forgetting" lists. */
  forgetting?: { truth: number; found: number }
  /** Loops still owed today that come back when their person or words show up (`lib/open-loops/cues.ts`). */
  cues?: { owed: number; cued: number }
  /** Found loops whose status (closed, open, dropped) matches how they really ended. */
  loopFates?: { found: number; right: number }
  /** Recall of true claims after the first n days, the onboarding curve. */
  curve?: { day: number; recall: number }[]
}

export const rate = (a: number, b: number): number | null => (b ? a / b : null)
export const recall = (r: Recovery) => rate(r.found, r.truth)
export const precision = (r: Recovery) => rate(r.right, r.shown)

export const emptyRecovery = (): Recovery => ({ truth: 0, found: 0, shown: 0, right: 0 })

export function addRecovery(into: Record<string, Recovery>, from: Record<string, Recovery>): Record<string, Recovery> {
  for (const [k, r] of Object.entries(from)) {
    const t = (into[k] ??= emptyRecovery())
    t.truth += r.truth
    t.found += r.found
    t.shown += r.shown
    t.right += r.right
  }
  return into
}

/** Total over every kind. */
export function totalRecovery(by: Record<string, Recovery>): Recovery {
  return Object.values(by).reduce((t, r) => ({ truth: t.truth + r.truth, found: t.found + r.found, shown: t.shown + r.shown, right: t.right + r.right }), emptyRecovery())
}

/** Strength against right / wrong, in tenths from 0.5 (claim strength never reads under 0.5 without counter-evidence). */
export function claimCalibration(points: readonly { strength: number; right: boolean }[]): ClaimCalibration {
  const edges = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0001]
  const bins: CalibrationBin[] = edges.slice(0, -1).map((lo, i) => ({ lo, hi: Math.min(1, edges[i + 1]!), n: 0, right: 0, mean: 0 }))
  let sq = 0
  for (const p of points) {
    const bin = bins.find((b) => p.strength >= b.lo && p.strength < (b.hi === 1 ? 1.0001 : b.hi))!
    bin.n += 1
    bin.mean += p.strength
    if (p.right) bin.right += 1
    sq += Math.pow(p.strength - (p.right ? 1 : 0), 2)
  }
  for (const b of bins) if (b.n) b.mean /= b.n
  const n = points.length
  const ece = n ? bins.reduce((s, b) => s + (b.n ? (b.n / n) * Math.abs(b.mean - b.right / b.n) : 0), 0) : null
  return { bins: bins.filter((b) => b.n), n, brier: n ? sq / n : null, ece }
}

/**
 * Correction rate and calibration from a person's own vault. Right: a claim you held (a told claim, or a proposed one
 * you tapped Right). Wrong: a tombstone made by your correction. Proposed claims nobody tapped are not scored.
 */
export function selfImageFromVault(items: readonly ClaimItemLike[], now: Date): SelfImageSection {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  const claims = items.map(readClaim).filter((c): c is NonNullable<typeof c> => !!c && !c.correction)
  const wrong = claims.filter((c) => c.status === "rejected" && c.by === "corrected")
  const shown = claims.filter((c) => claimHolds(c, today) || wrong.includes(c))
  const scored = claims.filter((c) => c.by !== "told" && (wrong.includes(c) || (c.status === "held" && claimHolds(c, today))))
  return {
    source: "vault",
    correction: { wrong: wrong.length, shown: shown.length },
    answers: { asked: 0, answered: 0, right: 0 },
    calibration: claimCalibration(scored.map((c) => ({ strength: claimStrength(c, now), right: c.status === "held" }))),
  }
}

const pct = (v: number | null) => (v === null ? "  –  " : `${String(Math.round(v * 100)).padStart(3)}%`)
const frac = (a: number, b: number) => `${a}/${b}`.padStart(6)

function recoveryTable(title: string, by: Record<string, Recovery>): string[] {
  const out = [`${title.padEnd(12)}  truth  found  recall   shown  right  precision`]
  const rows = Object.entries(by).sort((a, b) => a[0].localeCompare(b[0]))
  for (const [k, r] of [...rows, ["all", totalRecovery(by)] as const]) {
    out.push(`${k.padEnd(12)}  ${String(r.truth).padStart(5)}  ${String(r.found).padStart(5)}  ${pct(recall(r))}   ${String(r.shown).padStart(5)}  ${String(r.right).padStart(5)}  ${pct(precision(r))}`)
  }
  return out
}

/** The section as plain lines, for the scorecard and `npm run selfimage:synthetic`. */
export function formatSelfImageSection(s: SelfImageSection): string {
  const out: string[] = [`Self-image · ${s.source}`]
  out.push(`correction rate   ${pct(rate(s.correction.wrong, s.correction.shown))}  (${s.correction.wrong} Wrong of ${s.correction.shown} shown)`)
  if (s.answers.asked) out.push(`answer rate       ${pct(rate(s.answers.answered, s.answers.asked))}  (${s.answers.answered} of ${s.answers.asked} answered from evidence, ${s.answers.right} right)`)
  const c = s.calibration
  out.push(`calibration       Brier ${c.brier === null ? "–" : c.brier.toFixed(3)} · ECE ${c.ece === null ? "–" : c.ece.toFixed(3)} · ${c.n} claims scored`)
  for (const b of c.bins) out.push(`  strength ${b.lo.toFixed(1)}–${b.hi.toFixed(1)}  ${frac(b.right, b.n)} right ${pct(b.right / b.n)}  (mean strength ${b.mean.toFixed(2)})`)
  if (s.forecasts) out.push(`forecasts         ${s.forecasts.right}/${s.forecasts.scored} right · Brier ${s.forecasts.brier === null ? "–" : s.forecasts.brier.toFixed(3)}`)
  if (s.change) {
    const ch = s.change
    out.push(`life change       read as changed ${ch.readChanged}/${ch.of} · closed with until ${ch.closed}/${ch.of} · wrong tombstones ${ch.wrongTombstones} · written back ${ch.reDerived}`)
  }
  if (s.forgetting) out.push(`forgetting        ${s.forgetting.found}/${s.forgetting.truth} dropped duties listed`)
  if (s.loopFates) out.push(`loop ends         ${s.loopFates.right}/${s.loopFates.found} found loops ended as they really did`)
  if (s.cues) out.push(`cues              ${s.cues.cued}/${s.cues.owed} owed loops come back on their cue`)
  if (s.curve?.length) out.push(`recall by day     ${s.curve.map((p) => `day ${p.day} ${pct(p.recall).trim()}`).join(" · ")}`)
  if (s.claims) out.push("", ...recoveryTable("claim kind", s.claims))
  if (s.bySource) out.push("", ...recoveryTable("shows in", s.bySource))
  if (s.loops) out.push("", ...recoveryTable("loop kind", s.loops))
  return out.join("\n")
}
