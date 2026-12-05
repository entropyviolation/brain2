import { describe, expect, it } from "vitest"
import { parseInstantStatement, parseNoteStatement, type Fact } from "@/lib/ingest/bim-facts"
import { answerClock, clockRows, parseClockAsk } from "./index"

const NOW = new Date(2026, 11, 1, 11, 0) // Dec 1 2026, 11:00 am local

const fact = (draft: Omit<Fact, "id" | "toldAt"> | null, toldAt: Date): Fact => ({ ...draft!, id: "f", toldAt: toldAt.getTime() })

describe("parseClockAsk", () => {
  it("reads the shapes", () => {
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

describe("time left in a period", () => {
  it("counts today through the last day of the year, month, or week", () => {
    expect(answerClock("how many days are left in 2026", NOW)?.text).toBe("31 days left in 2026.")
    expect(answerClock("how many days left this year", NOW)?.text).toBe("31 days left in 2026.")
    expect(answerClock("how many days left in december", NOW)?.text).toBe("31 days left in December.")
    expect(answerClock("how many days left in the week", NOW)?.text).toBe("6 days left in the week.")
    expect(answerClock("how many days of 2026 are left", NOW)?.text).toBe("31 days left in 2026.")
    expect(answerClock("how much time is left in 2026", NOW)?.text).toBe("31 days left in 2026.")
    expect(answerClock("how long left in 2026", NOW)?.text).toBe("31 days left in 2026.")
  })

  it("counts the hours left today, and never says 0 days left today", () => {
    expect(answerClock("how many hours left today", NOW)?.text).toBe("13 hours left today.")
    expect(answerClock("how many days left today", NOW)?.text).toBe("13 hours left today.")
    expect(answerClock("how much time is left today", NOW)?.text).toBe("13 hours left today.")
  })

  it("uses the real clock, not an inclusive count of the whole period", () => {
    const late = new Date(2026, 11, 4, 22, 4) // Friday Dec 4, 10:04 pm
    expect(answerClock("how many days are left in 2026", late)?.text).toBe("28 days left in 2026.")
    expect(answerClock("how many hours left today", late)?.value).toBe(1.9)
  })
})

describe("time until a day", () => {
  it("counts days to holidays, boundaries and a bare year", () => {
    expect(answerClock("how many days until christmas", NOW)?.text).toBe("24 days until Christmas.")
    expect(answerClock("how many days until 2027", NOW)?.text).toBe("31 days until Jan 1, 2027.")
    expect(answerClock("how many days until new year", NOW)?.text).toBe("31 days until New Year.")
    expect(answerClock("how many days until the end of the year", NOW)?.text).toBe("31 days until the end of the year.")
    expect(answerClock("how many days until sunday", NOW)?.text).toBe("5 days until Sunday.")
    expect(answerClock("how many days until december 25", NOW)?.text).toBe("24 days until Dec 25.")
  })

  it("says a day is today rather than counting to 0", () => {
    const xmas = new Date(2026, 11, 25, 9, 0)
    expect(answerClock("how many days until christmas", xmas)?.text).toBe("Christmas is today.")
  })

  it("counts hours to a weekday and clock, taking the next one", () => {
    expect(answerClock("how many hours until sunday 8am", NOW)?.text).toBe("117 hours until Sunday 8:00 am.")
    expect(answerClock("how many hours until 8am on sunday", NOW)?.text).toBe("117 hours until Sunday 8:00 am.")
    expect(answerClock("how many hours until tomorrow at 8am", NOW)?.text).toBe("21 hours until tomorrow 8:00 am.")
    expect(answerClock("how many minutes until midnight", NOW)?.text).toBe("780 minutes (13 hours) until tomorrow 12:00 am.")
  })

  it("keeps today's weekday when its clock is still ahead", () => {
    expect(answerClock("how many hours until sunday 8am", new Date(2026, 11, 6, 6, 0))?.text).toBe("2 hours until 8:00 am.")
    expect(answerClock("how many hours until sunday 8am", new Date(2026, 11, 6, 9, 0))?.value).toBe(167)
  })

  it("reads a part of the day", () => {
    expect(answerClock("how much longer until monday morning", NOW)?.text).toBe("In 6 days (at Monday 9:00 am).")
    expect(answerClock("how many hours until tomorrow morning", NOW)?.text).toBe("22 hours until tomorrow 9:00 am.")
  })

  it("leaves a subject that is not a day to the other lanes", () => {
    expect(parseClockAsk("how many days until my passport arrives", NOW)).toMatchObject({ kind: "until-thing" })
    expect(parseClockAsk("how many days until 2026", NOW)).toMatchObject({ kind: "until-thing" })
  })
})

describe("the clock in front of you", () => {
  it("says the time and the date", () => {
    expect(answerClock("what time is it?", NOW)?.text).toBe("It's 11:00 am.")
    expect(answerClock("what's the time", NOW)?.text).toBe("It's 11:00 am.")
    expect(answerClock("what day is it?", NOW)?.text).toBe("Tuesday, December 1, 2026.")
    expect(answerClock("what's today's date", NOW)?.text).toBe("Tuesday, December 1, 2026.")
  })
})

describe("time until a boundary", () => {
  it("reads the end of a year, month and week, with or without the", () => {
    expect(answerClock("how many days until the end of 2026", NOW)?.text).toBe("31 days until the end of 2026.")
    expect(answerClock("how many days until the end of december", NOW)?.text).toBe("31 days until the end of December.")
    expect(answerClock("how many days until the end of the year", NOW)?.text).toBe("31 days until the end of the year.")
    expect(answerClock("how many days until the new year", NOW)?.text).toBe("31 days until New Year.")
    expect(answerClock("how many days until this weekend", NOW)?.text).toBe("4 days until the weekend.")
  })
})

describe("left until", () => {
  it("reads 'is left until' as until, not as a period", () => {
    expect(answerClock("how much time is left until 2027", NOW)?.text).toBe("31 days until Jan 1, 2027.")
    expect(answerClock("how many hours are left until sunday 8am", NOW)?.text).toBe("117 hours until Sunday 8:00 am.")
  })
})

describe("an unqualified 'left'", () => {
  it("does not guess a period for days, but does for a span or hours", () => {
    expect(parseClockAsk("how many days are left?", NOW)).toBeNull()
    expect(answerClock("how much time is left?", NOW)?.text).toBe("13 hours left today.")
    expect(answerClock("how many hours left?", NOW)?.text).toBe("13 hours left today.")
  })

  it("says a week's last day in days, not as today", () => {
    const sunday = new Date(2026, 11, 6, 10, 0)
    expect(answerClock("how much time is left in the week", sunday)?.text).toBe("1 day left in the week.")
  })
})

describe("left to go in", () => {
  it("reads the period after 'to go'", () => {
    expect(answerClock("how many days are left to go in 2026", NOW)?.text).toBe("31 days left in 2026.")
    expect(answerClock("how much time is left to go in 2026", NOW)?.text).toBe("31 days left in 2026.")
  })
})

describe("a pasted date", () => {
  it("reads a bare ISO date", () => {
    expect(answerClock("how many days until 2026-12-25", NOW)?.text).toBe("24 days until Dec 25.")
  })
})
