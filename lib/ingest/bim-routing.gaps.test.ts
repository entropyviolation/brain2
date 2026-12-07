import { describe, expect, it } from "vitest"
import { parseClockAsk } from "@/lib/clock-math"
import { looksLikeQuestion } from "./parse-message"
import { parseLogPayload } from "./parse-tracking-note"
import { readKitchen } from "@/lib/kitchen-bimby/parse"

/**
 * Classes of real BIM lines that route wrong with the model off (replay of
 * 2026-12-06). Each line here is synthetic, in the same class as the real one.
 */

describe("a kitchen chat does not claim lines that are not food", () => {
  const ctx = { kitchen: true, lean: "grocery" as const }
  for (const line of ["the dishes are done", "Carl Jung just got home", "resubmit the form", "remove E8, E9, E10"]) {
    it(line, () => {
      expect(readKitchen(line, ctx)).toBeNull()
    })
  }
  it("still takes a bare food in a grocery chat", () => {
    expect(readKitchen("ponzu", ctx)).not.toBeNull()
  })
})

describe("a clock said about later is not a past event", () => {
  const sent = new Date(2026, 11, 3, 18, 24)
  it("going to clean until 6:51", () => {
    const note = parseLogPayload("going to clean until 6:51", sent)
    if (note && "at" in note) expect(note.at.getTime()).toBeGreaterThanOrEqual(sent.getTime() - 60_000)
    expect(note).toMatchObject({ shape: "range", start: sent })
  })
  // Open design call: a bare clock on a log line is military time ("left home at 3:30"
  // sent in the afternoon is 3:30 AM, pinned in `text-commands.test.ts`). This line has
  // no word that says "later", so it still reads 7:15 AM. Flip to `it` once decided.
  it.fails("walk with Carl Jung at 7:15", () => {
    const note = parseLogPayload("walk with Carl Jung at 7:15", sent)
    if (note && "at" in note) expect(note.at.getTime()).toBeGreaterThanOrEqual(sent.getTime() - 60_000)
  })
})

describe("clock asks without 'how many'", () => {
  it("reads 'minutes until 5:30'", () => {
    expect(parseClockAsk("minutes until 5:30", new Date(2026, 11, 3, 15, 0))).toMatchObject({ kind: "until-clock", unit: "minutes" })
  })
})

describe("a question without a question mark", () => {
  for (const line of ["what time do I shower on average", "what all needs to be done for the poster project", "how much did I sleep and when"]) {
    it(line, () => {
      expect(looksLikeQuestion(line)).toBe(true)
    })
  }
  it("a plain statement is still not a question", () => {
    expect(looksLikeQuestion("what a day with Marilyn Monroe")).toBe(false)
  })
})
