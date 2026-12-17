import { describe, expect, it } from "vitest"
import { CHAT_LANES, type LaneDef } from "@/lib/ingest/bim-lanes"
import { laneCards } from "./card"
import { earnedLine, laneTableLaws, outcomeLaw, unearned } from "./laws"

describe("lane table laws", () => {
  it("hold on today's lanes", () => {
    expect(laneTableLaws()).toEqual([])
  })
  it("catch a catch-all that is not last, a shared id and a lane that says nothing", () => {
    const bad: LaneDef[] = [
      { id: "ladder", cost: "code", does: "always answers" },
      { id: "keep", cost: "code", does: "" },
      { id: "keep", cost: "code", does: "keeps" },
    ]
    expect(laneTableLaws(bad).map((b) => b.law).sort()).toEqual(["catch-all-last", "catch-all-last", "says-what-it-does", "unique-ids"])
  })
})

describe("outcome law", () => {
  it("every line ends filed, asked or logged", () => {
    const breaks = outcomeLaw([
      { id: "a", observed: "log", reply: "Logged: coffee" },
      { id: "b", observed: "asked", status: "needs_clarify", reply: "Should I log that?" },
      { id: "c", observed: "declined", status: "ignored", reply: "That reads as a question, so I did not log it." },
      { id: "d", observed: "error", status: "error", reply: "timeout" },
      { id: "e", observed: "answer", reply: " " },
    ])
    expect(breaks.map((b) => b.at)).toEqual(["c", "d", "e"])
  })
})

describe("earned rungs", () => {
  it("a running Trusted or Code card with no case is unearned; one with a case is not", () => {
    const cards = laneCards([{ id: "x1", text: "", expected: "kitchen", chain: ["kitchen"], verdict: "right" }] as never, CHAT_LANES)
    const bare = unearned(cards)
    expect(bare.some((c) => c.id === "lane:kitchen")).toBe(false)
    expect(bare.some((c) => c.id === "lane:hello")).toBe(true)
    expect(earnedLine(cards)).toMatch(/^1 of \d+ Trusted and Code cards/)
  })
})
