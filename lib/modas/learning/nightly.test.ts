import { describe, expect, it } from "vitest"
import { planWeightSteps } from "./nightly"
import { counterKey, EMPTY_COUNTS } from "@/lib/modas/sensors/counters"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"

const sensor = (over: Partial<Sensor> = {}): Sensor => ({
  id: "s1", title: "S1", kind: "words", spec: "x", flags: "", family: "", polarity: "excite", layer: "feature", scope: [],
  by: "seed", status: "live", version: 1, createdOn: "2026-12-01", machine: false,
  targets: [{ modaId: "self", weight: 0.8, a: 4, b: 1 }], ...over,
})
const counts = (c: Partial<typeof EMPTY_COUNTS>, v = 1) => ({ [counterKey("s1", "self", v)]: { ...EMPTY_COUNTS, ...c } })

describe("planWeightSteps", () => {
  it("moves a weight by at most the cap and folds counts into the prior", () => {
    const r = planWeightSteps([sensor()], counts({ misses: 20 }), {})
    expect(r.plans).toHaveLength(1)
    const t = r.plans[0]!.targets[0]!
    expect(t.weight).toBeCloseTo(0.7, 6)
    expect(t).toMatchObject({ a: 4, b: 21 })
  })
  it("holds with too few trials", () => {
    const r = planWeightSteps([sensor()], counts({ misses: 2 }), {})
    expect(r.plans).toEqual([])
    expect(r.fewTrials).toBe(1)
  })
  it("leaves pinned, proposed and retired alone", () => {
    const c = counts({ misses: 20 })
    expect(planWeightSteps([sensor()], c, { "s1|self": true }).pinned).toBe(1)
    expect(planWeightSteps([sensor({ machine: true })], c, {}).looked).toBe(0)
    expect(planWeightSteps([sensor({ status: "retired" })], c, {}).looked).toBe(0)
  })
  it("reads counts at the current version only, so a second night does nothing new", () => {
    expect(planWeightSteps([sensor({ version: 2 })], counts({ misses: 20 }, 1), {}).plans).toEqual([])
  })
})
