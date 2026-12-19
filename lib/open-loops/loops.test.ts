import { describe, expect, it } from "vitest"
import type { StreamRow } from "@/lib/stream/stream"
import { expectationIn } from "./kinds"
import { calibration, closeByOf, forgetting, intentionsIn, loopsAbout, puttingOff, readLoops } from "./loops"

const at = (day: string, h = 9) => {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d!, h).toISOString()
}
let n = 0
const said = (day: string, text: string, h = 9): StreamRow => ({ id: `c${++n}`, address: `message:bim:c${n}`, source: "chat", order: "said", day, at: at(day, h), text })
const done = (day: string, text: string): StreamRow => ({ id: `i${++n}`, address: `item:i${n}`, source: "item", order: "recorded", day, at: at(day, 15), text, kind: "done" })

describe("intentionsIn", () => {
  it("reads your own plans, step by step, with the hedge", () => {
    expect(intentionsIn("I should call the label. Then maybe redo the merch site").map((s) => [s.what, s.hedge])).toEqual([
      ["call the label", "must"],
      ["redo the merch site", "maybe"],
    ])
  })

  it("marks a plan tied to a clock time or to 'until' as same-day", () => {
    const [s] = intentionsIn("I'm gonna clean the kitchen until my usage limit resets at 6")
    expect(s?.soon).toBe(true)
    expect(intentionsIn("I need to call the label")[0]?.soon).toBe(false)
  })

  it("lets a same-day plan fade after a day", () => {
    const rows = [said("2026-12-07", "I'm gonna clean the kitchen until my usage limit resets at 6")]
    const loops = readLoops(rows, new Date(2026, 11, 18, 14))
    expect(loops.filter((l) => l.status === "open")).toEqual([])
  })

  it("leaves questions, other people's plans, and one-word moments alone", () => {
    expect(intentionsIn("should I call the label?")).toEqual([])
    expect(intentionsIn("Carl Jung will get home at 2pm")).toEqual([])
    expect(intentionsIn("gonna eat")).toEqual([])
  })

  it("drops a plan that was cut off before its noun", () => {
    expect(intentionsIn("I need to write out like a long")).toEqual([])
    expect(intentionsIn("I should write out like a long vision").map((s) => s.what)).toEqual(["write out like a long vision"])
  })

  it("reads what would close it from the verb", () => {
    expect(closeByOf("call the label")).toBe("contact")
    expect(closeByOf("buy a hoodie")).toBe("buy")
    expect(closeByOf("redo the merch site")).toBe("make")
  })
})

describe("readLoops", () => {
  const now = new Date(at("2026-12-13", 12))

  it("renews a loop said again, and closes it when a later row shows it done", () => {
    const loops = readLoops(
      [
        said("2026-12-01", "I need to call the label"),
        said("2026-12-05", "ugh I still have to call the label"),
        said("2026-12-10", "called the label finally, they said yes", 18),
      ],
      now,
    )
    expect(loops).toHaveLength(1)
    expect(loops[0]).toMatchObject({ what: "call the label", status: "closed", days: 2, hedge: "must" })
    expect(loops[0]!.closedBy?.text).toMatch(/called the label/)
  })

  it("closes from a To Do marked done with the same words", () => {
    const [loop] = readLoops([said("2026-12-08", "gonna redo the merch site"), done("2026-12-09", "Redo merch site")], now)
    expect(loop!.status).toBe("closed")
    expect(loop!.closedBy?.source).toBe("item")
  })

  it("never closes on a didn't, on a machine row, or on a row from before the loop", () => {
    const machine: StreamRow = { ...done("2026-12-09", "Call the label"), machine: true }
    const loops = readLoops(
      [done("2026-11-30", "Call the label"), said("2026-12-01", "I need to call the label"), said("2026-12-02", "didn't call the label again"), machine],
      now,
    )
    expect(loops[0]!.status).toBe("open")
  })

  it("fades a maybe nobody renewed, keeps a need-to, and drops a now that passed", () => {
    const loops = readLoops(
      [said("2026-11-01", "maybe get a film camera"), said("2026-11-01", "I need to renew my passport"), said("2026-12-11", "gonna stretch my back now")],
      now,
    )
    const by = Object.fromEntries(loops.map((l) => [l.what, l]))
    expect(by["get a film camera"]!.status).toBe("faded")
    expect(by["renew my passport"]!.status).toBe("open")
    expect(by["stretch my back now"]!).toMatchObject({ status: "faded", soon: true })
  })

  it("answers putting off, forgetting, and about-a-person", () => {
    const loops = readLoops(
      [
        said("2026-12-01", "I need to text Ada Lovelace about the show"),
        said("2026-12-09", "really need to text Ada Lovelace about the show"),
        said("2026-11-20", "I should fix the bike brakes"),
        said("2026-10-01", "maybe learn the risograph"),
      ],
      now,
    )
    expect(puttingOff(loops).map((l) => l.what)).toEqual(["text Ada Lovelace about the show"])
    expect(forgetting(loops).map((l) => l.what)).toEqual(["fix the bike brakes", "learn the risograph"])
    expect(loopsAbout(loops, "Ada").map((l) => l.what)).toEqual(["text Ada Lovelace about the show"])
  })
})

describe("run-on lines", () => {
  it("cuts at each plan word and drops the lead-in", () => {
    expect(intentionsIn("its storming so bad i need to go save the little cat").map((s) => s.what)).toEqual(["go save the little cat"])
    expect(intentionsIn("Today I need to renew my passport gonna order new film online").map((s) => s.what)).toEqual(["renew my passport", "order new film online"])
  })

  it("drops pointers, cut-off text, rambles and past tense", () => {
    expect(intentionsIn("gonna make them really cool. need to do this right now. gonna play ar…")).toEqual([])
    expect(intentionsIn("gonna finished the dishes")).toEqual([])
  })

  it("does not close from a long block that only mentions the thing", () => {
    const long: StreamRow = { id: "b", address: "block:b@2026-12-09", source: "block", order: "recorded", day: "2026-12-09", at: at("2026-12-09", 15), text: "Text log · told Ada Lovelace I would finish my christmas list soon and also some other things" }
    const [loop] = readLoops([said("2026-12-08", "gonna finish my christmas list"), long], new Date(at("2026-12-13")))
    expect(loop!.status).toBe("open")
  })
})

describe("kinds", () => {
  const now = new Date(at("2026-12-13", 20))
  const text = (day: string, dir: "sent" | "received", who: string, words: string, h = 10): StreamRow => ({
    id: `t${++n}`, address: `block:t${n}@${day}`, source: "text", order: dir === "sent" ? "said" : "observed", day, at: at(day, h), text: words, kind: dir, with: who,
  })
  const spend = (day: string, words: string): StreamRow => ({ id: `s${++n}`, address: `block:s${n}@${day}`, source: "spend", order: "recorded", day, at: at(day, 16), text: words, kind: "spend", cents: 9000 })

  it("a plan in a text you sent is a promise to that person, closed by a text that hands it over", () => {
    const loops = readLoops([text("2026-12-10", "sent", "Ada Lovelace", "I'll send the mix file tonight"), text("2026-12-11", "sent", "Ada Lovelace", "here's the mix file!")], now)
    expect(loops[0]).toMatchObject({ kind: "promise", with: "Ada Lovelace", what: "send the mix file tonight", status: "closed" })
  })

  it("a request in a text you got is an ask you owe", () => {
    const [loop] = readLoops([text("2026-12-10", "received", "Carl Jung", "hey can you send me the dream notes")], now)
    expect(loop).toMatchObject({ kind: "asked", with: "Carl Jung", what: "send me the dream notes", status: "open" })
  })

  it("a want closes on a spend with its words", () => {
    const loops = readLoops([said("2026-12-01", "I really want a film camera"), spend("2026-12-09", "Film camera")], now)
    expect(loops[0]).toMatchObject({ kind: "want", what: "film camera", status: "closed" })
    expect(loops[0]!.closedBy?.source).toBe("spend")
  })

  it("a wait closes when that person texts", () => {
    const loops = readLoops([said("2026-12-05", "still waiting on Marilyn Monroe about the shoot"), text("2026-12-08", "received", "Marilyn Monroe", "ok yes friday works")], now)
    expect(loops[0]).toMatchObject({ kind: "wait", with: "Marilyn Monroe", status: "closed" })
  })

  it("a wonder stays open until you say you found out", () => {
    const loops = readLoops([said("2026-12-02", "I wonder why Sundays feel so heavy"), said("2026-12-09", "figured out why sundays feel heavy, it's the laundry")], now)
    expect(loops[0]).toMatchObject({ kind: "wonder", status: "closed" })
  })

  it("only duties count as putting off or forgetting", () => {
    const loops = readLoops([said("2026-11-01", "I want a new tripod"), said("2026-11-01", "I wonder what risograph prints cost")], now)
    expect(forgetting(loops)).toEqual([])
  })
})

describe("expectations", () => {
  const now = new Date(at("2026-12-13", 20))

  it("reads the forecast, how sure, and its day; a hedged plan stays a plan", () => {
    expect(expectationIn("I bet Ada Lovelace won't come to the show", new Date(at("2026-12-10")))).toMatchObject({ what: "Ada Lovelace won't come to the show", confidence: 0.9 })
    expect(expectationIn("probably gonna rain tomorrow", new Date(at("2026-12-10")))).toMatchObject({ confidence: 0.7, due: "2026-12-11" })
    expect(expectationIn("I think I'll call the label", new Date())).toBeNull()
    expect(intentionsIn("I think I'll call the label").map((s) => s.what)).toEqual(["call the label"])
  })

  it("is scored by your later word, or by its day", () => {
    const loops = readLoops(
      [
        said("2026-12-01", "I bet the show will sell out"),
        said("2026-12-06", "the show sold out, called it"),
        said("2026-12-02", "I think I'll finish the merch by friday"),
        said("2026-12-03", "pretty sure the merch will be done by friday"),
        said("2026-12-08", "probably gonna snow next week"),
      ],
      now,
    )
    const by = Object.fromEntries(loops.filter((l) => l.kind === "expect").map((l) => [l.what, l]))
    expect(by["the show will sell out"]).toMatchObject({ status: "closed", verdict: "right" })
    expect(by["the merch will be done by friday"]).toMatchObject({ status: "closed", verdict: "wrong", due: "2026-12-04" })
    expect(by["gonna snow next week"]).toMatchObject({ status: "open" })
    const cal = calibration(loops)
    expect(cal).toMatchObject({ scored: 2, right: 1, open: 1 })
    expect(cal.brier).toBeCloseTo((0.1 ** 2 + 0.85 ** 2) / 2)
  })

  it("your own decision wins, and a not-a-loop teaches the reader", () => {
    const rows = [said("2026-12-01", "I need to fix the bike brakes"), said("2026-12-10", "I need to fix the bike brakes")]
    const key = readLoops(rows, now)[0]!.key
    expect(readLoops(rows, now, new Map([[key, { decision: "done" as const, at: at("2026-12-11") }]]))[0]!.status).toBe("closed")
    expect(readLoops(rows, now, new Map([[key, { decision: "not-a-loop" as const, at: at("2026-12-11") }]]))).toEqual([])
  })
})
