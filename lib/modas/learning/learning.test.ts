import { describe, expect, it } from "vitest"
import { blameNeeded } from "./blame"
import { nextWeight, MAX_WEIGHT_STEP } from "./weights"
import { termsOf, combine } from "@/lib/modas/activation/combine"
import { EMPTY_COUNTS } from "@/lib/modas/sensors/counters"

const vote = (sensorId: string, weight: number, extra: Partial<Parameters<typeof termsOf>[0][number]> = {}) => ({
  sensorId, version: 1, title: sensorId, family: sensorId, polarity: "excite" as const, strength: 1, weight, firedRate: 0, ...extra,
})

describe("blameNeeded", () => {
  it("blames only the sensor the proposal needed", () => {
    const votes = termsOf([vote("strong", 0.9), vote("weak", 0.1)], 0.5)
    const b = blameNeeded("m", votes, 0.5)
    expect(b.find((x) => x.sensorId === "strong")).toMatchObject({ needed: true, share: 1 })
    expect(b.find((x) => x.sensorId === "weak")).toMatchObject({ needed: false, share: 0 })
  })
  it("shares equally when redundant sensors each suffice", () => {
    const votes = termsOf([vote("a", 0.7), vote("b", 0.7)], 0.5)
    expect(combine("m", votes).score).toBeGreaterThan(0.5)
    const b = blameNeeded("m", votes, 0.5)
    expect(b.every((x) => !x.needed && x.share === 0.5)).toBe(true)
  })
  it("never blames an inhibitor", () => {
    const votes = termsOf([vote("a", 0.9), vote("q", 0.3, { polarity: "inhibit" })], 0.5)
    expect(blameNeeded("m", votes, 0.5).map((x) => x.sensorId)).toEqual(["a"])
  })
  it("returns nothing with no excite votes", () => {
    expect(blameNeeded("m", [], 0.5)).toEqual([])
  })
})

describe("nextWeight", () => {
  const t = { weight: 0.8, a: 4, b: 1 }
  it("holds with too few trials", () => {
    expect(nextWeight(t, { ...EMPTY_COUNTS, hits: 2 })).toMatchObject({ weight: 0.8, held: "few-trials", moved: false })
  })
  it("moves at most the step cap a night", () => {
    const s = nextWeight(t, { ...EMPTY_COUNTS, misses: 30 })
    expect(s.target).toBeLessThan(0.2)
    expect(s.weight).toBeCloseTo(0.8 - MAX_WEIGHT_STEP, 6)
    expect(s.moved).toBe(true)
  })
  it("moves up on hits and stays within 0 to 1", () => {
    const s = nextWeight({ weight: 0.95, a: 2, b: 2 }, { ...EMPTY_COUNTS, hits: 40 })
    expect(s.weight).toBeLessThanOrEqual(1)
    expect(s.weight).toBeGreaterThan(0.95)
  })
  it("leaves a pinned weight alone", () => {
    expect(nextWeight(t, { ...EMPTY_COUNTS, misses: 30 }, { pinned: true })).toMatchObject({ weight: 0.8, held: "pinned" })
  })
})
