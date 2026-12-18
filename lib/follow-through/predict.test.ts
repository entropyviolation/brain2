import { describe, expect, it } from "vitest"
import type { Episode } from "@/lib/episodes/types"
import { FEATURE_NAMES, LOGIT_MODEL, MIN_FIT, baseRates, brierScore, featureRow, fitLogit, fitRegression, holdPredictions, likelyDisplacer, logitP, MIN_SCORED, pushBand, rungGate, saidInOneBreath, scorecard, scorePredictions, shownP, SHRINK, type Prediction } from "./predict"
import { emptyLedger, type Action, type Feeling, type Hedge, type Intention, type Ledger, type Step, type Verdict } from "./types"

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
    expect(held[0]!.pOnTime).toBeLessThan(held[0]!.pDone)
    expect(held[0]!.pOnTime).toBeGreaterThan(held[1]!.pOnTime!)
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
    expect(scored[0]).toMatchObject({ stepId: "a", outcome: 1, onTime: 0, pDone: held[0]!.pDone, pOnTime: held[0]!.pOnTime })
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
    expect(card.use).toBe("base")
    expect(card.gateMet).toBe(false)
  })
})

describe("rung 2", () => {
  it("counts a feature row as one class per column", () => {
    const l = emptyLedger()
    const early = new Date(2026, 11, 1, 9, 0)
    const hung = step("s0", "must", "open", "confirmed")
    hung.what = "call the bank"
    const missed = step("s1", "must", "dropped")
    missed.what = "call the bank"
    l.intentions.push(intention("old", early, [hung, missed]))
    const plan = intention("now", new Date(2026, 11, 16, 9, 30), [step("a", "must", "open", "proposed"), step("b", "maybe", "open", "proposed")])
    plan.steps[0] = { ...plan.steps[0]!, what: "call the bank", order: 0 }
    plan.steps[1] = { ...plan.steps[1]!, what: "water the plant", order: 1 }
    l.intentions.push(plan)
    l.feelings.push({ ...push("a", 2), excitement: 4, importance: 3 })
    const row = featureRow(l, plan, plan.steps[0]!)
    expect(Object.keys(row)).toEqual([...FEATURE_NAMES])
    expect(row.hedgeMust).toBe(1)
    expect(row.hedgeMaybe).toBe(0)
    expect(row.pull).toBe(1)
    expect(row.pullKnown).toBe(1)
    expect(row.push).toBeCloseTo(0.5)
    expect(row.pushKnown).toBe(1)
    expect(row.importance).toBeCloseTo(0.75)
    expect(row.words).toBeCloseTo(2 / 6)
    expect(row.repeats).toBeCloseTo(2 / 8)
    expect(row.pastKnown).toBe(1)
    expect(row.pastDone).toBe(0)
    expect(row.overdue).toBe(1)
    expect(row.stepCount).toBeCloseTo(2 / 12)
    expect(row.position).toBe(0)
    expect(row.morning).toBe(1)
    expect(row.hour).toBeCloseTo(9 / 23)
    expect(row.weekday).toBeCloseTo(3 / 6)
    expect(row.calendarKnown).toBe(0)
    expect(row.placeKnown).toBe(0)
    expect(row.beforeEightKnown).toBe(0)
    expect(row.sleepKnown).toBe(0)
    expect(row.episodeKnown).toBe(0)
    expect(row.inEpisode).toBe(0)
    expect(row.oneBreath).toBe(0)
    expect(fitRegression(l, NOW)).toBeNull()
    expect(MIN_FIT).toBeGreaterThan(l.intentions.flatMap((i) => i.steps).length)
  })

  it("fits a toy set that separates on one feature", () => {
    const X: number[][] = []
    const y: number[] = []
    for (let i = 0; i < 40; i++) {
      X.push([1, 0], [1, 1])
      y.push(0, 1)
    }
    const w = fitLogit(X, y, { lambda: 0.02, iters: 16 })
    expect(w).not.toBeNull()
    expect(w![1]).toBeGreaterThan(0)
    expect(logitP(w!, [1, 1])).toBeGreaterThan(0.8)
    expect(logitP(w!, [1, 0])).toBeLessThan(0.2)
  })

  it("scores rung 2 against rung 1 and a coin", () => {
    const outcomes = [1, 0, 1, 0]
    const rung2 = brierScore([0.9, 0.1, 0.9, 0.1], outcomes)
    const rung1 = brierScore([0.8, 0.8, 0.8, 0.8], outcomes)
    const coin = brierScore([0.5, 0.5, 0.5, 0.5], outcomes)
    expect(coin).toBeCloseTo(0.25)
    expect(rung2).toBeLessThan(coin)
    expect(rung2).toBeLessThan(rung1)
  })

  it("keeps rung 1 when rung 2 loses over 14 days", () => {
    const now = new Date(2026, 11, 16, 20, 0)
    const preds: Prediction[] = Array.from({ length: 14 }, (_, k) => {
      const when = new Date(2026, 11, 16 - k, 12, 0)
      return {
        stepId: `g${k}`,
        intentionId: "i",
        at: when.toISOString(),
        day: "2026-12-16",
        model: "base-v1",
        pDone: 0.9,
        pBase: 0.5,
        pRung2: 0.1,
        hedge: "must",
        push: "unknown",
        n: 40,
        shown: false,
        rung2: "logit-v1",
        outcome: 1,
        scoredAt: when.toISOString(),
      }
    })
    const card = scorecard(preds, "base-v1", now)
    expect(card.gateDays).toBe(14)
    expect(card.gateWhy).toBe("loses")
    expect(card.gateMet).toBe(false)
    expect(card.use).toBe("base")
    expect(shownP(preds[0]!, card.use)).toBe(0.9)
    expect(card.line).not.toMatch(/Regression/)
    const few = preds.slice(0, 3)
    const short = scorecard(few, "base-v1", now)
    expect(short.gateWhy).toBe("short")
    expect(short.use).toBe("base")
    expect(short.gateMet).toBe(false)
  })
})

describe("check-in and thought features", () => {
  const planAt = new Date(2026, 11, 16, 9, 30)

  function checkIn(at: Date, energy: 0 | 1 | 2 | 3 | 4, mood: 0 | 1 | 2 | 3 | 4, pull: 0 | 1 | 2 | 3 | 4, pushN: 0 | 1 | 2 | 3 | 4): Feeling {
    return { id: "c", at: at.toISOString(), day: "2026-12-16", phase: "after", energy, mood, excitement: pull, resistance: pushN, words: "", by: "asked", standing: "confirmed" }
  }

  function row(feelings: Feeling[] = [], thoughts: { at: string; cluster: number }[] = [], cues: Parameters<typeof featureRow>[4] = {}) {
    const l = emptyLedger()
    const plan = intention("now", planAt, [step("a", "must", "open", "proposed")])
    l.intentions.push(plan)
    l.feelings.push(...feelings)
    return featureRow(l, plan, plan.steps[0]!, thoughts, cues)
  }

  it("a check-in changes the feature row", () => {
    const bare = row()
    const withIt = row([checkIn(new Date(2026, 11, 16, 8, 0), 1, 2, 3, 4)])
    expect(withIt.checkEnergy).toBeCloseTo(0.25)
    expect(withIt.checkMood).toBeCloseTo(0.5)
    expect(withIt.checkPull).toBeCloseTo(0.75)
    expect(withIt.checkPush).toBe(1)
    expect(withIt.checkKnown).toBe(1)
    expect(withIt.checkEnergy).not.toBe(bare.checkEnergy)
  })

  it("a missing check-in stays absent", () => {
    const none = row()
    expect(none.checkKnown).toBe(0)
    expect(none.checkEnergy).toBe(0)
    expect(none.checkMood).toBe(0)
    expect(none.checkPull).toBe(0)
    expect(none.checkPush).toBe(0)
    const later = row([checkIn(new Date(2026, 11, 16, 18, 0), 4, 4, 4, 4)])
    expect(later.checkKnown).toBe(0)
    expect(later.checkEnergy).toBe(0)
    const beforeOnly = row([{ ...push("a", 3), excitement: 2 }])
    expect(beforeOnly.checkKnown).toBe(0)
    expect(beforeOnly.pullKnown).toBe(1)
    expect(none.thoughtKnown).toBe(0)
    expect(none.thoughtCluster).toBe(0)
  })

  it("uses the latest cluster before the plan, and keeps cluster 0 distinct from absent", () => {
    const zero = row([], [{ at: new Date(2026, 11, 16, 8, 0).toISOString(), cluster: 0 }])
    expect(zero.thoughtKnown).toBe(1)
    expect(zero.thoughtCluster).toBe(0)
    const marked = row([], [
      { at: new Date(2026, 11, 16, 7, 0).toISOString(), cluster: 1 },
      { at: new Date(2026, 11, 16, 8, 0).toISOString(), cluster: 7 },
      { at: new Date(2026, 11, 16, 12, 0).toISOString(), cluster: 3 },
    ])
    expect(marked.thoughtKnown).toBe(1)
    expect(marked.thoughtCluster).toBe(1)
  })
})

function episode(partial: Pick<Episode, "id" | "from" | "to"> & Partial<Episode>): Episode {
  return { days: 2, darkDays: 0, score: 2, peak: 2, marks: [], suggestedKind: "crunch", status: "proposed", ...partial }
}

describe("on time, displacer, and the day columns", () => {
  it("scores on time beside done, and names the usual displacer", () => {
    const l = emptyLedger()
    const early = new Date(2026, 11, 1, 9, 0)
    const lost = (id: string, by: string): Step => ({ ...step(id, "must", "displaced"), what: "call the bank", displacedBy: by })
    l.intentions.push(intention("old", early, [lost("s0", "ended up scrolling"), lost("s1", "scrolling again"), lost("s2", "tidying the desk")]))
    const plan = intention("now", new Date(2026, 11, 16, 9, 30), [step("a", "must", "open", "proposed")])
    plan.said = "gonna call the bank"
    plan.steps[0] = { ...plan.steps[0]!, what: "call the bank" }
    l.intentions.push(plan)
    expect(likelyDisplacer(l, plan, plan.steps[0]!)).toBe("scroll")
    expect(saidInOneBreath(plan)).toBe(true)
    const held = holdPredictions(l, new Set(), NOW)
    expect(held[0]!.likelyDisplacer).toBe("scroll")
    expect(held[0]!.pOnTime).toBeDefined()
    const steps = l.intentions[1]!.steps
    steps[0] = { ...steps[0]!, verdict: "done", standing: "confirmed" }
    const card = scorecard(scorePredictions(held, l, NOW))
    expect(card.brierOnTime).not.toBeNull()
    expect(card.line).toMatch(/On time Brier/)
    expect(card.onTimeBins.some((bin) => bin.n > 0)).toBe(true)
  })

  it("counts calendar, place, sleep, an early action, one breath, and the episode", () => {
    const l = emptyLedger()
    const plan = intention("now", new Date(2026, 11, 16, 9, 30), [step("a", "must", "open", "proposed"), step("b", "will", "open", "proposed")])
    plan.said = "gonna call the bank and then water the plant"
    plan.steps[0] = { ...plan.steps[0]!, what: "call the bank", order: 0 }
    plan.steps[1] = { ...plan.steps[1]!, what: "water the plant", order: 1 }
    const prior = intention("then", new Date(2026, 11, 15, 10, 0), [step("old", "must", "done")])
    prior.day = "2026-12-15"
    l.intentions.push(prior, plan)
    const early: Action = { id: "act", day: "2026-12-16", at: new Date(2026, 11, 16, 7, 15).toISOString(), what: "stretch", kind: "activity", said: "stretch", source: "tracking", asked: [] }
    l.actions.push(early)
    const crunch = episode({ id: "ep:2026-12-14", from: "2026-12-14", to: "2026-12-16", name: "Finals week" })
    const row = featureRow(l, plan, plan.steps[0]!, [], {
      calendar: { minutes: { "2026-12-16": 240 } },
      places: [
        { day: "2026-12-15", startMin: 9 * 60, endMin: 17 * 60, name: "Studio" },
        { day: "2026-12-16", startMin: 9 * 60, endMin: 12 * 60, name: "Library" },
      ],
      sleepMin: { "2026-12-16": 240 },
      episode: { episodes: [crunch], lastLooked: "2026-12-16" },
    })
    expect(row.calendarLoad).toBeCloseTo(0.5)
    expect(row.calendarKnown).toBe(1)
    expect(row.place).toBe(1)
    expect(row.placeKnown).toBe(1)
    expect(row.beforeEight).toBe(1)
    expect(row.beforeEightKnown).toBe(1)
    expect(row.sleep).toBeCloseTo(0.5)
    expect(row.sleepKnown).toBe(1)
    expect(row.oneBreath).toBe(1)
    expect(row.inEpisode).toBe(1)
    expect(row.episodeKnown).toBe(1)
    expect(row.seasonKnown).toBe(1)
    expect(row.seasonDone).toBe(1)
    expect(LOGIT_MODEL).toBe("logit-v3")
  })

  it("uses a repeated name for the season, and a switched-off episode stays unknown", () => {
    const l = emptyLedger()
    const pastA = intention("a", new Date(2026, 10, 2, 9, 0), [step("a1", "must", "dropped")])
    pastA.day = "2026-11-02"
    const pastB = intention("b", new Date(2026, 10, 10, 9, 0), [step("b1", "must", "dropped")])
    pastB.day = "2026-11-10"
    const other = intention("c", new Date(2026, 10, 20, 9, 0), [step("c1", "must", "done")])
    other.day = "2026-11-20"
    const plan = intention("now", new Date(2026, 11, 16, 9, 30), [step("n", "must", "open", "proposed")])
    l.intentions.push(pastA, pastB, other, plan)
    const named = [
      episode({ id: "ep:1", from: "2026-11-01", to: "2026-11-03", name: "Finals week", status: "named" }),
      episode({ id: "ep:2", from: "2026-11-09", to: "2026-11-11", name: "Finals week", status: "named" }),
      episode({ id: "ep:3", from: "2026-11-19", to: "2026-11-21", name: "Other crunch", status: "named", kind: "crunch" }),
      episode({ id: "ep:4", from: "2026-12-14", to: "2026-12-16", name: "Finals week", status: "named" }),
    ]
    const row = featureRow(l, plan, plan.steps[0]!, [], { episode: { episodes: named, lastLooked: "2026-12-16" } })
    expect(row.seasonDone).toBe(0)
    expect(row.seasonKnown).toBe(1)
    expect(featureRow(l, plan, plan.steps[0]!).episodeKnown).toBe(0)
  })

  it("keeps rung 2 behind the 14-day gate", () => {
    const now = new Date(2026, 11, 16, 20, 0)
    const preds: Prediction[] = Array.from({ length: 14 }, (_, k) => {
      const when = new Date(2026, 11, 16 - k, 12, 0)
      return {
        stepId: `g${k}`,
        intentionId: "i",
        at: when.toISOString(),
        day: "2026-12-16",
        model: "base-v1",
        pDone: 0.2,
        pOnTime: 0.2,
        pBase: 0.5,
        pOnTimeBase: 0.4,
        pRung2: 0.9,
        hedge: "must" as const,
        push: "unknown" as const,
        n: 40,
        shown: false,
        rung2: LOGIT_MODEL,
        outcome: 0 as const,
        onTime: 0 as const,
        scoredAt: when.toISOString(),
      }
    })
    expect(rungGate(preds, now).use).toBe("base")
    expect(shownP(preds[0]!, "base")).toBe(0.2)
    expect(scorecard(preds, "base-v1", now).line).not.toMatch(/Regression rung is in use/)
  })
})
