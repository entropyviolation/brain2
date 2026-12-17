import { describe, expect, it } from "vitest"
import { baseRates, holdPredictions, MIN_SCORED, pushBand, scorecard, scorePredictions, SHRINK, type Prediction } from "./predict"
import { emptyLedger, type Feeling, type Hedge, type Intention, type Ledger, type Step, type Verdict } from "./types"

const NOW = new Date(2026, 11, 16, 12, 0)

function step(id: string, hedge: Hedge, verdict: Verdict, standing: Step["standing"] = "confirmed"): Step {
  return { id, intentionId: `i_${id}`, order: 0, what: id, hedge, verdict, standing, repeats: [], asked: [] }
}

function intention(id: string, at: Date, steps: Step[]): Intention {
  return { id, at: at.toISOString(), day: "2026-12-16", said: id, steps, source: "chat" }
}

function push(stepId: string, resistance: 0 | 1 | 2 | 3 | 4): Feeling {
  return { id: `f_${stepId}`, at: NOW.toISOString(), day: "2026-12-16", phase: "before", stepId, resistance, words: "", by: "asked", standing: "confirmed" }
}

const old = new Date(2026, 10, 1, 9, 0)

/** History: 6 `must` steps (4 done), 4 `maybe` steps (1 done). */
function history(): Ledger {
  const l = emptyLedger()
  const v: [Hedge, Verdict][] = [
    ["must", "done"], ["must", "late"], ["must", "done"], ["must", "done"], ["must", "dropped"], ["must", "displaced"],
    ["maybe", "done"], ["maybe", "dropped"], ["maybe", "dropped"], ["maybe", "displaced"],
  ]
  l.intentions.push(intention("old", old, v.map(([h, verdict], k) => step(`s${k}`, h, verdict))))
  return l
}

describe("base rates", () => {
  it("guesses 0.5 with no history", () => {
    const r = baseRates(emptyLedger())
    expect(r.n).toBe(0)
    expect(r.pDone("must", "unknown")).toBeCloseTo(0.5)
  })

  it("counts confirmed settled steps only, done and late as done", () => {
    const l = history()
    l.intentions[0]!.steps.push(step("open1", "must", "open"), step("prop", "must", "dropped", "proposed"))
    const r = baseRates(l)
    expect(r.n).toBe(10)
    expect(r.base).toBeCloseTo((5 + SHRINK * 0.5) / (10 + SHRINK))
  })

  it("shrinks a hedge toward the overall rate, and a push band toward its hedge", () => {
    const r = baseRates(history())
    const must = r.pDone("must", "unknown")
    const maybe = r.pDone("maybe", "unknown")
    expect(must).toBeGreaterThan(maybe)
    expect(must).toBeLessThan(4 / 6 + 0.01) // pulled from 4/6 toward the base
    expect(maybe).toBeGreaterThan(1 / 4) // pulled up from 1/4
  })

  it("reads the push band from the step's feeling", () => {
    expect(pushBand(undefined)).toBe("unknown")
    expect(pushBand(1)).toBe("low")
    expect(pushBand(2)).toBe("mid")
    expect(pushBand(4)).toBe("high")
    const l = history()
    l.feelings.push(push("s4", 4), push("s5", 4))
    const r = baseRates(l)
    expect(r.pDone("must", "high")).toBeLessThan(r.pDone("must", "unknown"))
  })
})

describe("holding", () => {
  it("holds a guess for fresh open steps only, once", () => {
    const l = history()
    l.intentions.push(intention("now", new Date(NOW.getTime() - 3600_000), [step("a", "must", "open", "proposed"), step("b", "maybe", "open", "proposed"), step("c", "must", "done")]))
    const held = holdPredictions(l, new Set(), NOW)
    expect(held.map((p) => p.stepId)).toEqual(["a", "b"])
    expect(held[0]).toMatchObject({ model: "base-v1", hedge: "must", push: "unknown", n: 11, shown: false })
    expect(held[0]!.pDone).toBeGreaterThan(held[1]!.pDone)
    expect(holdPredictions(l, new Set(["a", "b"]), NOW)).toEqual([])
  })

  it("does not hold old plans, which already know how they ended", () => {
    const l = history()
    l.intentions.push(intention("mined", new Date(NOW.getTime() - 3 * 86400_000), [step("m", "must", "open", "proposed")]))
    expect(holdPredictions(l, new Set(), NOW)).toEqual([])
  })
})

describe("scoring", () => {
  it("scores a held guess once its step is confirmed, and never twice", () => {
    const l = history()
    l.intentions.push(intention("now", new Date(NOW.getTime() - 3600_000), [step("a", "must", "open", "proposed"), step("b", "maybe", "open", "proposed")]))
    const held = holdPredictions(l, new Set(), NOW)
    expect(scorePredictions(held, l, NOW)).toEqual([])
    const steps = l.intentions[1]!.steps
    steps[0] = { ...steps[0]!, verdict: "late", standing: "confirmed" }
    steps[1] = { ...steps[1]!, verdict: "dropped", standing: "proposed" }
    const scored = scorePredictions(held, l, NOW)
    expect(scored).toHaveLength(1)
    expect(scored[0]).toMatchObject({ stepId: "a", outcome: 1, pDone: held[0]!.pDone })
    expect(scorePredictions(scored, l, NOW)).toEqual([])
  })

  it("says not enough yet below the minimum, then compares with the overall rate", () => {
    const p = (k: number, pDone: number, outcome?: 0 | 1): Prediction => ({ stepId: `p${k}`, intentionId: "i", at: "", day: "", model: "base-v1", pDone, pBase: 0.5, hedge: "must", push: "unknown", n: 10, shown: false, outcome })
    expect(scorecard([p(0, 0.7)]).line).toMatch(/none scored yet, 1 waiting/)
    expect(scorecard([p(0, 0.7, 1)]).ready).toBe(false)
    const sharp = Array.from({ length: MIN_SCORED }, (_, k) => (k % 2 ? p(k, 0.8, 1) : p(k, 0.2, 0)))
    const card = scorecard(sharp)
    expect(card.ready).toBe(true)
    expect(card.brier).toBeCloseTo(0.04)
    expect(card.brierBase).toBeCloseTo(0.25)
    expect(card.line).toMatch(/beat the overall rate/)
    expect(card.bins.find((b) => b.from === 0.8)).toMatchObject({ n: 5, said: 0.8, happened: 1 })
  })
})
