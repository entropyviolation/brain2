import { describe, expect, it } from "vitest"
import { proposalSources } from "@/lib/modas/claim"
import type { StreamRow } from "@/lib/stream/stream"
import { cueLine, cuesFor, cuesOf } from "./cues"
import { phraseHangs } from "./kinds"
import type { OpenLoop } from "./loops"
import { decisionsFrom, loopProposal } from "./keep"
import { readLoops } from "./loops"

const at = (day: string, h = 9) => {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d!, h).toISOString()
}
let n = 0
const said = (day: string, text: string): StreamRow => ({ id: `c${++n}`, address: `message:bim:c${n}`, source: "chat", order: "said", day, at: at(day), text })
const sent = (day: string, who: string, text: string): StreamRow => ({ id: `t${++n}`, address: `block:t${n}@${day}`, source: "text", order: "said", day, at: at(day), text, kind: "sent", with: who })
const now = new Date(at("2026-12-13", 20))

describe("cues", () => {
  const loops = readLoops([sent("2026-12-08", "Ada Lovelace", "I'll send the mix file tomorrow"), said("2026-12-09", "I need to fix the bike brakes")], now)

  it("reads cue words from the person and the rarer words", () => {
    expect(cuesOf({ what: "fix the bike brakes" })).toEqual(["bike", "brakes"])
    expect(cuesOf({ what: "send the mix file", with: "Ada Lovelace" })).toEqual(["ada", "lovelace", "mix", "file"])
  })

  it("brings a loop back when its person and one of its words come up, or two of its words", () => {
    expect(cuesFor(loops, { text: "had lunch with Ada, she asked about the mix" }).map((c) => c.loop.what)).toEqual(["send the mix file tomorrow"])
    expect(cuesFor(loops, { text: "had lunch with Ada today" })).toEqual([])
    expect(cuesFor(loops, { text: "rode past the bike shop, brakes squeaking" }).map((c) => c.loop.what)).toEqual(["fix the bike brakes"])
    expect(cuesFor(loops, { text: "nice bike" })).toEqual([])
  })

  it("does not bring a habit loop back on the words daily and habit", () => {
    const dishes: OpenLoop = {
      id: "d",
      key: "intend|dishes",
      kind: "intend",
      what: "finish out the dishes so that that can count as my daily habit as well",
      hedge: "will",
      soon: false,
      closeBy: "do",
      mentions: [{ address: "message:bim:d", at: at("2026-12-06"), day: "2026-12-06", said: "finish the dishes" }],
      days: 1,
      status: "open",
      age: 10,
      quiet: 10,
    }
    const unfollow = "finished and went even a little past goal on accident 2577 so unfollowed 54 people just now (update daily habit)"
    expect(cuesFor([dishes], { text: unfollow })).toEqual([])
    expect(cuesFor([dishes], { text: "I should finish the dishes tonight" }).map((c) => c.loop.what)).toEqual([dishes.what])
  })

  it("does not bring back a plan that was cut off, or one that only shares like and long", () => {
    expect(phraseHangs("write out like a long")).toBe(true)
    const cut: OpenLoop = {
      id: "cut",
      key: "intend|long like out write",
      kind: "intend",
      what: "write out like a long",
      hedge: "will",
      soon: false,
      closeBy: "do",
      mentions: [{ address: "message:bim:cut", at: at("2026-12-10"), day: "2026-12-10", said: "I need to write out like a long" }],
      days: 1,
      status: "open",
      age: 3,
      quiet: 3,
    }
    const letter: OpenLoop = { ...cut, id: "letter", key: "intend|letter", what: "write out like a long letter" }
    const sitting = "working on brain2 and happy about how it's going, still such a long way, the idea is like the whole computer"
    expect(cuesFor([cut, letter], { text: sitting })).toEqual([])
  })

  it("only once a day, and says who and how old", () => {
    const [cue] = cuesFor(loops, { text: "Ada called about the file" })
    expect(cueLine(cue!, now)).toBe("Open loop: you told Ada Lovelace you would send the mix file tomorrow (5 days ago).")
    expect(cuesFor(loops, { text: "Ada called about the file" }, new Set([cue!.loop.key]))).toEqual([])
  })

  it("puts no cue under a sad line", () => {
    expect(cuesFor(loops, { text: "feeling so low, the bike brakes broke again" })).toEqual([])
    expect(cuesFor(loops, { text: "crying about the mix file and Ada" })).toEqual([])
  })

  it("lets an everyday meal or chore plan live one day and never cue", () => {
    const day = readLoops([said("2026-12-12", "I need to make dinner and do the laundry")], now)
    expect(day.length).toBeGreaterThan(0)
    expect(day.every((l) => l.soon)).toBe(true)
    expect(cuesFor(day, { text: "dinner and laundry are piling up" })).toEqual([])
  })
})

describe("kept loops", () => {
  const [loop] = readLoops([sent("2026-12-08", "Ada Lovelace", "I'll send the mix file tomorrow")], now)

  it("is a told self-claim about that person, citing the text", () => {
    expect(loopProposal(loop!, "told")).toMatchObject({ me: "social:Ada Lovelace", kind: "intends", order: "said", supportedBy: [loop!.mentions[0]!.address] })
    // Faces are filters (M1b): your decision makes it told, the text it cites makes it lived.
    expect(proposalSources(loopProposal(loop!, "told"))).toEqual(["told", "counted"])
  })

  it("reads decisions back from claims; a rejected claim is Not a loop", () => {
    const items = [
      { id: "c1", type: "claim", attributes: { loopKey: "promise|file mix send tomorrow", loopDecision: "done", loopDecidedAt: "2026-12-12", claimStatus: "held" } },
      { id: "c2", type: "claim", attributes: { loopKey: "want|hug", claimStatus: "rejected" } },
      { id: "c3", type: "task", attributes: { loopKey: "x" } },
    ]
    expect([...decisionsFrom(items)]).toEqual([
      ["promise|file mix send tomorrow", { decision: "done", at: "2026-12-12", itemId: "c1" }],
      ["want|hug", { decision: "not-a-loop", at: "", itemId: "c2" }],
    ])
  })
})
