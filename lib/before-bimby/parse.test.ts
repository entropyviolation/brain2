import { describe, expect, it } from "vitest"
import { anchorFromNote, readAnchor, readAnchorClock, readAnchorTime, readBeforeAsk, readFiling, readMentions } from "./parse"

// The real lines from BIM chat on 2026-11-24.
const NOW = new Date(2026, 10, 24, 10, 21)
const FILING = "what I absolutely need to do before Carl gets back: clean the house amap, shower and get ready (45 minutes)."
const DUMP =
  "but anyway, charge headphones so I can listen to my INCREDIBLE new discover/mega playlist i spent a few hrs or whatever building this morning (can be seen from spotify usage and playlistlab; id label the activity of that time 'music discovery/making playlists'. and then ivebeen working on brain2 for a few hrs already it seems (testing if the secret escape works. ) and now im going to have to clean house before 2pmish when Carl gets home. Bare minimum - change sheets, open all window, put clothes away, clear surfaces, clear off couch. Best case maybe i just hit the laundromat and clean couch cushions and other stuff idk. idk.... oh shit our detergent is in the laundry room anyway. TO DO ASAP - get neighbor laundry key to make copy."

describe("readAnchor", () => {
  it("folds gets back / gets home / comes home into one event", () => {
    expect(readAnchor("before Carl gets back")?.anchor).toEqual({ key: "carl:home", label: "Carl gets home" })
    expect(readAnchor("until carl comes home")?.anchor.key).toBe("carl:home")
    expect(readAnchor("how many minutes until carl gets back?")?.anchor.key).toBe("carl:home")
  })
  it("reads the clock said with it", () => {
    const hit = readAnchor("clean house before 2pmish when Carl gets home")
    expect(hit?.anchor.key).toBe("carl:home")
    expect(hit?.clock).toBe("2pm")
  })
  it("leaves a plain clock alone", () => {
    expect(readAnchor("clean the house before 2pm")).toBeNull()
  })
})

describe("readAnchorClock", () => {
  it("reads 2pmish from the dump", () => {
    expect(new Date(readAnchorClock(DUMP, "carl:home", NOW)!).getHours()).toBe(14)
  })
  it("reads a told time, and a bare hour as the afternoon", () => {
    expect(new Date(readAnchorClock("carl gets home at 2", "carl:home", NOW)!).getHours()).toBe(14)
    expect(new Date(readAnchorClock("Carl will be back around 1:30pm", "carl:home", NOW)!).getMinutes()).toBe(30)
  })
})

describe("readFiling", () => {
  it("files the colon list as required items", () => {
    const f = readFiling(FILING, NOW)!
    expect(f.anchor.key).toBe("carl:home")
    expect(f.items.map((i) => i.title)).toEqual(["Clean the house", "Shower and get ready"])
    expect(f.items[0]!.urgent).toBe(true)
    expect(f.items[1]!.minutes).toBe(45)
    expect(f.items.every((i) => i.required)).toBe(true)
  })
  it("reads 'before X I need to …' and '… before X'", () => {
    expect(readFiling("before carl gets home I need to change the sheets and put clothes away", NOW)?.items.map((i) => i.title)).toEqual(["Change the sheets", "Put clothes away"])
    expect(readFiling("need to clean the house before carl gets home", NOW)?.items.map((i) => i.title)).toEqual(["Clean the house"])
  })
  it("is not a question", () => {
    expect(readFiling("what do i have to do before carl gets home", NOW)).toBeNull()
  })
})

describe("readBeforeAsk", () => {
  it("reads the list question with no ?", () => {
    expect(readBeforeAsk("what do i have to do before carl gets home")).toMatchObject({ anchor: { key: "carl:home" }, list: true })
  })
  it("reads the time question, and both together", () => {
    expect(readBeforeAsk("how many minutes until carl gets back?")).toMatchObject({ time: true })
    expect(readBeforeAsk("how many minutes until carl gets back? and what do i have to do in the minutes")).toMatchObject({ time: true, list: true })
    expect(readBeforeAsk("how much longer until ada gets here?")).toMatchObject({ anchor: { key: "ada:home" }, time: true, list: false })
    expect(readBeforeAsk("how long do I have until ada gets home?")).toMatchObject({ time: true })
  })
  it("leaves the filing alone", () => {
    expect(readBeforeAsk(FILING)).toBeNull()
  })
})

describe("readMentions", () => {
  it("reads the plan and the lists after it from the real dump", () => {
    const items = readMentions(DUMP, "carl:home", NOW)
    const titles = items.map((i) => i.title)
    expect(titles).toEqual(["Clean house", "Change sheets", "Open all window", "Put clothes away", "Clear surfaces", "Clear off couch", "Hit the laundromat", "Clean couch cushions"])
    expect(items.filter((i) => !i.required).map((i) => i.title)).toEqual(["Hit the laundromat", "Clean couch cushions"])
  })
})

describe("a wake-up, from the real morning of 2026-12-01", () => {
  const now = new Date(2026, 11, 1, 8, 1)
  it("files 'need to shower asap probs before carl wakes up' as Shower, urgent", () => {
    const f = readFiling("need to shower asap probs before carl wakes up", now)!
    expect(f.anchor).toEqual({ key: "carl:up", label: "Carl wakes up" })
    expect(f.items).toEqual([{ title: "Shower", required: true, urgent: true }])
  })
  it("reads the answer 'carl could wake up any time but likely before 11am'", () => {
    const t = readAnchorTime("carl could wake up any time but likely before 11am", "carl:up", now)!
    expect(new Date(t.at).getHours()).toBe(11)
    expect(t).toMatchObject({ latest: true, anyTime: true })
  })
  it("reads a bare wake-up hour as the morning", () => {
    expect(new Date(readAnchorTime("carl usually wakes up around 9", "carl:up", now)!.at).getHours()).toBe(9)
    expect(new Date(readAnchorTime("carl gets home at 2", "carl:home", now)!.at).getHours()).toBe(14)
  })
  it("reads the event back from a task note", () => {
    expect(anchorFromNote("Before Carl wakes up.")).toEqual({ key: "carl:up", label: "Carl wakes up" })
  })
})
