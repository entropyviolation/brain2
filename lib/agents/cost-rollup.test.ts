/**
 * lib/agents/cost-rollup.test.ts — The cost rollup, from hand-built traces
 *
 * No network. C0 of `docs/AGENT_COST_PLAN.md`.
 */
import { describe, expect, it } from "vitest"
import { modelEvent } from "@/lib/ingest/bim-chat-models"
import { callMark, costRollup, modelTimeClause, timeSplit } from "./cost-rollup"
import { recorder, type Trace } from "./trace"

function turn(lane: string, calls: Array<Record<string, unknown>>): Trace {
  const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: lane, origin: "test" })
  rec.add({ kind: "decision", actor: lane, status: "ok" })
  for (const data of calls) rec.add({ kind: "model-reply", actor: lane, status: "ok", model: "m", data })
  return rec.finish("done")
}

describe("the time split", () => {
  it("keeps reload, prompt and generation on the model-reply, and leaves them off when the call had none", () => {
    const kept = modelEvent(
      { model: "q", task: "route", startedAt: 0, ms: 100, ok: true, loadMs: 10, promptMs: 80, evalMs: 10, tokensIn: 4, tokensOut: 1 },
      "lane",
      100,
    )
    expect(kept.data).toMatchObject({ loadMs: 10, promptMs: 80, evalMs: 10, tokensIn: 4, tokensOut: 1 })
    const bare = modelEvent({ model: "q", task: "route", startedAt: 0, ms: 1, ok: true }, "lane", 1)
    expect(bare.data).not.toHaveProperty("loadMs")
    expect(bare.data).not.toHaveProperty("promptMs")
    expect(bare.data).not.toHaveProperty("evalMs")
  })

  it("says prefix when the prompt is the largest part, and cold when the reload is", () => {
    expect(callMark({ loadMs: 12, promptMs: 1800, evalMs: 40 })).toBe("prefix")
    expect(callMark({ loadMs: 4000, promptMs: 80, evalMs: 20 })).toBe("cold")
    expect(callMark({ loadMs: 10, promptMs: 10, evalMs: 10 })).toBeNull()
    expect(callMark({ loadMs: 5, promptMs: 5, evalMs: 90 })).toBeNull()
    expect(modelTimeClause([{ id: "e", kind: "model-reply", actor: "keep", t0: 0, t1: 1, status: "ok", model: "m", data: { loadMs: 12, promptMs: 1800, evalMs: 40 } }])).toBe(
      "reload 12ms · prompt 1800ms · generated 40ms · prefix",
    )
  })

  it("says nothing for a trace that never reported the split", () => {
    expect(timeSplit(turn("timer", [{}]).events)).toBeNull()
    expect(modelTimeClause(turn("timer", [{}]).events)).toBeNull()
  })
})

describe("costRollup", () => {
  it("rolls one lane: who called a model, the cache share, and the p50 of tokens and time", () => {
    const traces = [
      turn("keep", [{ tokensIn: 100, tokensOut: 10, promptMs: 100, evalMs: 20, cached: true }]),
      turn("keep", [{ tokensIn: 400, tokensOut: 40, promptMs: 400, evalMs: 80 }]),
      turn("keep", [{ tokensIn: 900, tokensOut: 90, promptMs: 900, evalMs: 200 }]),
      turn("keep", []),
      turn("food", [{ tokensIn: 10, tokensOut: 2, promptMs: 50, evalMs: 10 }]),
    ]
    const rows = costRollup(traces)
    expect(rows.map((r) => r.lane)).toEqual(["food", "keep"])
    const keep = rows.find((r) => r.lane === "keep")!
    expect(keep.count).toBe(4)
    expect(keep.modelShare).toBe(0.75)
    expect(keep.cacheShare).toBeCloseTo(1 / 3)
    expect(keep.p50TokensIn).toBe(400)
    expect(keep.p50TokensOut).toBe(40)
    expect(keep.p50PromptMs).toBe(400)
    expect(keep.p50EvalMs).toBe(80)
    expect(rows.find((r) => r.lane === "food")).toMatchObject({ count: 1, modelShare: 1, cacheShare: 0, p50TokensIn: 10, p50PromptMs: 50 })
  })

  it("leaves a code lane's missing numbers out, and a turn no lane took", () => {
    const orphan = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "hi", origin: "test" }).finish("done")
    const code = turn("timer", [])
    expect(costRollup([orphan, code])).toEqual([{ lane: "timer", count: 1, modelShare: 0, cacheShare: 0 }])
  })

  it("sums a turn's calls before the p50, and has nothing to say about an empty list", () => {
    const both = turn("money", [
      { tokensIn: 10, tokensOut: 1, promptMs: 30, evalMs: 5 },
      { tokensIn: 15, tokensOut: 2, promptMs: 70, evalMs: 9, cached: true },
    ])
    expect(costRollup([both])).toEqual([
      { lane: "money", count: 1, modelShare: 1, cacheShare: 0.5, p50TokensIn: 25, p50TokensOut: 3, p50PromptMs: 100, p50EvalMs: 14 },
    ])
    expect(costRollup([])).toEqual([])
  })
})
