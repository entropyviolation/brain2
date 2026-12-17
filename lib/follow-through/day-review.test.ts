import { describe, expect, it } from "vitest"
import { dayReview, type DayReviewInput } from "./day-review"
import type { Prediction } from "./predict"

const DAY = "2026-12-16"

function pred(stepId: string, pDone: number, extra: Partial<Prediction> = {}): Prediction {
  return {
    stepId,
    intentionId: "i",
    at: "2026-12-16T16:00:00.000Z",
    day: DAY,
    model: "base-v1",
    pDone,
    pBase: 0.5,
    hedge: "must",
    push: "unknown",
    n: 4,
    shown: false,
    ...extra,
  }
}

function review(partial: Partial<DayReviewInput> & Pick<DayReviewInput, "steps" | "predictions">): string {
  return dayReview({ day: DAY, offers: [], cues: [], ...partial })
}

describe("day review", () => {
  it("lists a held guess, skips a step with none, and leaves an open step still open", () => {
    const text = review({
      steps: [
        { id: "a", order: 0, what: "write the note", verdict: "done" },
        { id: "b", order: 1, what: "open the file", verdict: "open" },
        { id: "c", order: 2, what: "walk", verdict: "dropped" },
      ],
      predictions: [
        pred("a", 0.7, { pRung2: 0.1 }),
        pred("b", 0.4, { outcome: 1 }),
        pred("c", 0.9, { day: "2026-12-15" }),
      ],
    })
    expect(text).toBe(
      [
        "Predicted against happened:",
        "  1. write the note — said 70%, happened done",
        "  2. open the file — said 40%, happened still open",
      ].join("\n"),
    )
    expect(text).not.toContain("walk")
    expect(text).not.toContain("90%")
    expect(text).not.toContain("10%")
    expect(text).not.toMatch(/\b(hit|miss)\b/)
  })

  it("names today's nudges as settled or waiting", () => {
    const text = review({
      steps: [],
      predictions: [],
      offers: [
        { strategyId: "two-minutes", day: DAY, settled: true },
        { strategyId: "when-then", day: DAY, settled: false },
        { strategyId: "just-open", day: "2026-12-15", settled: true },
        { strategyId: "not-a-strategy", day: DAY, settled: true },
      ],
    })
    expect(text).toBe("Nudges: Two-minute start, settled; When, then, waiting.")
    expect(text).not.toMatch(/\b(started|done)\b/)
  })

  it("counts today's thought weather, and omits a day with none", () => {
    const at = (day: number, h: number) => new Date(2026, 11, day, h).toISOString()
    const names = { 0: "planning out loud", 1: "should spiral", 2: "old worry" }
    const text = review({
      steps: [],
      predictions: [],
      names,
      cues: [
        { at: at(16, 8), cluster: 0 },
        { at: at(16, 9), cluster: 0 },
        { at: at(16, 10), cluster: 0 },
        { at: at(16, 11), cluster: 0 },
        { at: at(16, 12), cluster: 1 },
        { at: at(15, 12), cluster: 2 },
      ],
    })
    expect(text).toBe("Thought weather: planning out loud 4, should spiral 1.")
    const empty = review({
      steps: [],
      predictions: [],
      names,
      cues: [{ at: at(15, 12), cluster: 0 }],
    })
    expect(empty).toBe("")
    expect(empty).not.toContain("Thought weather")
  })
})
