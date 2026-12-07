/**
 * lib/swarm-lab/theory.ts — Pure: what a crowd of voters does, with no model at all
 *
 * Each item has its own chance p that one voter gets it right (some lines are easy, some are hard). p is drawn
 * logit-normal around `mean` with spread `spread`. Voters are independent given the item, so a majority of N is
 * right with the binomial chance below. As N grows, accuracy goes to the share of items with p > 1/2, not to 1:
 * on items where the typical voter is wrong, more voters make the crowd surely wrong (Chen et al. 2024).
 * `shared` adds a common shock: with that chance a whole swarm copies one voter (same model, same prompt).
 */

import { rng } from "./analyze"

/** Chance a majority of n independent binary voters, each right with p, is right. A tie is a coin flip. */
export function majority(p: number, n: number): number {
  let total = 0
  let c = 1 // n choose k, built up
  for (let k = 0; k <= n; k++) {
    if (k > 0) c = (c * (n - k + 1)) / k
    const pk = c * p ** k * (1 - p) ** (n - k)
    if (2 * k > n) total += pk
    else if (2 * k === n) total += pk / 2
  }
  return total
}

const logit = (p: number) => Math.log(p / (1 - p))
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

function normal(r: () => number): number {
  const u = Math.max(r(), 1e-12)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r())
}

export interface CrowdSpec {
  /** Typical voter accuracy, 0.05 to 0.95. */
  mean: number
  /** How much items differ in difficulty (logit scale). 0 means every item is the same. */
  spread: number
  /** Chance a swarm acts as one voter (copies at low temperature). 0 to 1. */
  shared: number
  items: number
  seed: number
}

export function itemsOf(s: CrowdSpec): number[] {
  const r = rng(s.seed)
  const m = logit(Math.min(0.99, Math.max(0.01, s.mean)))
  return Array.from({ length: s.items }, () => sigmoid(m + s.spread * normal(r)))
}

export interface CrowdRow {
  n: number
  accuracy: number
}

export function crowdCurve(s: CrowdSpec, sizes: readonly number[]): { rows: CrowdRow[]; ceiling: number; single: number; ps: number[] } {
  const ps = itemsOf(s)
  const avg = (f: (p: number) => number) => ps.reduce((a, p) => a + f(p), 0) / (ps.length || 1)
  const rows = sizes.map((n) => ({ n, accuracy: avg((p) => s.shared * p + (1 - s.shared) * majority(p, n)) }))
  const ceiling = avg((p) => s.shared * p + (1 - s.shared) * (p > 0.5 ? 1 : p === 0.5 ? 0.5 : 0))
  return { rows, ceiling, single: avg((p) => p), ps }
}
