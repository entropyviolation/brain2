/**
 * lib/modas/activation/combine.ts — The combiner: votes on one moda into one score (pure, swappable)
 *
 * M5. Three steps, here and nowhere else, so the combiner can be swapped for a learned one later (§31):
 * 1. Each excite term is `weight x strength x specificity`, with `specificity = 1 - min(1, firedRate / baseRateCap)`.
 *    A sensor that fires on every row says nothing.
 * 2. Within a family, take the max: correlated sensors do not stack. A sensor with no family is its own family.
 * 3. Noisy-OR across families, then inhibitors:
 *    `score = (1 - product(1 - term_f)) x product(1 - w_k x s_k)`.
 */
import type { FamilyTerm, FiredVote, ModaScore } from "./types"

export function specificity(firedRate: number, baseRateCap: number): number {
  if (!(baseRateCap > 0)) return 1
  const r = Number.isFinite(firedRate) ? Math.max(0, firedRate) : 0
  return 1 - Math.min(1, r / baseRateCap)
}

const r3 = (n: number): string => (Math.round(n * 1000) / 1000).toString()

export type VoteInput = Omit<FiredVote, "specificity" | "term">

/** Fill `specificity` and `term` on raw votes. */
export function termsOf(votes: readonly VoteInput[], baseRateCap: number): FiredVote[] {
  return votes.map((v) => {
    const spec = v.polarity === "inhibit" ? 1 : specificity(v.firedRate, baseRateCap)
    return { ...v, specificity: spec, term: v.weight * v.strength * spec }
  })
}

/** One moda's score from its votes. */
export function combine(modaId: string, votes: readonly FiredVote[]): ModaScore {
  const byFamily = new Map<string, FamilyTerm>()
  const inhibitors: FiredVote[] = []
  for (const v of votes) {
    if (v.polarity === "inhibit") {
      inhibitors.push(v)
      continue
    }
    const family = v.family || `sensor:${v.sensorId}`
    const was = byFamily.get(family)
    if (!was) byFamily.set(family, { family, term: v.term, sensorId: v.sensorId, members: [v.sensorId] })
    else {
      was.members.push(v.sensorId)
      if (v.term > was.term) ((was.term = v.term), (was.sensorId = v.sensorId))
    }
  }
  const families = [...byFamily.values()].sort((a, b) => b.term - a.term || a.family.localeCompare(b.family))
  const excite = 1 - families.reduce((p, f) => p * (1 - f.term), 1)
  const damp = inhibitors.reduce((p, v) => p * (1 - v.term), 1)
  const score = excite * damp
  const ex = families.length ? `1 - ${families.map((f) => `(1 - ${r3(f.term)})`).join(" x ")}` : "0"
  const inh = inhibitors.length ? ` x ${inhibitors.map((v) => `(1 - ${r3(v.term)})`).join(" x ")}` : ""
  return { modaId, excite, damp, score, families, inhibitors, votes: [...votes], line: `score = (${ex})${inh} = ${r3(score)}` }
}
