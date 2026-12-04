import { beforeEach, describe, expect, it } from "vitest"
import {
  energyLean,
  entriesBetween,
  isVagueEntry,
  parseGoodTimeLine,
  reflectGoodTime,
  sharpenQuestion,
  type GoodTimeEntry,
} from "./good-time"
import { clampGauge, isComplete, previousDashboard, redLights, gaugeHistory, type LifeDashboard } from "./dashboard"
import { useLifeDesignStore } from "./store"
import { applyGoodTime } from "@/lib/ingest/apply-good-time"
import { parseMessage } from "@/lib/ingest/parse-message"

function entry(p: Partial<GoodTimeEntry> & { activity: string }): GoodTimeEntry {
  return { id: p.activity + (p.at ?? ""), at: p.at ?? "2026-12-01T10:00:00.000Z", ...p }
}

describe("parseGoodTimeLine", () => {
  it("reads engagement, signed energy, and flow anywhere on the line", () => {
    expect(parseGoodTimeLine("rewrote the intro e5 +2 flow")).toEqual({
      activity: "rewrote the intro",
      engagement: 5,
      energy: 2,
      flow: true,
    })
    expect(parseGoodTimeLine("e2 budget call drained")).toEqual({ activity: "budget call", engagement: 2, energy: -1 })
  })

  it("keeps an unsigned number in the activity", () => {
    expect(parseGoodTimeLine("read 2 chapters e4")).toEqual({ activity: "read 2 chapters", engagement: 4 })
  })

  it("takes ±0 as neutral and lines under it as the note", () => {
    expect(parseGoodTimeLine("dishes ±0\nwith the radio on")).toEqual({
      activity: "dishes",
      energy: 0,
      note: "with the radio on",
    })
  })

  it("returns null when only marks are given", () => {
    expect(parseGoodTimeLine("e3 +1")).toBeNull()
  })
})

describe("vague entries", () => {
  it("flags stock phrases and clears once an AEIOU answer exists", () => {
    expect(isVagueEntry({ activity: "good meeting" })).toBe(true)
    expect(isVagueEntry({ activity: "rephrased Ada Lovelace's point in the design review" })).toBe(false)
    expect(isVagueEntry({ activity: "good meeting", aeiou: { interaction: "explaining the graph to Carl Jung" } })).toBe(false)
  })

  it("asks an open AEIOU key, rotating by seed", () => {
    const a = sharpenQuestion({}, 0)
    const b = sharpenQuestion({}, 1)
    expect(a.key).toBe("activity")
    expect(b.key).toBe("environment")
    expect(sharpenQuestion({ aeiou: { activity: "x" } }, 0).key).toBe("environment")
  })
})

describe("reflectGoodTime", () => {
  const rows = [
    entry({ activity: "writing", engagement: 5, energy: 2, flow: true, at: "2026-12-01T09:00:00.000Z" }),
    entry({ activity: "email", engagement: 2, energy: -2, at: "2026-12-01T11:00:00.000Z" }),
    entry({ activity: "Writing!", engagement: 3, energy: -1, at: "2026-12-02T09:00:00.000Z" }),
    entry({ activity: "walk", engagement: 4, energy: 1, at: "2026-12-02T18:00:00.000Z" }),
  ]

  it("lists top engaging, top draining, flow, and mixed activities without a total", () => {
    const r = reflectGoodTime(rows)
    expect(r.count).toBe(4)
    expect(r.topEngaging.map((e) => e.activity)).toEqual(["writing", "walk", "Writing!"])
    expect(r.topDraining.map((e) => e.activity)).toEqual(["email", "Writing!"])
    expect(r.flow).toHaveLength(1)
    expect(r.mixed).toEqual([{ activity: "writing", count: 2, gave: 1, drained: 1 }])
    expect(Object.keys(r)).not.toContain("score")
  })

  it("windows entries by time and leans energy only with enough rows", () => {
    const within = entriesBetween(rows, new Date("2026-12-02T00:00:00.000Z"), new Date("2026-12-03T00:00:00.000Z"))
    expect(within.map((e) => e.activity)).toEqual(["Writing!", "walk"])
    expect(energyLean(rows, "writing")).toBeNull()
    expect(energyLean(rows, "writing", 2)).toEqual({ mean: 0.5, count: 2 })
  })
})

describe("life gauges", () => {
  const d = (periodKey: string, gauges: LifeDashboard["gauges"]): LifeDashboard => ({
    id: `week:${periodKey}`,
    period: "week",
    periodKey,
    at: "2026-12-01T00:00:00.000Z",
    gauges,
  })

  it("clamps to quarter steps", () => {
    expect(clampGauge(2.6)).toBe(2.5)
    expect(clampGauge(9)).toBe(4)
    expect(clampGauge(-1)).toBe(0)
  })

  it("flags low gauges and drops since the last week", () => {
    const prev = d("2026-W48", { health: 3, work: 3, play: 2, love: 3 })
    const cur = d("2026-W49", { health: 3, work: 1.75, play: 0.75, love: 3 })
    expect(redLights(cur, prev)).toEqual([
      { area: "work", value: 1.75, drop: 1.25 },
      { area: "play", value: 0.75, drop: 1.25 },
    ])
    expect(isComplete(cur)).toBe(true)
    expect(isComplete(d("2026-W50", { health: 1 }))).toBe(false)
  })

  it("finds the previous dashboard and the history of one area", () => {
    const list = [d("2026-W47", { play: 1 }), d("2026-W49", { play: 3 }), d("2026-W48", { play: 2 })]
    expect(previousDashboard(list, "week", "2026-W49")?.periodKey).toBe("2026-W48")
    expect(gaugeHistory(list, "week", "play").map((h) => h.value)).toEqual([1, 2, 3])
  })
})

describe("gt: verb", () => {
  beforeEach(() => useLifeDesignStore.setState({ goodTime: [], dashboards: [] }))

  it("parses gt: and good time: with the colon required", () => {
    expect(parseMessage("gt: rewrote the intro e5 +2").kind).toBe("good-time")
    expect(parseMessage("Good time: walk +1").kind).toBe("good-time")
    expect(parseMessage("gt").kind).not.toBe("good-time")
  })

  it("saves an entry and asks one AEIOU question for a vague line", () => {
    const now = new Date("2026-12-03T15:00:00.000Z")
    const res = applyGoodTime("good meeting e4 +1", now)
    expect(res.status).toBe("ok")
    const [row] = useLifeDesignStore.getState().goodTime
    expect(row).toMatchObject({ activity: "good meeting", engagement: 4, energy: 1, source: "bim", at: now.toISOString() })
    expect(res.reply).toContain("Good time: good meeting · engaged 4/5 · energy +1")
    expect(res.reply).toContain("Sharper:")
  })

  it("asks for ratings when they are missing and errors on an empty line", () => {
    const res = applyGoodTime("rephrased the opening of the grant letter for Hedy Lamarr")
    expect(res.reply).toContain("Rate it next time")
    expect(res.reply).not.toContain("Sharper:")
    expect(applyGoodTime("  ").status).toBe("error")
  })
})
