import { describe, expect, it } from "vitest"
import { asksBeforeOrOwed } from "./bim-question-owner"

describe("before/owed questions the today lane must leave alone", () => {
  it.each([
    "what do i have to do before marilyn gets home",
    "how long do I have until marilyn gets home?",
    "how many minutes until marilyn gets back?",
    "who do i need to text back?",
    "who's waiting on a text",
    "do i owe anyone a reply",
  ])("%s", (text) => {
    expect(asksBeforeOrOwed(text)).toBe(true)
  })

  it.each([
    "what's the plan for today?",
    "today",
    "1 and 3",
    "what is there to do today",
    "what do i have to do today",
    "what's open near me rn",
    "who am i hanging out with tomorrow",
  ])("not %s", (text) => {
    expect(asksBeforeOrOwed(text)).toBe(false)
  })
})
