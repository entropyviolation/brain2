import { describe, expect, it } from "vitest"
import { calibration, compare, draw, health, pools, rng, scaling, shares, swarmsAt, tv } from "./analyze"
import { jobsOf, planWarnings, tempOf } from "./plan"
import { crowdCurve, majority } from "./theory"
import type { SwarmSample } from "./types"

const s = (line: string, expected: string, pick: string, extra: Partial<SwarmSample> = {}): SwarmSample => ({
  model: "tiny:1b", point: "p", line, expected, temperature: 0.8, maxTokens: 400, variant: "0", ranking: pick ? [pick] : [], ms: 10, ...extra,
})

describe("theory", () => {
  it("majority of independent voters", () => {
    expect(majority(0.6, 1)).toBeCloseTo(0.6)
    expect(majority(0.6, 3)).toBeCloseTo(0.648)
    expect(majority(0.6, 2)).toBeCloseTo(0.6) // tie is a coin flip
    expect(majority(0.6, 101)).toBeGreaterThan(0.97)
    expect(majority(0.4, 101)).toBeLessThan(0.03)
  })
  it("crowd accuracy rises to the share of easy items, not to 1", () => {
    const c = crowdCurve({ mean: 0.65, spread: 1.5, shared: 0, items: 400, seed: 1 }, [1, 5, 51, 501])
    expect(c.rows[0]!.accuracy).toBeCloseTo(c.single, 5)
    expect(c.rows[3]!.accuracy).toBeLessThan(1)
    expect(Math.abs(c.rows[3]!.accuracy - c.ceiling)).toBeLessThan(0.03)
  })
  it("a shared shock caps the gain", () => {
    const free = crowdCurve({ mean: 0.7, spread: 0, shared: 0, items: 10, seed: 1 }, [51]).rows[0]!.accuracy
    const tied = crowdCurve({ mean: 0.7, spread: 0, shared: 0.8, items: 10, seed: 1 }, [51]).rows[0]!.accuracy
    expect(free).toBeGreaterThan(0.99)
    expect(tied).toBeLessThan(0.8)
  })
})

describe("analyze", () => {
  const pool = [
    ...Array.from({ length: 10 }, (_, i) => s("easy", "a", i < 8 ? "a" : "b")),
    ...Array.from({ length: 10 }, (_, i) => s("hard", "a", i < 3 ? "a" : "b")),
  ]
  it("draws without repeats up to the pool, with repeats past it", () => {
    const r = rng(1)
    expect(new Set(draw([1, 2, 3, 4], 4, r)).size).toBe(4)
    expect(draw([1, 2], 5, r)).toHaveLength(5)
  })
  it("large swarms go to the majority answer of each line", () => {
    const rows = scaling(pools(pool), [1, 51], { draws: 30, rule: "plurality" })
    expect(rows[0]!.accuracy).toBeGreaterThan(0.4)
    expect(rows[1]!.accuracy).toBeCloseTo(0.5, 1) // easy right, hard wrong
  })
  it("same seed, same result", () => {
    expect(scaling(pools(pool), [5], { seed: 3 })).toEqual(scaling(pools(pool), [5], { seed: 3 }))
  })
  it("shares, tv and compare", () => {
    const sh = shares(pool.slice(0, 10))
    expect(sh.a).toBeCloseTo(0.8)
    expect(sh.b).toBeCloseTo(0.2)
    expect(tv({ a: 1 }, { b: 1 })).toBe(1)
    const ref = [s("easy", "a", "a"), s("hard", "a", "a")]
    const c = compare(pools(pool), pools(ref))
    expect(c.find((x) => x.line === "hard")).toMatchObject({ swarmTop: "b", refTop: "a", refRight: 1 })
  })
  it("a cut-off ballot is lost, and health counts it", () => {
    const xs = [s("x", "a", "", { error: "cut off by the token cap", done: "length" }), s("x", "a", "a")]
    expect(health(xs)[0]).toMatchObject({ cut: 0.5, errors: 0.5, right: 0.5 })
    expect(scaling(pools(xs), [2], { draws: 5 })[0]!.lost).toBeCloseTo(0.5)
  })
  it("calibration buckets add up to every drawn swarm", () => {
    const b = calibration(pools(pool), 5, { draws: 10 })
    expect(b.reduce((a, x) => a + x.count, 0)).toBe(20)
  })
})

describe("plan", () => {
  it("one job per copy per line per group, copies interleaved", () => {
    const jobs = jobsOf({ points: ["same-person"], groups: [{ model: "m", copies: 3, temperature: 0.8, maxTokens: 400, variant: 0 }], numCtx: 4096, concurrency: 1, lines: { "same-person": [0, 1] } })
    expect(jobs).toHaveLength(6)
    expect(jobs.map((j) => j.copy)).toEqual([0, 0, 1, 1, 2, 2])
  })
  it("warns on copies at temperature 0 and on a short token cap", () => {
    const w = planWarnings({ points: [], groups: [{ model: "m", copies: 5, temperature: 0, maxTokens: 120, variant: 0 }], numCtx: 4096, concurrency: 1 })
    expect(w).toHaveLength(2)
  })
})

describe("swarmsAt", () => {
  it("shows the very swarms behind a scaling row", () => {
    const xs: SwarmSample[] = []
    for (let l = 0; l < 6; l++) for (let k = 0; k < 9; k++) xs.push(s(`line ${l}`, "a", (k + l) % 3 ? "a" : "b", { copy: k }))
    const ps = pools(xs)
    const sizes = [1, 3, 5]
    const rows = scaling(ps, sizes, { draws: 12, seed: 5 })
    for (const n of sizes) {
      const sw = swarmsAt(ps, sizes, n, { draws: 12, seed: 5 })
      expect(sw.length).toBe(12 * ps.length)
      expect(sw.every((x) => x.drawn.length === n)).toBe(true)
      expect(sw.filter((x) => x.right).length / sw.length).toBeCloseTo(rows.find((r) => r.n === n)!.accuracy, 10)
    }
  })
})

describe("temperature spread", () => {
  const g = { temperature: 0.8, copies: 5, tempSpread: 0.4 }
  it("spreads copies evenly over temperature ± spread, kept in 0 to 2", () => {
    expect([0, 1, 2, 3, 4].map((i) => tempOf(g, i))).toEqual([0.4, 0.6, 0.8, 1, 1.2])
    expect(tempOf({ temperature: 0.2, copies: 3, tempSpread: 0.5 }, 0)).toBe(0)
    expect(tempOf({ temperature: 0.8, copies: 5 }, 3)).toBe(0.8)
    expect(tempOf({ ...g, copies: 1 }, 0)).toBe(0.8)
  })
  it("jobs carry the copy's temperature", () => {
    const jobs = jobsOf({ points: ["bim-lane"], groups: [{ model: "m", maxTokens: 400, variant: 0, ...g }], numCtx: 4096, concurrency: 1, lines: { "bim-lane": [0] } })
    expect(jobs.map((j) => j.temperature)).toEqual([0.4, 0.6, 0.8, 1, 1.2])
  })
})
