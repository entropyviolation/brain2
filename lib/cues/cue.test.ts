import { describe, expect, it } from "vitest"
import { cueEnded, cuesFor, parseCue, peelUntil } from "./cue"

/** Monday, December 14, 2026. */
const now = new Date(2026, 11, 14, 15, 0, 0)
const day = (iso: string) => {
  const d = new Date(iso)
  return [d.getFullYear(), d.getMonth(), d.getDate()]
}

describe("a cue can end", () => {
  const line = "got 15$ off restaurant food on instacart remind me if im thinking about ordering food"

  it("keeps a limit off the situation, so Friday is not something the next line must say", () => {
    const cue = parseCue(`${line} until Friday`, now)!
    expect(cue.when.toLowerCase()).not.toContain("friday")
    expect(cue.clauses).toEqual([["order", "food"]])
    expect(day(cue.until!)).toEqual([2026, 11, 18])
  })

  it("reads a span, a date, and leaves a phrase that is not a day", () => {
    expect(day(parseCue(`${line} for a week`, now)!.until!)).toEqual([2026, 11, 21])
    expect(day(parseCue(`${line} for 3 days`, now)!.until!)).toEqual([2026, 11, 17])
    expect(day(parseCue(`${line} through Dec 20`, now)!.until!)).toEqual([2026, 11, 20])
    expect(peelUntil("ordering food until I get paid", now).until).toBeUndefined()
    expect(peelUntil("ordering food until I get paid", now).when).toMatch(/paid/)
  })

  it("on that weekday, next Friday is a week out", () => {
    const friday = new Date(2026, 11, 18, 10, 0, 0)
    expect(day(peelUntil("ordering food until Friday", friday).until!)).toEqual([2026, 11, 18])
    expect(day(peelUntil("ordering food until next Friday", friday).until!)).toEqual([2026, 11, 25])
  })

  it("stays quiet after its last day, and still fires on the day itself", () => {
    const cue = { id: "c", at: "", fires: 0, ...parseCue(`${line} until Friday`, now)! }
    const end = Date.parse(cue.until!)
    expect(cueEnded(cue, end)).toBe(false)
    expect(cuesFor([cue], "i need to order food", end).fire).toHaveLength(1)
    expect(cueEnded(cue, end + 1)).toBe(true)
    expect(cuesFor([cue], "i need to order food", end + 1).fire).toHaveLength(0)
  })
})
