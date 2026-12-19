import { describe, expect, it } from "vitest"
import { askMeQuestions, feedbackIn, numberedParts, readAskAnswer } from "./answer"

// Demo fiction: shaped like the 2026-12-17 reply that became one Tracking log.
const ASKED = "1. What videos about Ada Lovelace's letter have been playing?\n2. When exactly did you read the letter?\n3. Do you want me to track the engine project separately?"
const REPLY =
  "1. just different people commenting on the letter lol. not sure that's the best question because you'd be able to get that direct from chrome history. 2. i already said this in an earlier chat, early wednesday morning. 3. no. and none of these were great questions"

describe("Ask me answers", () => {
  it("reads the questions of the line", () => {
    expect(askMeQuestions(ASKED)).toHaveLength(3)
    expect(askMeQuestions("Which day was it?")).toEqual(["Which day was it?"])
  })
  it("cuts the reply by its numbers, not numbers inside an answer", () => {
    const parts = numberedParts("1. about 3 days ago 2. yes", 2)
    expect(parts).toEqual([{ n: 1, text: "about 3 days ago" }, { n: 2, text: "yes" }])
  })
  it("cuts a spaced number mark too", () => {
    const parts = numberedParts("1 . Creating meta ads 2. I ordered underwear", 2)
    expect(parts).toEqual([{ n: 1, text: "Creating meta ads" }, { n: 2, text: "I ordered underwear" }])
  })
  it("pairs each answer with its question and keeps the critique", () => {
    const plan = readAskAnswer(ASKED, REPLY)!
    expect(plan.pairs.map((p) => p.answer.slice(0, 12))).toEqual(["just differe", "i already sa", "no. and none"])
    expect(plan.pairs[1]!.question).toContain("When exactly")
    expect(plan.feedback.join(" | ")).toMatch(/chrome history/)
    expect(plan.feedback.join(" | ")).toMatch(/already said/)
    expect(plan.feedback.join(" | ")).toMatch(/none of these were great questions/)
  })
  it("leaves a new errand after one question to the chat", () => {
    expect(readAskAnswer("Which day was it?", "need to buy milk")).toBeNull()
    expect(readAskAnswer(ASKED, "need to buy milk")).toBeNull()
  })
  it("finds no feedback in a plain answer", () => {
    expect(feedbackIn("early wednesday morning")).toEqual([])
  })
  it("leaves a pasted block out of an answer and keeps the relevant selection", () => {
    const asked = "1. What exactly do you mean by 'meta ads account'?\n2. Did you finish the Amazon order completely?"
    const reply = `1. Creating and setting up meta ads is the crucial next step. 2. I ordered underwear and brow bleach only, full order text: "Order Summary
Order placed December 18, 2026  Order # 112-0058037-6034676
Print
Ship to
subatomic particle
$14.99"`
    const plan = readAskAnswer(asked, reply)!
    expect(plan.quoted).toBe(true)
    expect(plan.pairs.map((p) => p.answer)).toEqual([
      "Creating and setting up meta ads is the crucial next step.",
      "I ordered underwear and brow bleach only",
    ])
    expect(plan.pairs[1]!.answer).not.toContain("Order placed")
    expect(plan.pairs[1]!.answer).not.toContain("$14.99")
    expect(plan.pairs[1]!.paste).toContain("Order placed December 18, 2026")
    expect(plan.pairs[1]!.paste).toContain("$14.99")
    expect(plan.pairs[0]!.paste).toBeUndefined()
  })
})
