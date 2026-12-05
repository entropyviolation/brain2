import { describe, expect, it } from "vitest"
import { daysBack, peelSince, relativeLogDay } from "./log-relative-day"
import { parseLogPayload } from "./parse-tracking-note"

const SENT = new Date("2026-12-04T15:00:00")

describe("log-relative-day", () => {
  it("reads past-day words", () => {
    expect(daysBack("I think I unfollowed yesterday")).toEqual({ days: 1, guess: false })
    expect(daysBack("went to the gym a week ago")).toEqual({ days: 7, guess: false })
    expect(daysBack("saw it a few days ago")).toEqual({ days: 3, guess: true })
    expect(daysBack("2 days ago i cleaned")).toEqual({ days: 2, guess: false })
    expect(daysBack("the day before yesterday")).toEqual({ days: 2, guess: false })
    expect(daysBack("watched yesterday's game")).toBeNull()
    expect(daysBack("going today")).toBeNull()
  })

  it("files the line on that day with the clock unknown", () => {
    expect(relativeLogDay("unfollowed yesterday", SENT)?.at.getDate()).toBe(3)
    const note = parseLogPayload("I think I unfollowed yesterday", SENT)
    expect(note).toMatchObject({ shape: "point", title: "I think I unfollowed yesterday", clockCertainty: "unknown" })
    expect(note && "at" in note && note.at.getDate()).toBe(3)
  })

  it("reads 'since 4:46' as a block to now", () => {
    const s = peelSince("reading since 4:46pm", SENT)
    expect(s?.title).toBe("reading")
    expect(s?.start.getHours()).toBe(16)
    expect(s?.start.getDate()).toBe(3)
    expect(peelSince("reading since 1:30pm", SENT)?.start.getDate()).toBe(4)
    expect(parseLogPayload("reading since 1:30pm", SENT)).toMatchObject({ shape: "range", title: "reading" })
  })
})

describe("hashtag pen", () => {
  it("peels the first hashtag as the pen", async () => {
    const { peelHashtag } = await import("./apply-discrete-event")
    expect(peelHashtag("fixing the router #brain2")).toEqual({ title: "fixing the router", pen: "brain2" })
    expect(peelHashtag("#brain2")).toEqual({ title: "brain2", pen: "brain2" })
    expect(peelHashtag("ate #1 combo")).toBeNull()
    expect(peelHashtag("no tags here")).toBeNull()
  })
})
