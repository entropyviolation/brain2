import { describe, expect, it } from "vitest"
import { looksLikeDoneTell, readFollowUp, readLastAsk, sittingMinutes, sittings } from "./last"

describe("readLastAsk", () => {
  it("reads the name", () => {
    expect(readLastAsk("when did I last work on brain2?")).toBe("brain2")
    expect(readLastAsk("when was the last time I worked on the Lighthouse Film project")).toBe("Lighthouse Film")
    expect(readLastAsk("when did I last go to Sprouts?")).toBeNull()
  })
})

describe("readFollowUp", () => {
  it("reads how long and what got done", () => {
    expect(readFollowUp("for how long?")).toBe("long")
    expect(readFollowUp("how many hours")).toBe("long")
    expect(readFollowUp("what did I get done?")).toBe("done")
    expect(readFollowUp("and what did i do")).toBe("done")
    expect(readFollowUp("what's the weather")).toBeNull()
  })
  it("tells a told answer from a new question", () => {
    expect(looksLikeDoneTell("finished the onboarding card and the scorecard")).toBe(true)
    expect(looksLikeDoneTell("what time is it?")).toBe(false)
  })
})

describe("sittings", () => {
  it("joins a day's blocks", () => {
    const s = sittings(
      [
        { date: "2026-12-12", startMin: 600, endMin: 660, title: "Cards" },
        { date: "2026-12-12", startMin: 670, endMin: 700, title: "Scorecard" },
        { date: "2026-12-12", startMin: 900, endMin: 930 },
        { date: "2026-12-11", startMin: 600, endMin: 700 },
      ],
      "2026-12-12",
    )
    expect(s).toEqual([
      { startMin: 600, endMin: 700, titles: ["Cards", "Scorecard"] },
      { startMin: 900, endMin: 930, titles: [] },
    ])
    expect(sittingMinutes(s)).toBe(130)
  })
})
