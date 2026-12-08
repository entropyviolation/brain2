/**
 * lib/swarm-lab/analyze.ts — Pure: draw swarms from a pool of samples and score them
 *
 * A pool holds every sample of one line. A swarm of N is N samples drawn from that pool without repeats (with
 * repeats once N passes the pool). Each size is drawn `draws` times with a seeded generator, so a curve has a
 * spread, and the same seed draws the same swarms again.
 */

import { isRight, setScore } from "@/lib/swarm-vote/bench"
import { survivors, tally, type TallyOptions } from "@/lib/swarm-vote/tally"
import type { Ballot } from "@/lib/swarm-vote/types"
import type { SwarmSample } from "./types"

export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface LinePool {
  key: string
  point: string
  line: string
  expected: string
  also?: string[]
  samples: SwarmSample[]
}

export const lineKey = (s: Pick<SwarmSample, "point" | "line">) => `${s.point}\u0000${s.line}`

/** Group samples by line. Errors stay in: a voter cut off by the token cap is a lost ballot in the app too. */
export function pools(samples: readonly SwarmSample[]): LinePool[] {
  const m = new Map<string, LinePool>()
  for (const s of samples) {
    const k = lineKey(s)
    const p = m.get(k) ?? { key: k, point: s.point, line: s.line, expected: s.expected, ...(s.also?.length ? { also: s.also } : {}), samples: [] }
    p.samples.push(s)
    m.set(k, p)
  }
  return [...m.values()]
}

const family = (model: string) => model.split(/[:\d]/)[0] || model

export function toBallots(samples: readonly SwarmSample[]): Ballot[] {
  return samples.filter((s) => !s.error).map((s, i) => ({ voter: { id: `${s.model}#${s.copy ?? i}`, family: family(s.model) }, ranking: s.ranking, ms: s.ms }))
}

export function draw<T>(xs: readonly T[], n: number, r: () => number): T[] {
  if (!xs.length) return []
  if (n >= xs.length) {
    const out = [...xs]
    while (out.length < n) out.push(xs[Math.floor(r() * xs.length)]!)
    return out
  }
  const a = [...xs]
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(r() * (a.length - i))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a.slice(0, n)
}

export type Rule = "borda" | "plurality"

export interface SwarmScore {
  winner: string | null
  /** The lanes at least half the drawn voters listed, for a point where several can be right. Winner first. */
  picked: string[]
  agreement: number
  verdict: "clear" | "split" | "empty"
  /** Share of drawn voters that gave no usable ballot (cut off, bad JSON, nothing on the list). */
  lost: number
}

export function scoreSwarm(drawn: readonly SwarmSample[], rule: Rule, opts: TallyOptions = {}): SwarmScore {
  const t = tally(toBallots(drawn), opts)
  const lost = drawn.length ? drawn.filter((s) => s.error || !s.ranking.length).length / drawn.length : 0
  let winner = t.standings[0]?.action ?? null
  if (rule === "plurality") {
    const firsts = new Map<string, number>()
    for (const s of drawn) if (!s.error && s.ranking[0]) firsts.set(s.ranking[0], (firsts.get(s.ranking[0]) ?? 0) + 1)
    winner = [...firsts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null
  }
  const picked = t.voters ? survivors(t, 0.5) : []
  return { winner, picked: winner && !picked.includes(winner) ? [winner, ...picked] : picked, agreement: t.agreement, verdict: t.verdict, lost }
}

export interface ScaleRow {
  n: number
  accuracy: number
  /** 10th and 90th percentile of accuracy over the draws. */
  lo: number
  hi: number
  clearRate: number
  rightWhenClear: number
  lost: number
  /** Share of swarms whose selected lanes were exactly the right set (`expected` plus `also`). Equals accuracy where no line has an `also`. */
  setMatch: number
  /** Mean share of the right lanes the selection held. */
  recall: number
}

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))]! : 0
}

export function scaling(ps: readonly LinePool[], sizes: readonly number[], o: { draws?: number; seed?: number; rule?: Rule; tally?: TallyOptions } = {}): ScaleRow[] {
  const { draws = 40, seed = 7, rule = "borda" } = o
  const r = rng(seed)
  return sizes.map((n) => {
    const accs: number[] = []
    let clear = 0
    let clearRight = 0
    let lost = 0
    let all = 0
    let exact = 0
    let recall = 0
    for (let d = 0; d < draws; d++) {
      let right = 0
      for (const p of ps) {
        const s = scoreSwarm(draw(p.samples, n, r), rule, o.tally)
        const ok = isRight(p, s.winner)
        if (ok) right++
        const sc = setScore(p, s.picked)
        if (sc.exact) exact++
        recall += sc.recall
        if (s.verdict === "clear") {
          clear++
          if (ok) clearRight++
        }
        lost += s.lost
        all++
      }
      accs.push(ps.length ? right / ps.length : 0)
    }
    return { n, accuracy: accs.reduce((a, b) => a + b, 0) / (accs.length || 1), lo: pct(accs, 0.1), hi: pct(accs, 0.9), clearRate: all ? clear / all : 0, rightWhenClear: clear ? clearRight / clear : 0, lost: all ? lost / all : 0, setMatch: all ? exact / all : 0, recall: all ? recall / all : 0 }
  })
}

export interface DrawnSwarm {
  key: string
  /** Which of the `draws` this was, from 0. */
  draw: number
  drawn: SwarmSample[]
  score: SwarmScore
  right: boolean
}

/**
 * The exact swarms `scaling` drew at size `n`, line by line. It walks the same seeded generator through every
 * smaller size first (a draw's use of the generator depends only on pool size and N), so the swarms shown here
 * are the ones behind the table's numbers.
 */
export function swarmsAt(ps: readonly LinePool[], sizes: readonly number[], n: number, o: { draws?: number; seed?: number; rule?: Rule; tally?: TallyOptions } = {}): DrawnSwarm[] {
  const { draws = 40, seed = 7, rule = "borda" } = o
  const r = rng(seed)
  const out: DrawnSwarm[] = []
  for (const size of sizes) {
    for (let d = 0; d < draws; d++)
      for (const p of ps) {
        const drawn = draw(p.samples, size, r)
        if (size !== n) continue
        const score = scoreSwarm(drawn, rule, o.tally)
        out.push({ key: p.key, draw: d, drawn, score, right: isRight(p, score.winner) })
      }
    if (size === n) break
  }
  return out
}

/** First-pick shares of one line's samples. A sample with no usable pick counts under `(none)`. */
export function shares(samples: readonly SwarmSample[]): Record<string, number> {
  const out: Record<string, number> = {}
  if (!samples.length) return out
  for (const s of samples) {
    const k = (!s.error && s.ranking[0]) || "(none)"
    out[k] = (out[k] ?? 0) + 1 / samples.length
  }
  return out
}

/** Total variation distance: half the summed gap between two share tables. 0 same, 1 disjoint. */
export function tv(a: Record<string, number>, b: Record<string, number>): number {
  let d = 0
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) d += Math.abs((a[k] ?? 0) - (b[k] ?? 0))
  return d / 2
}

export interface LineCompare {
  key: string
  point: string
  line: string
  expected: string
  swarm: Record<string, number>
  ref: Record<string, number>
  /** The swarm's share on the expected answer, and the reference model's. */
  swarmRight: number
  refRight: number
  tv: number
  swarmTop: string
  refTop: string
}

const top = (s: Record<string, number>) => Object.entries(s).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "(none)"

/** Line by line: the cheap swarm's vote shares against the reference model's sampled shares. */
export function compare(swarm: readonly LinePool[], ref: readonly LinePool[]): LineCompare[] {
  const refBy = new Map(ref.map((p) => [p.key, p]))
  const out: LineCompare[] = []
  for (const p of swarm) {
    const q = refBy.get(p.key)
    if (!q) continue
    const a = shares(p.samples)
    const b = shares(q.samples)
    out.push({ key: p.key, point: p.point, line: p.line, expected: p.expected, swarm: a, ref: b, swarmRight: a[p.expected] ?? 0, refRight: b[p.expected] ?? 0, tv: tv(a, b), swarmTop: top(a), refTop: top(b) })
  }
  return out
}

export interface CalBucket {
  from: number
  to: number
  count: number
  accuracy: number
}

/** How often a swarm of N is right at each level of agreement: does agreement mean "right"? */
export function calibration(ps: readonly LinePool[], n: number, o: { draws?: number; seed?: number; rule?: Rule; buckets?: number } = {}): CalBucket[] {
  const { draws = 40, seed = 11, rule = "borda", buckets = 5 } = o
  const r = rng(seed)
  const b = Array.from({ length: buckets }, (_, i) => ({ from: i / buckets, to: (i + 1) / buckets, count: 0, right: 0 }))
  for (let d = 0; d < draws; d++) {
    for (const p of ps) {
      const s = scoreSwarm(draw(p.samples, n, r), rule)
      const i = Math.min(buckets - 1, Math.floor(s.agreement * buckets))
      b[i]!.count++
      if (isRight(p, s.winner)) b[i]!.right++
    }
  }
  return b.map((x) => ({ from: x.from, to: x.to, count: x.count, accuracy: x.count ? x.right / x.count : 0 }))
}

export interface ModelHealth {
  model: string
  n: number
  right: number
  cut: number
  errors: number
  medianMs: number
  medianTokens: number
}

/** Per model: first-pick accuracy, how many answers the token cap cut, other errors, typical time. */
export function health(samples: readonly SwarmSample[]): ModelHealth[] {
  const by = new Map<string, SwarmSample[]>()
  for (const s of samples) by.set(s.model, [...(by.get(s.model) ?? []), s])
  return [...by.entries()].map(([model, xs]) => ({
    model,
    n: xs.length,
    right: xs.filter((s) => !s.error && isRight(s, s.ranking[0])).length / xs.length,
    cut: xs.filter((s) => s.done === "length").length / xs.length,
    errors: xs.filter((s) => s.error).length / xs.length,
    medianMs: pct(xs.map((s) => s.ms), 0.5),
    medianTokens: pct(xs.map((s) => s.tokensOut ?? 0), 0.5),
  }))
}
