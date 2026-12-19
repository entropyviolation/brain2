import { describe, expect, it } from "vitest"
import type { OpenLoop } from "@/lib/open-loops/loops"
import { findDay } from "./bim-tell"
import { cueBody, errandWords, gatherErrand, loopOfCue, readStillOn, saidDay } from "./loop-reply-read"

const NOW = new Date(2026, 11, 13, 23, 0)
const loop = (over: Partial<OpenLoop>): OpenLoop =>
  ({ id: "l1", key: "k", kind: "asked", what: "send the pay check stuff asap", with: "Ada Lovelace", status: "open", mentions: [], days: 1, hedge: "will", soon: false, age: 3, quiet: 3, closeBy: {} as OpenLoop["closeBy"], ...over }) as OpenLoop

describe("cue lines", () => {
  const cue = "Open loop: Ada Lovelace asked you to send the pay check stuff asap (3 days ago)."
  it("reads the body", () => {
    expect(cueBody(cue)).toBe("Ada Lovelace asked you to send the pay check stuff asap")
    expect(cueBody("Logged: a thing")).toBeNull()
  })
  it("finds the loop it names", () => {
    expect(loopOfCue(cue, [loop({}), loop({ id: "l2", what: "call the label" })])?.id).toBe("l1")
  })
})

describe("saidDay", () => {
  it("reads yesterday as noon of yesterday, no clock", () => {
    const d = saidDay("sent it yesterday", NOW, findDay)
    expect(d.iso).toBe("2026-12-12")
    expect(d.clock).toBe(false)
  })
  it("is now when no day is said", () => {
    expect(saidDay("done", NOW, findDay)).toMatchObject({ iso: "2026-12-13", clock: true })
  })
})

describe("gatherErrand", () => {
  it("joins split words", () => {
    expect(errandWords("pay check stuff")).toContain("paycheck")
  })
  it("gathers the errand's to-dos and leaves the person's other ones", () => {
    const todos = [
      { id: "a", title: "Paycheck documents" },
      { id: "b", title: "Ada documents help" },
      { id: "c", title: "Ada birthday gift" },
      { id: "d", title: "Water the plants" },
    ]
    expect(gatherErrand(loop({}), todos).map((t) => t.id)).toEqual(["a", "b"])
  })
  it("never joins on the person's name alone", () => {
    expect(gatherErrand(loop({}), [{ id: "c", title: "Ada birthday gift" }])).toEqual([])
  })
})

describe("gatherErrand on a wide loop (2026-12-17)", () => {
  it("never merges every to-do that shares a common word", () => {
    const wide = loop({ what: "stop bim chat from sending everything to inbox", with: undefined })
    const todos = [
      { id: "x", title: "stop bim chat sending everything to inbox" },
      ...Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, title: `bim chat idea ${i} for the inbox` })),
      { id: "t", title: "Trek day 1 plan" },
    ]
    expect(gatherErrand(wide, todos).map((t) => t.id)).toEqual(["x"])
  })
  it("joins nothing past five matches", () => {
    const wide = loop({ what: "fix the printer", with: undefined })
    const todos = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, title: `printer fix ${i}` }))
    expect(gatherErrand(wide, todos)).toEqual([])
  })
})

describe("readStillOn (2026-12-18)", () => {
  it("reads a reply that keeps the loop and names a day", () => {
    const said = "lol yes it is a very very open loop i plan to finish today i really hope. planning to add a bunch of stuff and also idk chess.com subscription for lessons?"
    expect(readStillOn(said, false)).toEqual({ day: "today" })
    expect(readStillOn("still need to, tomorrow for sure", false)).toEqual({ day: "tomorrow" })
    expect(readStillOn("yeah going to do it tonight", false)).toEqual({ day: "today" })
  })
  it("leaves done, and a reply with no day", () => {
    expect(readStillOn("yes did it today", true)).toBeNull()
    expect(readStillOn("lol yes it is a very open loop", false)).toBeNull()
    expect(readStillOn("Ada said it was fine today", false)).toBeNull()
  })
})
