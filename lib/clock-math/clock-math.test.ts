import { describe, expect, it } from "vitest"
import { parseInstantStatement, parseNoteStatement, type Fact } from "@/lib/ingest/bim-facts"
import { answerClock, clockRows, parseClockAsk } from "./index"

const NOW = new Date(2026, 11, 1, 11, 0) // Dec 1 2026, 11:00 am local

const fact = (draft: Omit<Fact, "id" | "toldAt"> | null, toldAt: Date): Fact => ({ ...draft!, id: "f", toldAt: toldAt.getTime() })

describe("parseClockAsk", () => {
  it("reads the three shapes", () => {
    expect(parseClockAsk("how many minutes until 3:27?", NOW)).toMatchObject({ kind: "until-clock", unit: "minutes" })
    expect(parseClockAsk("how many minutes until Marilyn gets back?", NOW)).toMatchObject({ kind: "until-thing", subject: "Marilyn gets back" })
    expect(parseClockAsk("how much longer until marilyn gets here?", NOW)).toMatchObject({ kind: "until-thing", unit: "span" })
    expect(parseClockAsk("how many days ago did Marilyn leave for tour?", NOW)).toMatchObject({ kind: "since-thing", unit: "days", subject: "Marilyn leave for tour" })
    expect(parseClockAsk("how long ago did Marilyn leave for tour", NOW)).toMatchObject({ kind: "since-thing", unit: "span" })
    expect(parseClockAsk("how many days until december 25?", NOW)).toMatchObject({ kind: "until-day", unit: "days" })
  })

  it("takes only the first question of a line", () => {
    expect(parseClockAsk("how many minutes until 3:27? create a countdown clock and pin it", NOW)).toMatchObject({ kind: "until-clock" })
  })

  it("leaves other lines alone", () => {
    expect(parseClockAsk("what books do i own?", NOW)).toBeNull()
    expect(parseClockAsk("when does Marilyn get home?", NOW)).toBeNull()
    expect(parseClockAsk("how long has the timer been going?", NOW)).toBeNull()
    expect(parseClockAsk("how many times did i stretch this week", NOW)).toBeNull()
  })
})

describe("answerClock", () => {
  it("counts minutes to a bare clock, taking whichever 3:27 comes first", () => {
    expect(answerClock("how many minutes until 3:27?", NOW)).toMatchObject({ value: 267, text: "267 minutes (4 hours 27 minutes) until 3:27 pm." })
    expect(answerClock("how many minutes until 11:30", NOW)?.text).toBe("30 minutes until 11:30 am.")
    // After 3:27 pm the next 3:27 is tomorrow morning.
    expect(answerClock("how many minutes till 3:27am?", new Date(2026, 11, 1, 23, 27))?.value).toBe(240)
  })

  it("answers how long until a kept moment", () => {
    const rows = clockRows([fact(parseInstantStatement("Marilyn will get home at around 2pm today", NOW), NOW)], [])
    const a = answerClock("how many minutes until Marilyn gets back?", NOW, rows)
    expect(a).toMatchObject({ value: 180, route: "CLOCK · fact · code" })
    expect(a?.text).toBe("180 minutes (3 hours): Marilyn will get home (2:00 pm).")
    expect(answerClock("how much longer until marilyn gets home", NOW, rows)?.text).toBe("In 3 hours (at 2:00 pm).")
  })

  it("leaves a passed told moment to the fact lane, says a passed event passed, and passes when none is kept", () => {
    const rows = clockRows([fact(parseInstantStatement("Marilyn gets home at 10am", new Date(2026, 11, 1, 8)), NOW)], [])
    expect(answerClock("how many minutes until marilyn gets home?", NOW, rows)).toBeNull()
    const ev = clockRows([], [{ title: "Marilyn gets home", date: new Date(2026, 11, 1), startTime: "10:00" }])
    expect(answerClock("how many minutes until marilyn gets home?", NOW, ev)?.text).toBe("That was 60 minutes (1 hour) ago: Marilyn gets home (10:00 am).")
    expect(answerClock("how many minutes until Marilyn gets back?", NOW, [])).toBeNull()
  })

  it("counts days since a kept date", () => {
    const told = new Date(2026, 10, 10, 9)
    const rows = clockRows([fact(parseNoteStatement("remember that Marilyn left for tour on November 10"), told)], [])
    const a = answerClock("how many days ago did Marilyn leave for tour?", NOW, rows)
    expect(a).toMatchObject({ value: 21, route: "CLOCK · note · code" })
    expect(a?.text).toBe("21 days ago: Marilyn left for tour on November 10 (Nov 10).")
    // "yesterday" is read from the day it was told.
    const y = clockRows([fact(parseNoteStatement("remember that Marilyn left for tour yesterday"), told)], [])
    expect(answerClock("how many days since Marilyn left for tour", NOW, y)?.value).toBe(22)
  })

  it("reads calendar events", () => {
    const rows = clockRows([], [
      { title: "Marilyn leaves for tour", date: new Date(2026, 10, 10), isAllDay: true },
      { title: "Dentist", date: new Date(2026, 11, 1), startTime: "15:00" },
    ])
    expect(answerClock("how many days ago did marilyn leave for tour", NOW, rows)?.value).toBe(21)
    expect(answerClock("how many minutes until the dentist?", NOW, rows)?.value).toBe(240)
    // A row known by its day alone is counted in days, never a made-up clock.
    expect(answerClock("how many minutes since marilyn left for tour", NOW, rows)).toMatchObject({ unit: "days", value: 21 })
  })

  it("counts days to a date", () => {
    expect(answerClock("how many days until december 25?", NOW)?.text).toBe("24 days until Dec 25.")
  })
})
