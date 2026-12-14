import { describe, expect, it } from "vitest"
import type { OpenLoop } from "@/lib/open-loops/loops"
import { findDay } from "./bim-tell"
import { cueBody, errandWords, gatherErrand, loopOfCue, saidDay } from "./loop-reply-read"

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
