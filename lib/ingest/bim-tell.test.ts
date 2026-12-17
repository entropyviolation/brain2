import { describe, it, expect } from "vitest"
import { findDay, isDecline, parseTell } from "./bim-tell"

// Fri Oct 30 2026, local noon.
const NOW = new Date(2026, 9, 30, 12, 0)

describe("findDay", () => {
  it("reads month names, numbers, and relative words", () => {
    expect(findDay("july 5th", NOW, "past")?.iso).toBe("2026-07-05")
    expect(findDay("the 5th of July", NOW, "past")?.iso).toBe("2026-07-05")
    expect(findDay("7/5", NOW, "past")?.iso).toBe("2026-07-05")
    expect(findDay("yesterday", NOW, "past")?.iso).toBe("2026-10-29")
    expect(findDay("3 weeks ago", NOW, "past")?.iso).toBe("2026-10-09")
    expect(findDay("in 2 days", NOW, "future")?.iso).toBe("2026-11-01")
    expect(findDay("last friday", NOW, "past")?.iso).toBe("2026-10-23")
  })
  it("puts a missing year on the preferred side of today", () => {
    expect(findDay("nov 18th", NOW, "future")?.iso).toBe("2026-11-18")
    expect(findDay("nov 18th", NOW, "past")?.iso).toBe("2025-11-18")
    expect(findDay("march 3", NOW, "future")?.iso).toBe("2027-03-03")
  })
  it("does not read 'may' the verb or a bare month", () => {
    expect(findDay("I may go", NOW, "future")).toBeNull()
    expect(findDay("see you in march", NOW, "future")).toBeNull()
  })
})

describe("parseTell", () => {
  it("last seen, stated", () => {
    expect(parseTell("The last time I saw Marilyn was July 5th", NOW)).toEqual({ kind: "last-seen", who: "Marilyn", date: "2026-07-05" })
    expect(parseTell("I saw Marilyn yesterday", NOW)).toEqual({ kind: "last-seen", who: "Marilyn", date: "2026-10-29" })
  })
  it("last seen, asked", () => {
    expect(parseTell("when was the last time i saw marilyn?", NOW)).toEqual({ kind: "ask-last-seen", who: "marilyn" })
    expect(parseTell("When did I last see Marilyn", NOW)).toEqual({ kind: "ask-last-seen", who: "Marilyn" })
  })
  it("last seen, asked with a second clause: the name stops at it, and owing is answered too", () => {
    expect(parseTell("When did I last see Ada Lovelace, and is there anything I owe them?", NOW)).toEqual({ kind: "ask-last-seen", who: "Ada Lovelace", also: "owed" })
    expect(parseTell("when did i last see carl jung and do i owe him money?", NOW)).toEqual({ kind: "ask-last-seen", who: "carl jung", also: "owed" })
    expect(parseTell("When did I last see Ada Lovelace, and how was it?", NOW)).toEqual({ kind: "ask-last-seen", who: "Ada Lovelace" })
    // Two people joined by "and" stay one name: no clause word follows.
    expect(parseTell("When did I last see Ada and Grace?", NOW)).toEqual({ kind: "ask-last-seen", who: "Ada and Grace" })
  })
  it("overdue", () => {
    expect(parseTell("The Foxtide CDs are extremely overdue and need to be done immediately", NOW)).toEqual({
      kind: "overdue",
      what: "Foxtide CDs",
      severity: "extreme",
    })
    expect(parseTell("taxes are overdue", NOW)).toEqual({ kind: "overdue", what: "taxes", severity: "overdue" })
    expect(parseTell("the invoice needs to be done asap", NOW)).toEqual({ kind: "overdue", what: "invoice", severity: "extreme" })
  })
  it("an urgent word later in a longer line is not an overdue fact about its first noun", () => {
    // Once read "ada" as an overdue task and asked "Which one?" over every item with her name.
    expect(
      parseTell("ada is reallyyyy on me about the engine notes (im multiple weeks behind) really wants the foxtide stuff done now", NOW),
    ).toBeNull()
    expect(parseTell("the band is mad that we are behind on the record", NOW)).toBeNull()
  })
  it("a planned event", () => {
    expect(parseTell("Carl comes home on nov 18th", NOW)).toEqual({ kind: "event", title: "Carl comes home", date: "2026-11-18" })
    expect(parseTell("Dinner with Alan is on nov 20 at 7pm", NOW)).toEqual({ kind: "event", title: "Dinner with Alan", date: "2026-11-20", time: "19:00" })
  })
  it("a countdown command", () => {
    expect(parseTell("create a countdown widget to when carl comes home", NOW)).toEqual({ kind: "countdown", phrase: "carl comes home" })
    expect(parseTell("Make a countdown to the wedding", NOW)).toEqual({ kind: "countdown", phrase: "the wedding" })
  })
  it("leaves ordinary lines alone", () => {
    expect(parseTell("making garlic confit now", NOW)).toBeNull()
    expect(parseTell("went to the dentist on nov 3", NOW)).toBeNull()
    expect(parseTell("I saw a movie yesterday", NOW)?.kind).toBe("last-seen") // the vault decides: no such person falls through
    expect(parseTell("what time is it?", NOW)).toBeNull()
    expect(parseTell("I am late", NOW)).toBeNull()
    // "right now" is an urgent word, but a conditional question is not an overdue task.
    expect(parseTell("if i were to go to the grocery store right now, what should i get? respond with a good approximation of the grocery list", NOW)).toBeNull()
    expect(parseTell("if i were to go to the store right now i would get milk", NOW)).toBeNull()
    expect(parseTell("what should i get right now? make a list", NOW)).toBeNull()
  })
  it("declines", () => {
    expect(isDecline("I don't remember")).toBe(true)
    expect(isDecline("july 5")).toBe(false)
  })
})
