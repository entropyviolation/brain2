import { describe, expect, it } from "vitest"
import { answerFor, gapAskText, isGapAsk, openGaps, spokenSeed, type OpenGap } from "./gap-ask"
import { runGapQuestions } from "./gaps"
import type { TimeEntry } from "@/lib/time-entries"

const e = (p: Partial<TimeEntry>): TimeEntry => ({ id: "e", date: "2026-11-03", scopeId: "activity", penId: "p", startMin: 0, endMin: 1, ...p }) as TimeEntry
const NOW = new Date(2026, 10, 5, 22, 0)

const waiting: OpenGap[] = [
  { id: "a", lane: "activity", text: "What were you doing Tuesday 12:00 pm–4:00 pm?", seed: "On Tuesday from 12:00 pm to 4:00 pm I " },
  { id: "b", lane: "location", text: "Where were you Tuesday 4:00 pm–6:00 pm?", seed: "On Tuesday from 4:00 pm to 6:00 pm I was at " },
]

describe("gap ask", () => {
  it("hears the ask me key", () => {
    expect(isGapAsk("ask me")).toBe(true)
    expect(isGapAsk("Ask me?")).toBe(true)
    expect(isGapAsk("ask me about tuesday")).toBe(false)
  })

  it("speaks coverage, and a food answer gets a clock", () => {
    const run = runGapQuestions([e({ startMin: 7 * 60, endMin: 23 * 60 })], NOW, ["2026-11-03"])
    expect(gapAskText(run)).toMatch(/^Activity 100%/)
    const food = openGaps(run).find((q) => q.lane === "food")!
    expect(food.seed).toMatch(/^On Tuesday from .+ I ate $/)
    expect(spokenSeed(run.questions.find((q) => q.lane === "location")!)).toMatch(/I was at $/)
    expect(gapAskText(runGapQuestions([], NOW, ["2026-11-07"]))).toMatch(/^No big gaps/)
  })

  it("joins a short reply to the first open question, and keeps a timed account", () => {
    expect(answerFor(waiting, "napped")).toEqual({ id: "a", account: "On Tuesday from 12:00 pm to 4:00 pm I napped" })
    expect(answerFor(waiting, "On Tuesday from 4:00 pm to 6:00 pm I was at the beach")).toEqual({
      id: "b",
      account: "On Tuesday from 4:00 pm to 6:00 pm I was at the beach",
    })
    expect(answerFor(waiting, "Friday I walked from 4 to 5")).toBeNull()
    expect(answerFor(waiting, waiting[0]!.seed)).toBeNull()
  })
})
