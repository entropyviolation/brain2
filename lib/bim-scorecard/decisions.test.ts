import { describe, expect, it } from "vitest"
import type { Trace, TraceEvent } from "@/lib/agents/trace"
import { decisionOf, decisionReport, formatDecisionReport, judgeDecisions, wordOverlap, type Decision } from "./decisions"

const T0 = Date.parse("2026-11-20T10:00:00Z")

function trace(id: string, input: string, atMs: number, events: Partial<TraceEvent>[]): Trace {
  return {
    run: { id, blueprint: { id: "bim-chat", rev: "1" }, input, origin: "app", start: new Date(atMs).toISOString(), end: new Date(atMs + 100).toISOString() },
    events: events.map((e, i) => ({ id: `${id}-${i}`, kind: "decision", actor: "x", t0: 0, t1: 0, status: "pass", ...e }) as TraceEvent),
    cost: { calls: 0, ms: 0, models: {} },
    stop: "done",
    result: { proposals: 0, wrote: [] },
  }
}

const d = (id: string, text: string, at: number, extra: Partial<Decision> = {}): Decision => ({ id, text, at, lane: "kitchen", tier: "personal", router: false, correction: false, ...extra })

describe("decisions (L0)", () => {
  it("reads the lane, its tier, the gate, fan-out, the router and a correction off a Trace", () => {
    const t = trace("a", "add oat milk", T0, [
      { actor: "correct", status: "pass" },
      { actor: "gate", status: "pass", data: { kind: "shopping", p: 0.8, lead: 0.4, acted: true, narrowed: false } },
      { actor: "fanout", status: "pass" },
      { kind: "tool-call", actor: "switchboard:router", status: "ok" },
      { actor: "timer", status: "ok" },
    ])
    const got = decisionOf(t)
    expect(got.lane).toBe("timer")
    expect(got.tier).toBe("core")
    expect(got.gate?.kind).toBe("shopping")
    expect(got.fanout).toBe("pass")
    expect(got.router).toBe(true)
    expect(got.correction).toBe(false)
    expect(decisionOf(trace("b", "no, that was a to-do", T0, [{ actor: "correct", status: "ok" }])).correction).toBe(true)
  })

  it("corrected when the next turn within ten minutes is a correction", () => {
    const js = judgeDecisions([d("1", "add oat milk", T0), d("2", "no that's a to-do", T0 + 5 * 60_000, { correction: true, lane: "correct", tier: "other" })], [], T0 + 3 * 86_400_000)
    expect(js[0].outcome).toBe("corrected")
    expect(js[1].outcome).toBe("left")
  })

  it("not corrected when the correction comes much later", () => {
    const js = judgeDecisions([d("1", "add oat milk", T0), d("2", "no", T0 + 30 * 60_000, { correction: true })], [], T0 + 3 * 86_400_000)
    expect(js[0].outcome).toBe("left")
  })

  it("corrected by a route verdict on the same words within a day", () => {
    const js = judgeDecisions([d("1", "What's left for the trip?", T0)], [{ text: "what's left for the trip", at: T0 + 3_600_000 }], T0 + 3 * 86_400_000)
    expect(js[0].outcome).toBe("corrected")
  })

  it("rephrased when the next turn comes fast with most of the same words", () => {
    const js = judgeDecisions([d("1", "add oat milk to groceries", T0), d("2", "add oat milk to the grocery list", T0 + 20_000)], [], T0 + 3 * 86_400_000)
    expect(js[0].outcome).toBe("rephrased")
    expect(wordOverlap("a b c", "x y z")).toBe(0)
  })

  it("pending while the turn is younger than a day", () => {
    expect(judgeDecisions([d("1", "add oat milk", T0)], [], T0 + 3_600_000)[0].outcome).toBe("pending")
  })

  it("tallies by tier, lane and gate, and prints no line text", () => {
    const js = judgeDecisions(
      [
        d("1", "secret words one", T0, { gate: { kind: "todo", p: 0.9, lead: 0.5, acted: true, narrowed: false } }),
        d("2", "fix", T0 + 60_000, { correction: true, lane: "correct", tier: "other" }),
        d("3", "secret words two", T0 + 3_600_000, { lane: "timer", tier: "core" }),
      ],
      [],
      T0 + 3 * 86_400_000,
    )
    const rep = decisionReport(js)
    expect(rep.all.turns).toBe(3)
    expect(rep.byTier.map((t) => t.group)).toEqual(["core", "personal", "other"])
    expect(rep.byGate).toEqual([{ group: "gate sure", turns: 1, corrected: 1, rephrased: 0, left: 0, pending: 0 }])
    const md = formatDecisionReport(rep)
    expect(md).toContain("| kitchen | 1 | 1 |")
    expect(md).not.toContain("secret")
  })
})
