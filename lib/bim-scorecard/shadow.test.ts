import { describe, expect, it } from "vitest"
import { CATCH_ALL, claimChain, formatShadowReport, judgeLine, laneIndex, shadowReport } from "./shadow"

/** A fake replay: lanes that would take the line, in lane order; the first not blocked answers. */
const takerOf = (wants: string[]) => async (blocked: ReadonlySet<string>) => wants.find((l) => !blocked.has(l))

describe("claimChain", () => {
  it("walks every lane that would take the line, ending at the ladder", async () => {
    expect(await claimChain(takerOf(["notes", "kitchen", CATCH_ALL]))).toEqual(["notes", "kitchen", CATCH_ALL])
  })

  it("stops when no lane is named", async () => {
    expect(await claimChain(takerOf(["notes"]))).toEqual(["notes"])
  })

  it("stops when a blocked lane answers again (the filter did not hold)", async () => {
    expect(await claimChain(async () => "notes")).toEqual(["notes"])
  })

  it("stops at the cap", async () => {
    let n = 0
    expect(await claimChain(async () => `lane-${n++}`, 3)).toHaveLength(3)
  })
})

describe("judgeLine", () => {
  const base = { id: "a", text: "cook fries in beef tallow" }

  it("right when the labelled lane is first", () => {
    const r = judgeLine({ ...base, expected: "kitchen", chain: ["kitchen", CATCH_ALL] })
    expect(r).toMatchObject({ verdict: "right", stolenBy: [], contested: false })
  })

  it("shadowed when an earlier lane takes it first", () => {
    const r = judgeLine({ ...base, expected: "kitchen", chain: ["notes", "timer", "kitchen", CATCH_ALL] })
    expect(r).toMatchObject({ verdict: "shadowed", stolenBy: ["notes", "timer"], contested: true })
  })

  it("unclaimed when the labelled lane never takes it", () => {
    expect(judgeLine({ ...base, expected: "kitchen", chain: ["notes", CATCH_ALL] }).verdict).toBe("unclaimed")
  })

  it("a ladder line is right and not contested", () => {
    expect(judgeLine({ ...base, expected: CATCH_ALL, chain: [CATCH_ALL] })).toMatchObject({ verdict: "right", contested: false })
  })
})

describe("shadowReport", () => {
  const rep = shadowReport([
    { id: "1", text: "Ada Lovelace's tea order", expected: "kitchen", chain: ["notes", "kitchen", CATCH_ALL] },
    { id: "2", text: "Carl Jung dream", expected: "kitchen", chain: ["notes", "kitchen", CATCH_ALL] },
    { id: "3", text: "timer 10 min", expected: "timer", chain: ["timer", "notes", CATCH_ALL] },
    { id: "4", text: "plain log", expected: "dump", chain: [CATCH_ALL] },
  ])

  it("counts verdicts", () => {
    expect(rep.counts).toEqual({ right: 1, shadowed: 2, unclaimed: 1, contested: 3, lines: 4 })
  })

  it("makes a stolen edge from the first lane to the labelled one, and a held edge for a right contested line", () => {
    expect(rep.edges[0]).toEqual({ over: "notes", under: "kitchen", stolen: ["1", "2"], held: [] })
    expect(rep.edges[1]).toEqual({ over: "timer", under: "notes", stolen: [], held: ["3"] })
  })

  it("formats a markdown report with the edge table", () => {
    const md = formatShadowReport(rep, ["Run: test"])
    expect(md).toContain("| 4 | 1 (25%) | 2 (50%) | 1 (25%) | 3 (75%) |")
    expect(md).toContain(`| notes (${laneIndex("notes")}) | kitchen (${laneIndex("kitchen")}) | 2 | 0 |`)
    expect(md).toContain("**timer over notes** (1)")
  })
})

describe("laneIndex", () => {
  it("knows the lane order and the ladder is last", () => {
    expect(laneIndex("hello")).toBe(0)
    expect(laneIndex(CATCH_ALL)).toBeGreaterThan(laneIndex("hello"))
    expect(laneIndex("not-a-lane")).toBe(-1)
  })
})
