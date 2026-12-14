import { describe, expect, it } from "vitest"
import type { StreamRow } from "@/lib/stream/stream"
import { applyProposals, proposalPatch } from "./apply"
import { askItemExpert } from "./run"
import { checkWhen, cueWords, dayLabel, guessWhen, timeHint, whenFacts } from "./when"
import type { Task } from "@/lib/types"

// Fiction only: Ada Lovelace, a band called The Difference Engines, a show in Boston.
const NOW = new Date(2026, 11, 14, 15, 0)

const row = (day: string, source: StreamRow["source"], text: string, extra: Partial<StreamRow> = {}): StreamRow => ({
  id: `${source}-${day}-${text.length}`,
  address: `${source}:${day}`,
  source,
  order: "recorded",
  day,
  at: `${day}T12:00:00`,
  text,
  ...extra,
})

describe("timeHint", () => {
  it("reads a month as that month, never the future", () => {
    expect(timeHint("we saw each other in nov when I flew out", NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30", exact: false })
    expect(timeHint("back in january we went hiking together", NOW)).toMatchObject({ from: "2026-01-01", to: "2026-01-31" })
    expect(timeHint("this december has been long, we talked a lot", NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-14" })
  })

  it("reads a named day as exact", () => {
    expect(timeHint("we had dinner nov 14 after the show", NOW)).toMatchObject({ from: "2026-11-14", exact: true })
    expect(timeHint("saw her on the 3rd of october", NOW)).toMatchObject({ from: "2026-10-03", exact: true })
    expect(timeHint("we talked yesterday about the move", NOW)).toMatchObject({ from: "2026-12-13", exact: true })
    expect(timeHint("met up last saturday for coffee downtown", NOW)).toMatchObject({ from: "2026-12-12", exact: true })
  })

  it("leaves 'may' as a verb alone and finds nothing in timeless news", () => {
    expect(timeHint("she may be moving to the coast next year", NOW)).toBeNull()
    expect(timeHint("finished the inserts and uploaded the final checks", NOW)).toBeNull()
  })
})

describe("cueWords", () => {
  it("widens a short place to its city and a show to its class", () => {
    const c = cueWords("in nov when i flew to ny to see the band, only hung out the night of the show", timeHint("in nov", NOW))
    expect(c.places).toContain("new york")
    expect(c.places).toContain("brooklyn")
    expect(c.words).toEqual(expect.arrayContaining(["band", "flight", "concert", "tickets"]))
    expect(c.words).not.toContain("nov")
    expect(c.words).not.toContain("night")
  })
})

describe("guessWhen", () => {
  const said = "we were together in nov when i flew to boston to see the band, only got to hang out the night of the show"
  const hint = timeHint(said, NOW)!

  it("picks the day the sources agree on, inside the trip", () => {
    const rows = new Map<string, StreamRow[]>([
      ["2026-11-03", [row("2026-11-03", "text", "the band was great", { with: "Grace Hopper" })]],
      ["2026-11-12", [row("2026-11-12", "calendar", "Flight BOS 9:40")]],
      [
        "2026-11-14",
        [
          row("2026-11-14", "calendar", "The Difference Engines live at Royale, Boston"),
          row("2026-11-14", "spend", "Royale Boston tickets", { cents: 4200 }),
          row("2026-11-14", "block", "Royale Boston", { startMin: 1260 }),
          row("2026-11-14", "text", "see you at the show!", { with: "Ada Lovelace" }),
        ],
      ],
      ["2026-11-15", [row("2026-11-15", "block", "Boston Common")]],
    ])
    const trips = ["2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16"].map((day) => ({ day, city: "Boston, MA", trip: "Boston trip" }))
    const g = guessWhen(said, hint, { rows, trips, names: ["Ada Lovelace", "Ada"] })
    expect(g.span).toMatchObject({ from: "2026-11-12", to: "2026-11-16", label: "Boston trip" })
    expect(g.on).toBe("2026-11-14")
    expect(g.by).toBe("data")
    expect(g.days[0]!.lines.join(" ")).toMatch(/calendar: The Difference Engines/)
    // A day outside the trip never leads.
    expect(g.days.some((d) => d.day === "2026-11-03")).toBe(false)
    expect(dayLabel("2026-11-14")).toBe("Sat Nov 14")
  })

  it("uses a trip Episode when no itinerary names the city", () => {
    const rows = new Map<string, StreamRow[]>([["2026-11-14", [row("2026-11-14", "calendar", "concert")]]])
    const g = guessWhen(said, hint, { rows, episodes: [{ from: "2026-11-12", to: "2026-11-16", kind: "trip" }] })
    expect(g.span).toMatchObject({ from: "2026-11-12", to: "2026-11-16" })
    expect(g.days[0]!.day).toBe("2026-11-14")
  })

  it("makes no pick when nothing leads, and the model may only pick a searched day", () => {
    const rows = new Map<string, StreamRow[]>([
      ["2026-11-07", [row("2026-11-07", "text", "band practice", { with: "Ada Lovelace" })]],
      ["2026-11-21", [row("2026-11-21", "text", "band practice", { with: "Ada Lovelace" })]],
    ])
    const g = guessWhen(said, hint, { rows, names: ["Ada Lovelace"] })
    expect(g.on).toBeUndefined()
    expect(checkWhen("2026-11-21", g)).toBe("2026-11-21")
    expect(checkWhen("2026-11-22", g)).toBeUndefined()
    expect(checkWhen("soon", g)).toBeUndefined()
    expect(whenFacts(g)[0]).toMatchObject({ id: "E1", section: "When" })
  })

  it("takes a day the words name without searching", () => {
    const g = guessWhen("we had dinner nov 14 after the show", timeHint("we had dinner nov 14 after the show", NOW)!, { rows: new Map() })
    expect(g).toMatchObject({ on: "2026-11-14", by: "said" })
  })
})

describe("a dated note", () => {
  const item = { id: "p1", title: "Ada Lovelace", noteLog: [] } as unknown as Task

  it("dates the note the day it is about, with no clock", () => {
    const patch = proposalPatch(item, [{ id: "x", kind: "note", text: "saw the show together", on: "2026-11-14" }], { now: NOW })
    const entry = (patch.noteLog as { date: string; time?: string }[])[0]!
    expect(entry.date).toBe("2026-11-14")
    expect(entry.time).toBeUndefined()
    const plain = proposalPatch(item, [{ id: "y", kind: "note", text: "saw the show together" }], { now: NOW })
    expect((plain.noteLog as { date: string; time?: string }[])[0]).toMatchObject({ date: "2026-12-14", time: "15:00" })
    expect(typeof applyProposals).toBe("function")
  })

  it("the expert puts the found day on the note card, with why", async () => {
    const said = "we were together in nov when i flew to boston to see the band, only got to hang out the night of the show"
    const hint = timeHint(said, NOW)!
    const guess = guessWhen(said, hint, {
      rows: new Map([["2026-11-14", [row("2026-11-14", "calendar", "The Difference Engines live, Boston"), row("2026-11-14", "spend", "Boston show tickets")]]]),
    })
    const line = await askItemExpert({ item, thread: [], said, facts: [], model: { call: null, ladder: [] }, when: guess })
    const note = line.proposals?.find((p) => p.kind === "note")
    expect(note).toMatchObject({ on: "2026-11-14", onBy: "data" })
    expect(note?.onWhy?.[0]).toMatch(/calendar/)
  })

  it("takes the model's day only when it is a searched one", async () => {
    const said = "we were together in nov when i flew to boston to see the band, only got to hang out the night of the show"
    const guess = guessWhen(said, timeHint(said, NOW)!, {
      rows: new Map([
        ["2026-11-07", [row("2026-11-07", "text", "band", { with: "Ada Lovelace" })]],
        ["2026-11-14", [row("2026-11-14", "text", "band", { with: "Ada Lovelace" })]],
      ]),
      names: ["Ada Lovelace"],
    })
    expect(guess.on).toBeUndefined()
    const reply = (when: string) => ({ call: async () => ({ thought: "t", answer: "That was Sat Nov 14.", cites: [], proposals: [], when }), ladder: ["m"] })
    const good = await askItemExpert({ item, thread: [], said, facts: [], model: reply("2026-11-14"), when: guess })
    expect(good.proposals?.find((p) => p.kind === "note")).toMatchObject({ on: "2026-11-14", onBy: "model" })
    const bad = await askItemExpert({ item, thread: [], said, facts: [], model: reply("2026-11-30"), when: guess })
    expect(bad.proposals?.find((p) => p.kind === "note")?.on).toBeUndefined()
  })
})
