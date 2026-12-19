import { describe, expect, it } from "vitest"
import { FIXTURE_LINES } from "@/lib/bim-scorecard/fixture"
import { S1_FIXTURE_LINES } from "@/lib/bim-scorecard/fixture-s1"
import { dedupe, rowsOf, type GateRow } from "./data"
import type { LineResult } from "./score"
import { groupTallies, mixedPairs, switchCheck } from "./switch-score"
import { binomCdf, formatSwitchTable, inHoldout, mcnemarExact, rateUpper, splitHoldout, switchVerdict, SWITCH_RULE, tallyFlips, type FlipPair } from "./switch"

const pairs = (spec: [boolean, boolean, number, boolean?][]): FlipPair[] => spec.flatMap(([oldRight, newRight, n, pinned]) => Array.from({ length: n }, () => ({ oldRight, newRight, pinned })))

describe("the frozen holdout", () => {
  it("places a day the same way every time, whatever else is in the set", () => {
    const days = Array.from({ length: 400 }, (_, i) => `2026-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}#${i}`)
    const first = days.map((d) => inHoldout(d))
    expect(days.map((d) => inHoldout(d))).toEqual(first)
    const share = first.filter(Boolean).length / days.length
    expect(share).toBeGreaterThan(0.08)
    expect(share).toBeLessThan(0.22)
  })

  it("spreads real calendar days: about 15% of two months, not none", () => {
    const days = Array.from({ length: 61 }, (_, i) => new Date(Date.UTC(2026, 9, 20 + i)).toISOString().slice(0, 10))
    const held = days.filter((d) => inHoldout(d)).length
    expect(held).toBeGreaterThanOrEqual(4)
    expect(held).toBeLessThanOrEqual(16)
  })

  it("keeps every line of one day on one side, and places undated lines by key", () => {
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => ({ key: `a${i}`, day: `2026-11-${String(1 + i).padStart(2, "0")}` })),
      ...Array.from({ length: 30 }, (_, i) => ({ key: `b${i}`, day: `2026-11-${String(1 + i).padStart(2, "0")}` })),
      { key: "undated" },
    ]
    const { train, holdout } = splitHoldout(rows)
    expect(train.length + holdout.length).toBe(rows.length)
    const heldDays = new Set(holdout.flatMap((r) => (r.day ? [r.day] : [])))
    expect(train.some((r) => r.day && heldDays.has(r.day))).toBe(false)
  })

  it("moves when the salt rotates", () => {
    const days = Array.from({ length: 200 }, (_, i) => `d${i}`)
    expect(days.map((d) => inHoldout(d, 0.15, "other"))).not.toEqual(days.map((d) => inHoldout(d)))
  })
})

describe("the numbers", () => {
  it("binomial CDF at the edges and in the middle", () => {
    expect(binomCdf(-1, 10, 0.5)).toBe(0)
    expect(binomCdf(10, 10, 0.5)).toBe(1)
    expect(binomCdf(0, 3, 0.5)).toBeCloseTo(0.125, 10)
    expect(binomCdf(5, 10, 0.5)).toBeCloseTo(0.623046875, 9)
  })

  it("exact McNemar: six clean wins is p about 0.016", () => {
    expect(mcnemarExact(6, 0)).toBeCloseTo(1 / 64, 10)
    expect(mcnemarExact(0, 0)).toBe(1)
    expect(mcnemarExact(3, 3)).toBeGreaterThan(0.5)
  })

  it("zero flips in 300 lines bounds the rate near 3 / 300", () => {
    expect(rateUpper(0, 300)).toBeCloseTo(1 - Math.pow(0.05, 1 / 300), 6)
    expect(rateUpper(0, 300)).toBeLessThan(0.01)
    expect(rateUpper(5, 100)).toBeGreaterThan(0.05)
    expect(rateUpper(0, 0)).toBe(1)
  })
})

describe("the switch rule", () => {
  it("passes a big clean win with no flips (live count given)", () => {
    const t = tallyFlips(pairs([[true, true, 290], [false, true, 20], [false, false, 10]]))
    expect(t.negative).toBe(0)
    expect(t.positive).toBe(20)
    expect(switchVerdict(t, SWITCH_RULE.minLiveDisagreements)).toEqual({ pass: true, why: [] })
  })

  it("refuses one flip on a pinned line, however good the rest is", () => {
    const t = tallyFlips(pairs([[true, true, 300], [false, true, 40], [true, false, 1, true]]))
    const v = switchVerdict(t, 50)
    expect(v.pass).toBe(false)
    expect(v.why.join(" ")).toContain("pinned")
  })

  it("refuses too few lines, and says live disagreements were not measured", () => {
    const t = tallyFlips(pairs([[true, true, 40], [false, true, 8]]))
    const v = switchVerdict(t)
    expect(v.pass).toBe(false)
    expect(v.why.some((w) => w.includes("needs 300"))).toBe(true)
    expect(v.why).toContain("live disagreements not measured")
  })

  it("refuses better-on-average with too many flips", () => {
    const t = tallyFlips(pairs([[true, true, 300], [false, true, 30], [true, false, 10]]))
    expect(t.newRight).toBeGreaterThan(t.oldRight)
    const v = switchVerdict(t, 50)
    expect(v.pass).toBe(false)
    expect(v.why.some((w) => w.startsWith("flip rate"))).toBe(true)
  })

  it("prints one row per group", () => {
    const t = tallyFlips(pairs([[true, true, 3], [false, true, 1]]))
    const md = formatSwitchTable([{ group: "todo", t }])
    expect(md.split("\n")).toHaveLength(3)
    expect(md).toContain("| todo | 4 |")
  })
})

describe("the switch check on gate rows", () => {
  const row = (lane: string, confidence = 1): GateRow => ({ text: `t ${lane}`, key: `k ${lane} ${Math.random()}`, lane, confidence, source: "t", day: "2026-11-01" })

  it("pairs a line only when the order and the new side both have an answer", () => {
    const results = [
      { row: row("todo"), want: "todo", top: [], gateRight: true, gateActed: true, orderRight: false, mixedRight: true },
      { row: row("todo", 0.3), want: "todo", top: [], gateRight: false, gateActed: false },
    ] as LineResult[]
    const ps = mixedPairs(results)
    expect(ps).toHaveLength(1)
    expect(ps[0].pair).toEqual({ oldRight: false, newRight: true, pinned: true })
  })

  it("groups by kind after an 'all' row, and drops small kinds", () => {
    const items = [...Array.from({ length: 6 }, () => ({ row: row("todo"), pair: { oldRight: true, newRight: true } })), { row: row("ask"), pair: { oldRight: true, newRight: false } }]
    const g = groupTallies(items, 5)
    expect(g.map((x) => x.group)).toEqual(["all", "todo"])
    expect(g[0].t.negative).toBe(1)
  })

  it("runs end to end on the committed fixtures: the holdout is never trained on", () => {
    const rows = dedupe([...rowsOf(FIXTURE_LINES, "fixture"), ...rowsOf(S1_FIXTURE_LINES, "fixture-s1")])
    const c = switchCheck(rows)
    expect(c.trainRows + c.holdoutRows).toBe(rows.length)
    // The fixtures carry no scorecard order, so nothing is compared yet.
    expect(c.coarse[0].t.n).toBe(0)
  })
})
