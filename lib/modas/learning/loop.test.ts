// @vitest-environment jsdom
/**
 * The rest of M6, pure: golden turns, the recall sample, ranking a proposal, the scorecard, the stop rule, distill.
 */
import { describe, expect, it } from "vitest"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import { distillDrafts } from "./distill"
import { goldenFailures } from "./golden"
import { checkDraft, expectedGain, parseProposals, rankForCard } from "./propose"
import { parseRecall, pickRecall, recallPrompt } from "./recall"
import { scoreLine, sensorScore } from "./scorecard"
import { proposalsShouldPause, type ScorePoint } from "./stop"
import { sharesFromVia } from "./outcome"

const sensor = (over: Partial<Sensor> = {}): Sensor => ({
  id: "s", title: "S", kind: "words", spec: "xylophone practice", flags: "", family: "", polarity: "excite", layer: "pattern",
  scope: ["chat"], by: "proposed", status: "proposed", version: 1, createdOn: "2026-12-16", machine: true,
  targets: [{ modaId: "self", weight: 0.5, a: 2, b: 2 }], ...over,
})

describe("golden turns", () => {
  it("fails a sensor that would also read a Told line, and passes one that would not", () => {
    expect(goldenFailures(sensor({ kind: "words", spec: "love" }))).toEqual(expect.arrayContaining(["I love reading Ada Lovelace's notes"]))
    expect(goldenFailures(sensor())).toEqual([])
    expect(goldenFailures(sensor({ kind: "pattern", spec: "(", flags: "i" }))).toEqual(["the pattern does not compile"])
    expect(goldenFailures(sensor({ scope: ["spend"] }))).toEqual([])
  })
})

describe("recall sample", () => {
  it("takes turns across sources, and keeps a label only for a row it was shown", () => {
    const rows = [
      ...Array.from({ length: 4 }, (_, i) => ({ address: `c${i}`, source: "chat", day: `2026-12-1${i}`, text: `chat ${i}` })),
      ...Array.from({ length: 4 }, (_, i) => ({ address: `s${i}`, source: "spend", day: `2026-12-1${i}`, text: `spend ${i}` })),
    ]
    const picked = pickRecall(rows, 4)
    expect(picked.map((r) => r.source)).toEqual(["chat", "spend", "chat", "spend"])
    const prompt = recallPrompt(picked, [{ id: "self", title: "You" }])
    expect(prompt.user).toContain("c0")
    expect(prompt.user).not.toContain("vault")
    const labels = parseRecall({ labels: [{ address: "c0", modaIds: ["self", "nope"] }, { address: "other", modaIds: ["self"] }] }, new Set(["c0"]), new Set(["self"]))
    expect(labels).toEqual([{ address: "c0", modaIds: ["self"] }])
  })
})

describe("proposals", () => {
  it("drops a draft that cannot be a sensor, and ranks at most three that pass the golden turns", () => {
    expect(checkDraft({ title: "Tea", kind: "words", spec: "tea", scope: ["chat"], modaId: "self" })?.kind).toBe("words")
    expect(checkDraft({ title: "Bad", kind: "pattern", spec: "(", scope: ["chat"], modaId: "self" })).toBeNull()
    expect(checkDraft({ title: "Wide", kind: "words", spec: "tea", scope: [], modaId: "self" })).toBeNull()
    expect(parseProposals({ sensors: [{ title: "Tea", kind: "words", spec: "tea", scope: ["chat"], modaId: "self" }, { title: "Tea", kind: "words", spec: "tea", scope: ["chat"], modaId: "self" }] })).toHaveLength(1)
    const ranked = rankForCard([
      { id: "a", gain: 1, golden: 0 },
      { id: "b", gain: 4, golden: 2 },
      { id: "c", gain: 3, golden: 0 },
      { id: "d", gain: 2, golden: 0 },
      { id: "e", gain: 0.5, golden: 0 },
    ])
    expect(ranked.map((r) => r.id)).toEqual(["c", "d", "a"])
    expect(expectedGain(0.5, 4, 1)).toBe(3)
  })
})

describe("scorecard and stop", () => {
  const base = { night: "2026-12-16", promoteYes: 3, promoteNo: 1, hits: 8, misses: 2, shouldWake: 4, caught: 1, modelShould: 0, modelCaught: 0, modelCalls: 1, rows: 10, noModel: 9, silent: 6 }
  it("shows the no-model share only beside a measured recall", () => {
    const scored = sensorScore(base)
    expect(scored.precision).toBeCloseTo(0.8)
    expect(scored.recall).toBeCloseTo(0.25)
    expect(scoreLine(scored)).toContain("no model")
    expect(scoreLine(scored)).toContain("recall")
    const blind = sensorScore({ ...base, shouldWake: 0, caught: 0 })
    expect(blind.recall).toBeNull()
    expect(scoreLine(blind)).not.toContain("no model")
    expect(scoreLine(sensorScore({ ...base, shouldWake: 0, modelShould: 10, modelCaught: 2 }))).toContain("unconfirmed")
  })
  it("pauses only after 30 nights where neither number rose", () => {
    const flat: ScorePoint[] = Array.from({ length: 30 }, (_, i) => ({ night: `2026-11-${String(i + 1).padStart(2, "0")}`, precision: 0.5, recall: 0.4 }))
    expect(proposalsShouldPause(flat)).toBe(true)
    expect(proposalsShouldPause(flat.slice(0, 29))).toBe(false)
    expect(proposalsShouldPause([...flat.slice(0, 29), { night: "2026-12-16", precision: 0.6, recall: 0.4 }])).toBe(false)
    expect(proposalsShouldPause([...flat.slice(0, 29), { night: "2026-12-16", precision: null, recall: 0.4 }])).toBe(false)
  })
})

describe("distill", () => {
  const cue = (address: string, text = "an oboe rehearsal weekly") => ({ address, source: "chat", readerId: "reader", kind: "wants", text, modaId: "self" })
  it("proposes one words sensor after the same accepted lines repeat, and not before", () => {
    const accepted = new Set(["a", "b", "c"])
    const [draft] = distillDrafts([cue("a"), cue("b"), cue("c")], accepted)
    expect(draft).toMatchObject({ kind: "words", scope: ["chat"], modaId: "self", polarity: "excite" })
    expect(draft!.spec.split("\n")).toEqual(["oboe", "rehearsal", "weekly"])
    expect(distillDrafts([cue("a"), cue("b")], accepted)).toEqual([])
    expect(distillDrafts([cue("a"), cue("b"), cue("c", "a short nap")], accepted)).toEqual([])
  })
})

describe("via sensors", () => {
  it("shares the blame evenly when the trace is gone", () => {
    expect(sharesFromVia([{ sensorId: "a", version: 2 }, { sensorId: "b", version: 1 }])).toEqual([
      { sensorId: "a", version: 2, share: 0.5 },
      { sensorId: "b", version: 1, share: 0.5 },
    ])
    expect(sharesFromVia([])).toEqual([])
  })
})
