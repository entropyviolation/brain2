import { describe, expect, it } from "vitest"
import { formatOverlap, overlapReport, verdictOf } from "./overlap"
import { judgeLine } from "./shadow"

const line = (expected: string, chain: string[], i = 0) => judgeLine({ id: `l${i}`, text: `line ${i}`, expected, chain })

describe("lane overlap (L1)", () => {
  it("counts claimers without the ladder", () => {
    const rep = overlapReport([line("timer", ["timer", "ladder"], 1), line("kitchen", ["list-add", "kitchen", "ladder"], 2), line("room", ["ladder"], 3)])
    expect(rep.all.claimers).toEqual([1, 1, 1, 0])
    expect(rep.all.contestedWrong).toBe(1)
    expect(rep.all.unclaimed).toBe(1)
    expect(rep.byTier.map((g) => g.group)).toEqual(["core", "personal"])
  })

  it("says coverage when lanes rarely compete", () => {
    const rows = Array.from({ length: 10 }, (_, i) => line("timer", ["timer", "ladder"], i))
    expect(overlapReport(rows).verdict).toBe("coverage")
  })

  it("says weights in the middle, and vote when nearly every line has many claimers", () => {
    const mid = [...Array.from({ length: 6 }, (_, i) => line("timer", ["timer", "ladder"], i)), ...Array.from({ length: 4 }, (_, i) => line("kitchen", ["kitchen", "list-add", "ladder"], 10 + i))]
    expect(overlapReport(mid).verdict).toBe("weights")
    const many = Array.from({ length: 10 }, (_, i) => line("kitchen", ["kitchen", "list-add", "room", "ladder"], i))
    expect(overlapReport(many).verdict).toBe("vote")
  })

  it("an empty set is coverage, and the report prints", () => {
    expect(verdictOf(overlapReport([]).all).verdict).toBe("coverage")
    const md = formatOverlap(overlapReport([line("timer", ["timer", "ladder"])]))
    expect(md).toContain("**Verdict: coverage.**")
    expect(md).toContain("| timer (core) |")
  })
})
