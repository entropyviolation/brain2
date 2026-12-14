/**
 * The Filing BIMBY on a made-up late-morning in the shape of a real one (2026-12-09; the real lines live only in
 * `data/private/`). Carl Jung asks for a painting; "addy" is the short name for a medicine; the works are made up.
 */
import { describe, expect, it } from "vitest"
import { doseOfDay, drugIn } from "./meds"
import { readFiling } from "./read"
import { gerund, namedWork } from "./today"
import type { FilingContext } from "./types"

const ctx = (h: number, m: number, more: Partial<FilingContext> = {}): FilingContext => ({ now: new Date(2026, 11, 9, h, m), people: ["Carl Jung", "Carl", "Ada"], items: [{ title: "Ohio trip" }, { title: "B-sides" }], habits: [], thread: [], model: "off", ...more })
const titles = (r: ReturnType<typeof readFiling>) => r.filings.map((f) => f.title).join("\n")

describe("yesterday and a wake said in the dark", () => {
  const r = readFiling("didnt get too much done yesterday, more of a lazy/recovery/sad day i woke up and it was dark :/", ctx(14, 23))

  it("puts the day on yesterday's note, not a log stamped now", () => {
    const note = r.filings.find((f) => f.title.startsWith("Day note, yesterday"))
    expect(note?.line).toBe("day: yesterday: Not much done; a lazy, recovery, sad day; woke up after dark")
  })

  it("never guesses today's wake from the line's clock; asks with keys", () => {
    expect(titles(r)).not.toMatch(/^Wake:/m)
    expect(r.reply.join(" ")).toMatch(/When did you get up today\?/)
    expect(r.choices.map((c) => c.label)).toContain("Just now")
  })

  it("a sad word said for yesterday is not today's mood; the face is", () => {
    expect(titles(r)).toMatch(/^Mood: a bit low$/m)
    expect(titles(r)).not.toMatch(/Mood: .*sad/)
    expect(r.filings.find((f) => f.lane === "inbox")).toBeUndefined()
  })

  it("a dark wake said in daylight with no yesterday is asked too", () => {
    const d = readFiling("woke up and it was still dark ugh", ctx(13, 0))
    expect(titles(d)).not.toMatch(/^Wake:/m)
    expect(d.reply.join(" ")).toMatch(/not just now/)
  })
})

describe("a day's plan in one line", () => {
  const line = "but the plan for today is Carl wants me to paint so i have to take off my cute furry jacket. take another addy (2 total today) gonna clean for 45ish min or however long listening to music then set up painting the pine static painting for b-sides cover. gotta respond to texts and book ohio today too (anxiety)"
  const r = readFiling(line, ctx(14, 24))
  const t = titles(r)

  it("someone's ask is a to-do for today, linked to them", () => {
    const ask = r.filings.find((f) => f.file?.title === "Paint")
    expect(ask?.file).toMatchObject({ as: "todo", due: "2026-12-09", links: ["Carl Jung"], note: "Carl asked." })
  })

  it("taking a jacket off ends wearing it; it is not a to-do, and no word from elsewhere names it", () => {
    expect(t).toMatch(/^Wearing: the furry jacket, until now: coming off/m)
    expect(t).not.toMatch(/To-do: Take off/)
    expect(t).not.toMatch(/long jacket/i)
    expect(t).not.toMatch(/feeling good about how you look/)
    expect(r.filings.find((f) => f.file?.list === "Wardrobe")?.file?.title).toBe("Furry jacket")
  })

  it("a short medicine name after a taking word is the medicine, with its dose of the day", () => {
    const drug = r.filings.find((f) => f.title.startsWith("Substance:"))
    expect(drug?.line).toMatch(/^intake drug: adderall 1 tablet at /)
    expect(drug?.title).toMatch(/your 2nd today/)
    expect(t).not.toMatch(/To-do: Take another/i)
  })

  it("starts the cleaning now for about 45 minutes, with music, end left open", () => {
    const act = r.filings.find((f) => f.line?.startsWith("switch: to cleaning"))
    expect(act?.title).toBe("Activity: cleaning from 2:24 PM, about 45 min or longer, with music")
  })

  it("the next thing is a to-do under the ask and a block after the cleaning", () => {
    const step = r.filings.find((f) => f.file?.as === "todo" && /Pine Static/.test(f.file.title))
    expect(step?.file).toMatchObject({ title: "Set up the Pine Static painting for the B-sides cover", under: "Paint", links: ["Pine Static"] })
    const block = r.filings.find((f) => f.file?.as === "plan")
    expect(block?.file).toMatchObject({ from: "15:15", to: "16:15" })
  })

  it("a named work goes on the Art log, linked to what it is for", () => {
    const work = r.filings.find((f) => f.file?.list === "Art log")
    expect(work?.file).toMatchObject({ as: "item", title: "Pine Static", links: ["B-sides"] })
  })

  it("two to-dos from one prose must, the trip linked, and the feeling in brackets is about them", () => {
    expect(r.filings.find((f) => f.file?.title === "Respond to texts")?.file?.due).toBe("2026-12-09")
    expect(r.filings.find((f) => f.file?.title === "Book Ohio")?.file?.links).toEqual(["Ohio trip"])
    expect(t).toMatch(/Mood: anxious about responding to texts and booking ohio/)
  })

  it("keeps nothing as a stray log and names Carl once", () => {
    expect(r.filings.find((f) => f.lane === "inbox")).toBeUndefined()
    expect(r.trace.join(" ")).toMatch(/People: Carl Jung\./)
  })
})

describe("word tools", () => {
  it("reads short medicine names only after a taking word", () => {
    expect(drugIn("take another addy")?.name).toBe("Adderall")
    expect(drugIn("popped a vyv")?.name).toBe("Vyvanse")
    expect(drugIn("addy is coming over")).toBeNull()
    expect(doseOfDay("2 total today")).toBe(2)
    expect(doseOfDay("my 3rd one")).toBe(3)
  })

  it("names works and makes gerunds", () => {
    expect(namedWork("the new painting")).toBeNull()
    expect(namedWork("the river song for the winter album")).toMatchObject({ title: "River", kind: "song", forWhat: "Winter", forKind: "album" })
    expect(gerund("clean")).toBe("cleaning")
    expect(gerund("set up")).toBe("setting up")
    expect(gerund("make")).toBe("making")
    expect(gerund("shop")).toBe("shopping")
  })
})

describe("a later check-in", () => {
  const thread: import("./types").ThreadEntry[] = []
  const lines: [number, number, string][] = [
    [14, 24, "but the plan for today is Carl wants me to paint so i have to take off my cute furry jacket. gonna clean for 45ish min or however long listening to music then set up painting the pine static painting for b-sides cover. gotta respond to texts and book ohio today too (anxiety)"],
    [15, 22, "Damn, I couldn't stop working on merch, so I haven't started painting yet. Still need to change and start painting. What else was I gonna do?"],
  ]
  const reads = lines.map(([h, m, text]) => {
    const r = readFiling(text, ctx(h, m, { thread: [...thread], operations: [{ title: "Moth Parade merch", stage: "active" }] }))
    thread.push({ at: new Date(2026, 11, 9, h, m).toISOString(), text, filings: r.filings.map(({ lane, title, file, line }) => ({ lane, title, file, line })), people: [] })
    return r
  })
  const r = reads[1]!
  const t = titles(r)

  it("time pulled onto the operation runs from when the planned cleaning would end, with a key for no cleaning", () => {
    expect(r.filings.find((f) => f.line?.startsWith("track: moth parade merch"))?.line).toBe("track: moth parade merch 3:09pm-3:22pm est")
    expect(r.choices.map((c) => c.text)).toContain("track: moth parade merch 2:24pm-3:22pm est")
    expect(t).toMatch(/Mood: hyperfocused on Moth Parade merch/)
  })

  it("the slipped painting block moves after changing; painting is not a second to-do", () => {
    const moved = r.filings.find((f) => f.file?.as === "plan")
    expect(moved?.file).toMatchObject({ title: "Set up the Pine Static painting for the B-sides cover", from: "15:45", to: "16:45" })
    expect(r.filings.filter((f) => f.file?.as === "todo").map((f) => f.file!.title)).toEqual(["Change clothes"])
  })

  it("answers what else from today's lines and asks about the cleaning", () => {
    expect(r.reply[0]).toBe("Still on for today: Respond to texts; Book Ohio.")
    expect(r.reply.join(" ")).toMatch(/Did the cleaning happen\?/)
    expect(r.answered).toBe(true)
    expect(r.filings.find((f) => f.lane === "inbox")).toBeUndefined()
  })
})

describe("a said wake time still ahead of now", () => {
  it("is yesterday's when said after midnight, with no Morning.", () => {
    const r = readFiling("ada said i woke up at 2pm", ctx(0, 55))
    const wake = r.filings.find((f) => f.title.startsWith("Wake:"))!
    expect(wake.title).toBe("Wake: about 2:00 PM yesterday, as you said. Closes the night before.")
    expect(wake.line).toBe("log: woke up 12/8/2026 at 2:00pm est")
    expect(titles(r)).not.toMatch(/inferred/)
    expect(r.reply.join(" ")).not.toMatch(/Morning\./)
  })

  it("stays today's when said later the same day", () => {
    const r = readFiling("woke up at 9am", ctx(13, 0))
    expect(r.filings.find((f) => f.title.startsWith("Wake:"))?.line).toBe("log: woke up at 9:00am est")
    expect(r.reply.join(" ")).toMatch(/Morning\./)
  })
})
