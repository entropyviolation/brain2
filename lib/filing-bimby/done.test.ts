import { describe, expect, it } from "vitest"
import { matchTodos } from "./done"
import { claims, readFiling } from "./read"
import type { FilingContext } from "./types"

const now = new Date(2026, 11, 6, 19, 57)
const ctx = (todos: string[]): FilingContext => ({ now, people: [], items: [], habits: [], thread: [], model: "off", todos })

describe("done: a finished thing finds its open to-do", () => {
  it("matches loosely", () => {
    expect(matchTodos("dishes", ["Buy milk", "Do dishes"])).toEqual(["Do dishes"])
    expect(matchTodos("dishes", ["Load the dishwasher"])).toEqual(["Load the dishwasher"])
    expect(matchTodos("dishes", ["Buy milk"])).toEqual([])
  })
  it("proposes closing it at the line's time and claims the line", () => {
    const text = "dishes are done"
    const r = readFiling(text, ctx(["Buy milk", "Do dishes"]))
    const f = r.filings.find((x) => x.file?.as === "close")
    expect(f?.file?.title).toBe("Do dishes")
    expect(f?.title).toContain("7:57pm")
    expect(claims(text, r)).toBe(true)
  })
  it("reads the other phrasings", () => {
    for (const t of ["finished the dishes", "just did the dishes", "done with dishes"]) expect(readFiling(t, ctx(["Do dishes"])).filings.some((x) => x.file?.as === "close")).toBe(true)
  })
  it("asks which when two are equally close", () => {
    const r = readFiling("dishes are done", ctx(["Do dishes", "Do the dishes"]))
    expect(r.choices.length).toBe(2)
  })
  it("proposes nothing when no to-do matches", () => {
    expect(readFiling("dishes are done", ctx(["Buy milk"])).filings.some((x) => x.file?.as === "close")).toBe(false)
  })
})
