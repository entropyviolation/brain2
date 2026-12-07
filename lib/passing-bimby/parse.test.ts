import { describe, expect, it } from "vitest"
import { noteText, readLength, readPassing } from "./parse"

const NOW = new Date(2026, 10, 24, 9, 25)
// The real dump of 2026-11-24 in BIM chat.
const DUMP =
  "but anyway, charge headphones so I can listen to my INCREDIBLE new discover/mega playlist i spent a few hrs or whatever building this morning (can be seen from spotify usage and playlistlab; id label the activity of that time 'music discovery/making playlists'. and then ivebeen working on brain2 for a few hrs already it seems (testing if the secret escape works. ) and now im going to have to clean house before 2pmish when Carl gets home. Bare minimum - change sheets, open all window, put clothes away, clear surfaces, clear off couch. Best case maybe i just hit the laundromat and clean couch cushions and other stuff idk. idk.... oh shit our detergent is in the laundry room anyway. TO DO ASAP - get neighbor laundry key to make copy."

const lines = (text: string) => readPassing(text, NOW).map(noteText)

describe("the real dump", () => {
  it("keeps both activities said in passing and the event", () => {
    expect(lines(DUMP)).toEqual([
      "activity: music discovery/making playlists, about 3 h, this morning",
      "activity: working on brain2, about 3 h, until now",
      "event: Carl gets home, about 2 PM",
    ])
  })
})

describe("one-liners", () => {
  it.each([
    ["spent a few hrs building playlists", ["activity: building playlists, about 3 h"]],
    ["Carl gets home 2pm", ["event: Carl gets home, 2 PM"]],
    // Sent live on 2026-11-24: the activity once swallowed ", feeling so tired".
    ["i spent a few hrs building playlists this morning, feeling so tired. Carl gets home 2pm", ["activity: building playlists, about 3 h, this morning", "mood: tired", "event: Carl gets home, 2 PM"]],
    ["carl gets home at 2", ["event: Carl gets home, 2 PM"]],
    ["mom lands around 6:30pm", ["event: Mom lands, about 6:30 PM"]],
    ["walked the dog for 45 minutes with Marilyn", ["activity: walked the dog, 45 min, with Marilyn"]],
    ["was at the laundromat this morning", ["place: the laundromat"]],
    ["hung out with Marilyn after lunch", ["company: Marilyn"]],
    ["Marilyn came over", ["company: Marilyn"]],
    ["feeling so tired today", ["mood: tired"]],
    ["been cleaning for 2 hours, feeling productive", ["activity: cleaning, 2 h", "mood: productive"]],
  ])("%s", (text, want) => {
    expect(lines(text)).toEqual(want)
  })
  it.each([
    "need to clean the house before 2",
    "going to the gym later",
    "what time is it",
    "add milk to shopping",
    "the movie was good",
  ])("leaves %s alone", (text) => {
    expect(lines(text)).toEqual([])
  })
})

describe("readLength", () => {
  it("reads vague and exact lengths", () => {
    expect(readLength("a few hrs")).toEqual({ minutes: 180, approx: true })
    expect(readLength("a couple hours")).toEqual({ minutes: 120, approx: true })
    expect(readLength("2-3 hours")).toEqual({ minutes: 150, approx: true })
    expect(readLength("45 minutes")).toEqual({ minutes: 45, approx: false })
    expect(readLength("an hour and a half")).toEqual({ minutes: 90, approx: false })
  })
})

describe("a place only remembered (2026-12-01)", () => {
  it("does not note a past trip, or a question about one, as today's place", () => {
    const ate = "in the 4 days or so since carl has gotten home ive eaten a whole thing of marshmallow flush and meringues from whenever we went to sprouts."
    expect(readPassing(ate, NOW).filter((n) => n.kind === "place")).toEqual([])
    expect(readPassing("when was the last time i went to the beach?", NOW).filter((n) => n.kind === "place")).toEqual([])
    expect(readPassing("was at the laundromat this morning", NOW).map(noteText)).toEqual(["place: the laundromat"])
  })
})

describe("a told day is not shredded onto today (2026-12-01)", () => {
  const told =
    "it was at least from 1:20ish to 2, then after the meeting we walked and walked and walked and got little chef chinese then ate it then got ice cream (ans dry cleaning) got cotton and their winter cypress flavor and it was so freaking good i want it rn. Then i took ibuprofen and worked until late at night. In the morning before the meeting (carl's) we went to pick up the ibuprofen and stopped at carl's bank"
  it("does not note least, or pick up the, from a day that was told", () => {
    expect(readPassing(told, NOW)).toEqual([])
    expect(readPassing("it was at least from 1 to 2", NOW).map(noteText)).toEqual([])
    expect(readPassing("we went to pick up the ibuprofen", NOW).map(noteText)).toEqual([])
    expect(readPassing("was at the laundromat this morning", NOW).map(noteText)).toEqual(["place: the laundromat"])
  })
})

describe("what was not done (2026-12-01)", () => {
  it("does not note an activity said with a negation or a pronoun", () => {
    expect(readPassing("i havent been doing that for several several hours but i guess what pulled me away was how tedious it was feeling.", NOW).filter((n) => n.kind === "activity")).toEqual([])
    expect(readPassing("been doing that for 2 hours", NOW).filter((n) => n.kind === "activity")).toEqual([])
    expect(readPassing("ive been working on brain2 for a few hrs already", NOW)[0]?.what).toBe("working on brain2")
  })

  it("does not turn a countdown, or what someone else believes, into today's activity", () => {
    expect(readPassing("about an hour out from the reset I'm using as an excuse even though Ada has believed I've been working on her paperwork for forever", NOW).filter((n) => n.kind === "activity")).toEqual([])
  })
})

describe("questions are asked, not told", () => {
  it("notes nothing from a question, and only the told part of a mixed line", () => {
    expect(readPassing("what operation have I spent the most time on?", NOW)).toEqual([])
    expect(readPassing("how many hours have i spent working on brain2", NOW)).toEqual([])
    const mixed = readPassing("spent 3 hrs building playlists this morning. how long did the laundry take?", NOW)
    expect(mixed.map((n) => n.kind)).toEqual(["activity"])
    expect(noteText(mixed[0]!)).toMatch(/building playlists/)
  })
})
