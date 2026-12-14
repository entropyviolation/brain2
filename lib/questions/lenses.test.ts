import { beforeEach, describe, expect, it } from "vitest"
import { planScores, useQuestionLensStore, type AnswerVerdict, type KeptAnswer } from "./lenses"

const NOW = new Date("2026-12-14T15:00:00")
const kept = (id: string, over: Partial<KeptAnswer> = {}): KeptAnswer => ({ id, question: "Gift for me?", plan: "predictor=gift", at: NOW.toISOString(), claimIds: [], evidence: [], empty: false, ...over })
const store = () => useQuestionLensStore.getState()

beforeEach(() => {
  useQuestionLensStore.setState({ recent: [], lenses: [], verdicts: [], misses: [], rerunOn: "" })
})

describe("recent answers", () => {
  it("keeps the newest first, one per id, at most 30", () => {
    for (let i = 0; i < 32; i++) store().keep(kept(`q-${i}`))
    store().keep(kept("q-31", { question: "again" }))
    expect(store().recent).toHaveLength(30)
    expect(store().recent[0]).toMatchObject({ id: "q-31", question: "again" })
    expect(store().recent.filter((r) => r.id === "q-31")).toHaveLength(1)
  })
})

describe("pin and unpin", () => {
  it("pins a kept answer once per question and plan", () => {
    store().keep(kept("q-a"))
    store().keep(kept("q-b", { question: "GIFT FOR ME?" }))
    const lens = store().pin("q-a", NOW)
    expect(lens).toMatchObject({ question: "Gift for me?", plan: "predictor=gift", pinnedAt: NOW.toISOString() })
    expect(store().pin("q-b", new Date(NOW.getTime() + 1000))).toEqual(lens)
    expect(store().lenses).toHaveLength(1)
    store().unpin(lens!.id)
    expect(store().lenses).toEqual([])
  })

  it("is null for an answer no longer kept", () => {
    expect(store().pin("q-gone", NOW)).toBeNull()
  })

  it("keeps the latest nightly run on the lens", () => {
    store().keep(kept("q-a"))
    const lens = store().pin("q-a", NOW)!
    store().setRun(lens.id, "2026-12-14", "text", 3)
    store().setRerunOn("2026-12-14")
    expect(store().lenses[0]).toMatchObject({ ranOn: "2026-12-14", lastText: "text", lastCount: 3 })
    expect(store().rerunOn).toBe("2026-12-14")
  })
})

describe("verdicts and misses", () => {
  it("keeps one verdict per answer, the last one", () => {
    store().keep(kept("q-a"))
    store().judge("q-a", "right", NOW)
    store().judge("q-a", "wrong", NOW)
    expect(store().verdicts).toEqual([{ answerId: "q-a", question: "Gift for me?", plan: "predictor=gift", verdict: "wrong", at: NOW.toISOString() }])
    expect(store().judge("q-gone", "right", NOW)).toBeNull()
  })

  it("keeps one miss per question, case aside", () => {
    store().miss({ question: "Who am I ignoring?", plan: "p1", at: "a", looked: [] })
    store().miss({ question: "who am i ignoring?", plan: "p2", at: "b", looked: ["0 people"] })
    expect(store().misses).toEqual([{ question: "who am i ignoring?", plan: "p2", at: "b", looked: ["0 people"] }])
  })
})

describe("planScores", () => {
  it("counts right of judged per plan, most judged first", () => {
    const v = (plan: string, verdict: "right" | "wrong"): AnswerVerdict => ({ answerId: "x", question: "q", plan, verdict, at: "" })
    expect(planScores([v("a", "right"), v("b", "wrong"), v("b", "right"), v("b", "wrong")])).toEqual([
      { plan: "b", right: 1, judged: 3 },
      { plan: "a", right: 1, judged: 1 },
    ])
    expect(planScores([])).toEqual([])
  })
})
