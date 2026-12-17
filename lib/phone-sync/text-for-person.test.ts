import { describe, expect, it } from "vitest"
import { evenSample, messageMatchesPerson, personHandleSet, summarizePersonTexts } from "./text-for-person.mjs"

const NOW = new Date(2026, 11, 16, 15, 0, 0).getTime()
const ADA = "+15551230001"
const OTHER = "+15551239999"

const at = (daysAgo: number) => {
  const d = new Date(2026, 11, 16, 12, 0, 0)
  d.setDate(d.getDate() - daysAgo)
  return d.getTime()
}

const msg = (daysAgo: number, direction: "in" | "out", body: string, handle = ADA, members?: { handle: string }[]) => ({
  type: "message",
  at: at(daysAgo),
  direction,
  party: { handle },
  body,
  ...(members ? { members } : {}),
})

describe("summarizePersonTexts", () => {
  const since = NOW - 365 * 86400000
  const opts = { handles: ["+1 (555) 123-0001"], since, now: NOW, days: 365 }

  it("counts one person's direct texts and ignores everyone else", () => {
    const summary = summarizePersonTexts(
      [
        msg(10, "in", "band rehearsal thursday"),
        msg(10, "out", "I can make rehearsal"),
        msg(9, "in", "dinner after the band set"),
        msg(8, "in", "the band needs a new set list"),
        msg(3, "in", "see you at rehearsal"),
        msg(400, "in", "too old to count"),
        msg(2, "in", "unrelated", OTHER),
        msg(2, "in", "group hello", ADA, [{ handle: OTHER }]),
      ],
      opts,
    )
    expect(summary.directIn).toBe(4)
    expect(summary.directOut).toBe(1)
    expect(summary.groupIn).toBe(1)
    expect(summary.numbers).toBe(1)
    expect(summary.lastIn).toBe("2026-12-13")
    expect(summary.words.map((w) => w.w)).toContain("band")
    expect(summary.words.map((w) => w.w)).toContain("rehearsal")
    expect(summary.lines.some((l) => l.t.includes("too old"))).toBe(false)
    expect(summary.lines.some((l) => l.t.includes("unrelated"))).toBe(false)
    expect(summary.lines.some((l) => l.t.includes("group hello"))).toBe(false)
  })

  it("searches the person's own lines", () => {
    const summary = summarizePersonTexts(
      [msg(4, "in", "band rehearsal thursday"), msg(3, "out", "dinner saturday"), msg(2, "in", "group band chat", ADA, [{ handle: OTHER }])],
      { ...opts, query: "band" },
    )
    expect(summary.matches.map((m) => m.t)).toEqual(["band rehearsal thursday", "group band chat"])
    expect(summary.matches[1]).toMatchObject({ g: 1, dir: "in" })
  })

  it("keeps the latest lines and a spread of the rest", () => {
    const rows = Array.from({ length: 40 }, (_, i) => msg(40 - i, "in", `note number ${i} about rehearsal plans`))
    const summary = summarizePersonTexts(rows, opts)
    expect(summary.lines).toHaveLength(20)
    expect(summary.lines.at(-1)!.t).toContain("note number 39")
    expect(summary.lines[0]!.t).toContain("note number 0")
    expect(summary.directIn).toBe(40)
  })

  it("matches a number written with spaces", () => {
    const wanted = personHandleSet(["+1 (555) 123-0001"])
    expect(messageMatchesPerson(msg(1, "in", "hi", "+15551230001"), wanted)).toBe(true)
    expect(messageMatchesPerson(msg(1, "in", "hi", OTHER), wanted)).toBe(false)
  })

  it("samples both ends", () => {
    const rows = Array.from({ length: 10 }, (_, i) => i)
    expect(evenSample(rows, 3)).toEqual([0, 5, 9])
  })
})
