/**
 * lib/ingest/log-line-time.test.ts — clock and US-date peel on log and switch lines
 */
import { describe, expect, it } from "vitest"
import { LOG_CLOCK_SRC, parseLogClockToken, parseLogWhen, peelLogLineWhen, peelLogRange } from "./log-line-time"
import { EXPECTED_CLOCK_PATTERN } from "./times"

const SENT = new Date(2026, 9, 14, 15, 42, 30)

function hm(d: Date | null): string | null {
  if (!d) return null
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`
}

describe("LOG_CLOCK_SRC", () => {
  it("is the shared expected-clock pattern", () => {
    expect(LOG_CLOCK_SRC).toBe(EXPECTED_CLOCK_PATTERN)
  })
})

describe("parseLogClockToken", () => {
  it.each([
    ["12:04", 12 * 60 + 4],
    ["18:37", 18 * 60 + 37],
    ["1:00", 60],
    ["1pm", 13 * 60],
    ["1:00pm", 13 * 60],
    ["1 PM", 13 * 60],
    ["1:00 PM", 13 * 60],
    ["1:00 p.m.", 13 * 60],
    ["7:15am", 7 * 60 + 15],
    ["12am", 0],
    ["12pm", 12 * 60],
  ])("reads %s as %i minutes", (raw, minutes) => {
    expect(parseLogClockToken(raw)).toBe(minutes)
  })

  it("returns null for words and empty input", () => {
    expect(parseLogClockToken("")).toBeNull()
    expect(parseLogClockToken("lunch")).toBeNull()
  })

  it("returns null for a token that carries a date", () => {
    expect(parseLogClockToken("7/4/26 1pm")).toBeNull()
  })
})

describe("parseLogWhen", () => {
  it("empty or whitespace is the send time, as a new Date", () => {
    const at = parseLogWhen("   ", SENT)
    expect(at?.getTime()).toBe(SENT.getTime())
    expect(at).not.toBe(SENT)
  })

  it("a bare integer is not a clock", () => {
    expect(parseLogWhen("7", SENT)).toBeNull()
    expect(parseLogWhen("at 7", SENT)).toBeNull()
    expect(parseLogWhen("12", SENT)).toBeNull()
  })

  it("a bare integer beside a date is not a clock either", () => {
    expect(parseLogWhen("7/4/26 7", SENT)).toBeNull()
  })

  it("a military clock lands on the send day, seconds zeroed", () => {
    const at = parseLogWhen("18:37", SENT)!
    expect(hm(at)).toBe("2026-10-14 18:37")
    expect(at.getSeconds()).toBe(0)
    expect(at.getMilliseconds()).toBe(0)
  })

  it("strips a leading `at`", () => {
    expect(hm(parseLogWhen("at 1pm", SENT))).toBe("2026-10-14 13:00")
    expect(hm(parseLogWhen("AT 9:05", SENT))).toBe("2026-10-14 9:05")
  })

  it("a date with no clock keeps the send hour and minute", () => {
    expect(hm(parseLogWhen("7/4/26", SENT))).toBe("2026-7-4 15:42")
    expect(hm(parseLogWhen("7/4/2026", SENT))).toBe("2026-7-4 15:42")
  })

  it("a date plus a clock, with or without `at`", () => {
    expect(hm(parseLogWhen("7/4/26 1pm", SENT))).toBe("2026-7-4 13:00")
    expect(hm(parseLogWhen("7/4/26 at 1pm", SENT))).toBe("2026-7-4 13:00")
  })

  it("midnight clock 0:00 is the start of the send day", () => {
    expect(hm(parseLogWhen("0:00", SENT))).toBe("2026-10-14 0:00")
  })

  it("collapses inner whitespace", () => {
    expect(hm(parseLogWhen("  at   1:00   pm ", SENT))).toBe("2026-10-14 13:00")
  })

  it("returns null for unrelated words", () => {
    expect(parseLogWhen("whenever", SENT)).toBeNull()
  })

  it("a month-end date lands on that day", () => {
    expect(hm(parseLogWhen("2/28/2027 23:59", SENT))).toBe("2027-2-28 23:59")
    expect(hm(parseLogWhen("12/31/26 0:30", SENT))).toBe("2026-12-31 0:30")
  })
})

describe("peelLogLineWhen", () => {
  it("empty or whitespace is null", () => {
    expect(peelLogLineWhen("", SENT)).toBeNull()
    expect(peelLogLineWhen("   ", SENT)).toBeNull()
  })

  it("a line with no time is null", () => {
    expect(peelLogLineWhen("walked the dog", SENT)).toBeNull()
  })

  it("a trailing bare integer is kept in the title (null peel)", () => {
    expect(peelLogLineWhen("ran 5", SENT)).toBeNull()
  })

  it("peels `at <clock>`", () => {
    const got = peelLogLineWhen("walked the dog at 7:30am", SENT)!
    expect(got.title).toBe("walked the dog")
    expect(hm(got.at)).toBe("2026-10-14 7:30")
  })

  it("peels a bare clock suffix", () => {
    const got = peelLogLineWhen("lunch 12:04", SENT)!
    expect(got.title).toBe("lunch")
    expect(hm(got.at)).toBe("2026-10-14 12:04")
  })

  it("peels a date plus clock", () => {
    const got = peelLogLineWhen("dentist 7/4/26 1pm", SENT)!
    expect(got.title).toBe("dentist")
    expect(hm(got.at)).toBe("2026-7-4 13:00")
  })

  it("peels a date, `at`, then clock", () => {
    const got = peelLogLineWhen("dentist 7/4/26 at 1:00 p.m.", SENT)!
    expect(got.title).toBe("dentist")
    expect(hm(got.at)).toBe("2026-7-4 13:00")
  })

  it("peels `at <clock> <date>`", () => {
    const got = peelLogLineWhen("dentist at 1pm 7/4/2026", SENT)!
    expect(got.title).toBe("dentist")
    expect(hm(got.at)).toBe("2026-7-4 13:00")
  })

  it("peels `<clock> <date>`", () => {
    const got = peelLogLineWhen("dentist 13:00 7/4/26", SENT)!
    expect(got.title).toBe("dentist")
    expect(hm(got.at)).toBe("2026-7-4 13:00")
  })

  it("peels a date only, keeping the send clock", () => {
    const got = peelLogLineWhen("dentist 7/4/26", SENT)!
    expect(got.title).toBe("dentist")
    expect(hm(got.at)).toBe("2026-7-4 15:42")
  })

  it("keeps the title's own inner spacing", () => {
    const got = peelLogLineWhen("  coffee  with   Ada at 9:00 ", SENT)!
    expect(got.title).toBe("coffee  with   Ada")
  })

  it("keeps unicode in the title", () => {
    const got = peelLogLineWhen("café crème at 8am", SENT)!
    expect(got.title).toBe("café crème")
    expect(hm(got.at)).toBe("2026-10-14 8:00")
  })

  it("a clock alone with no title is null", () => {
    expect(peelLogLineWhen("1pm", SENT)).toBeNull()
  })

  it("`at <clock>` alone has no title and is null", () => {
    expect(peelLogLineWhen("at 1pm", SENT)).toBeNull()
  })
})

describe("peelLogRange", () => {
  it("peels a military range", () => {
    expect(peelLogRange("reading 7:30 - 7:45")).toEqual({ title: "reading", startMin: 450, endMin: 465 })
  })

  it("peels a meridian range with an en dash", () => {
    expect(peelLogRange("meeting 1:00 p.m. – 2:00 p.m.")).toEqual({ title: "meeting", startMin: 780, endMin: 840 })
  })

  it("peels an em dash with no spaces", () => {
    expect(peelLogRange("nap 13:00—13:30")).toEqual({ title: "nap", startMin: 780, endMin: 810 })
  })

  it("keeps an end before the start as given (crossing midnight is the caller's call)", () => {
    expect(peelLogRange("party 23:00 - 1:00")).toEqual({ title: "party", startMin: 1380, endMin: 60 })
  })

  it("returns null with no range", () => {
    expect(peelLogRange("reading 7:30")).toBeNull()
    expect(peelLogRange("")).toBeNull()
    expect(peelLogRange("7:30 - 7:45")).toBeNull()
  })

  it("bare integers are not a range", () => {
    expect(peelLogRange("pages 7 - 9")).toBeNull()
  })
})
