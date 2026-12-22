import { describe, expect, it } from "vitest"
import type { HistoryEntry, VaultSnapshot } from "@/lib/bim-flow/vault-search"
import { answerStats, clock12, clockMean, collectSamples, readStatsQuestion, tryStats } from "./ask"

const NOW = new Date(2026, 11, 3, 18, 53)

const entry = (date: string, startMin: number, endMin: number, pen: string, text = ""): HistoryEntry => ({ date, scope: "activity", pen, startMin, endMin, text })
const at = (y: number, mo: number, d: number, h: number, m: number) => new Date(y, mo, d, h, m).toISOString()

function snap(entries: HistoryEntry[], feed: { at: string; text: string }[] = []): VaultSnapshot {
  return {
    items: [],
    lists: [],
    habits: [],
    scopes: [],
    skipListIds: new Set(),
    history: { entries, feed, logs: [], dayNotes: [], scopeNames: { activity: "Activity" } },
  }
}

describe("readStatsQuestion", () => {
  it("reads the line that was logged on 2026-12-03", () => {
    expect(readStatsQuestion("what time do i shower on average")).toEqual({ measure: "time-of-day", terms: ["shower"] })
  })
  it("reads usual time, length and how often", () => {
    expect(readStatsQuestion("when do I usually wake up?")?.measure).toBe("time-of-day")
    expect(readStatsQuestion("what time do i go to bed")?.measure).toBe("time-of-day")
    expect(readStatsQuestion("how long do my showers usually take")).toEqual({ measure: "duration", terms: ["showers"] })
    expect(readStatsQuestion("how often do i cook")).toEqual({ measure: "frequency", terms: ["cook"] })
    expect(readStatsQuestion("how many times a week do i go to the gym?")).toEqual({ measure: "frequency", terms: ["gym"] })
  })
  it("leaves last-time questions, plans and statements to other lanes", () => {
    expect(readStatsQuestion("how long since i showered")).toBeNull()
    expect(readStatsQuestion("when did i last shower")).toBeNull()
    expect(readStatsQuestion("what time do i need to leave")).toBeNull()
    expect(readStatsQuestion("showered at 9 like usual")).toBeNull()
    expect(readStatsQuestion("what time is it")).toBeNull()
  })
})

describe("clock math", () => {
  it("averages around midnight on the clock face", () => {
    const { mean } = clockMean([23 * 60 + 50, 30])
    expect(clock12(mean)).toBe("12:10 AM")
  })
  it("writes 12-hour clocks", () => {
    expect(clock12(0)).toBe("12:00 AM")
    expect(clock12(12 * 60 + 5)).toBe("12:05 PM")
    expect(clock12(21 * 60 + 40)).toBe("9:40 PM")
  })
})

describe("collectSamples", () => {
  it("joins tracked entries and lines, one sample per happening, and skips plans and questions", () => {
    const s = snap(
      [entry("2026-11-20", 9 * 60, 9 * 60 + 20, "shower"), entry("2026-11-21", 22 * 60, 22 * 60 + 15, "getting ready", "quick shower first")],
      [
        { at: at(2026, 10, 20, 9, 10), text: "getting in the shower" }, // the same shower as the entry
        { at: at(2026, 10, 22, 8, 45), text: "showering" },
        { at: at(2026, 10, 23, 12, 0), text: "need to shower later" },
        { at: at(2026, 10, 24, 12, 0), text: "when did i last shower?" },
        { at: at(2026, 10, 25, 12, 0), text: "shower ideas for the new bathroom" },
        { at: at(2026, 10, 26, 12, 0), text: 'rename this conversation "shower and sleep"' },
        { at: at(2026, 10, 27, 12, 0), text: "carl showering now" },
        { at: at(2026, 10, 28, 12, 0), text: "carl could shower any time" },
      ],
    )
    s.people = [{ id: "p1", title: "Carl Jung", names: ["Carl Jung"] }]
    const got = collectSamples(s, ["shower"], { from: "2026-11-01", to: "2026-12-03", label: "x" })
    expect(got.map((x) => `${x.date} ${x.from}`)).toEqual(["2026-11-20 tracked", "2026-11-21 tracked", "2026-11-22 line"])
  })
})

describe("answerStats", () => {
  const showers = snap([
    entry("2026-11-25", 9 * 60, 9 * 60 + 20, "shower"),
    entry("2026-11-27", 9 * 60 + 30, 9 * 60 + 45, "shower"),
    entry("2026-11-29", 10 * 60, 10 * 60 + 25, "shower"),
    entry("2026-12-01", 8 * 60 + 30, 8 * 60 + 40, "shower"),
  ])

  it("says the usual time with the count, window and rows", () => {
    const a = tryStats("what time do i shower on average", showers, NOW)!
    expect(a.text).toMatch(/^On average you shower around 9:\d\d AM/)
    expect(a.text).toContain("4 times on 4 days in the last 90 days")
    expect(a.text).toContain("4 in the morning")
    expect(a.evidence[0]).toMatch(/^MEAN TIME/)
    expect(a.evidence.some((r) => r.startsWith("2026-12-01 08:30–08:40 · Activity · shower"))).toBe(true)
    expect(a.confidence).toBe("medium")
  })

  it("times a tracked block", () => {
    const a = tryStats("how long do my showers usually take?", showers, NOW)!
    expect(a.text).toMatch(/^Showers: about 18 min on average/)
  })

  it("says how often", () => {
    const a = tryStats("how often do i shower", showers, NOW)!
    expect(a.text).toMatch(/^You shower about 3\.\d times a week/)
    expect(a.text).toContain("Usually 2 days apart, 2 at most")
  })

  it("reaches back a year when the last 90 days are thin, and passes when there is nothing", () => {
    const old = snap([entry("2026-05-01", 600, 620, "shower"), entry("2026-05-03", 610, 630, "shower"), entry("2026-05-05", 620, 640, "shower")])
    expect(tryStats("what time do i usually shower", old, NOW)!.text).toContain("in the last year")
    expect(tryStats("what time do i usually swim", old, NOW)).toBeNull()
  })

  it("keeps a named window", () => {
    const a = answerStats(showers, { measure: "time-of-day", terms: ["shower"] }, "what time did i shower on average this week", NOW)!
    expect(a.text).toContain("this week")
    // Thursday 2026-12-03: this week began Monday 2026-11-30, so only the 2026-12-01 shower counts.
    expect(a.samples).toBe(1)
  })
})

describe("time totals (2026-12-21)", () => {
  it("reads how long have I spent X this week as a total", () => {
    expect(readStatsQuestion("how long have I spent coding this week?")).toEqual({ measure: "total", terms: ["coding"] })
    expect(readStatsQuestion("how much time did I spend on email today")?.measure).toBe("total")
  })
  it("adds tracked blocks and timers, counting an overlap once", () => {
    // NOW is Thu 2026-12-03 18:53. Two coding blocks, one timer that overlaps the second, one older block outside.
    const s = snap([entry("2026-12-01", 600, 660, "coding"), entry("2026-12-02", 840, 900, "coding"), entry("2026-11-20", 600, 700, "coding")])
    const timers = [
      { label: "coding", startedAt: new Date(2026, 11, 2, 14, 30).toISOString(), stoppedAt: new Date(2026, 11, 2, 15, 30).toISOString() },
      { label: "coding", startedAt: new Date(2026, 11, 3, 18, 23).toISOString() },
      { label: "reading", startedAt: new Date(2026, 11, 3, 9, 0).toISOString(), stoppedAt: new Date(2026, 11, 3, 10, 0).toISOString() },
    ]
    const a = tryStats("how long have I spent coding this week?", s, NOW, timers)!
    // 60 (Dec 1) + 14:00–15:30 merged = 90 + running 30 = 180 min.
    expect(a.text).toMatch(/^3h 0m on coding in /)
    expect(a.text).toContain("2 tracked blocks and 2 timers")
    expect(a.evidence[0]).toBe("TOTAL: 3h 0m (180 min)")
  })
})
