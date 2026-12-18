import { describe, expect, it } from "vitest"
import { triageEffect, triageApproveBoard } from "./backlog-triage"
import type { Effect, ReportPlan } from "./types"

const plan = (text: string, effects: Effect[]): ReportPlan => ({
  id: "p1",
  text,
  at: new Date().toISOString(),
  trace: [],
  effects,
})

const fx = (partial: Partial<Effect> & Pick<Effect, "kind" | "title">): Effect => ({
  id: partial.id ?? "e1",
  status: "pending",
  reasoning: partial.reasoning ?? [],
  evidence: partial.evidence ?? [],
  fields: partial.fields ?? [],
  ...partial,
})

describe("backlog-triage", () => {
  it("accepts day-log keeps and rejects habit hits on idea dumps", () => {
    const dump = "more ideas: FOXtide: The Band: 50 EPISODE IDEAS · Go outside · Drink water · Plan the day"
    expect(
      triageEffect(fx({ kind: "day-note", title: "Keep on the 2026-12-15 Day Log: pixar", fields: [{ key: "text", label: "Words", type: "text", value: "pixar" }] }), plan(dump, [])),
    ).toBe("accept")
    expect(triageEffect(fx({ kind: "habit-cell", title: "H2 Go outside" }), plan(dump, []))).toBe("reject")
  })

  it("rejects weak playlistlab activity guesses", () => {
    const effects = fx({
      kind: "timeblock",
      title: "Activity: Playlistlab launch",
      reasoning: ["No length given and nothing tracked to anchor it. I assumed 2 hours."],
      evidence: ["Chrome history 14:34–16:34: no dev visits among 0 pages.", "Work signs 04:34–16:34: none found."],
    })
    expect(triageEffect(effects, plan("have been working on playlistlab launch", []))).toBe("reject")
  })

  it("rejects a question stored as a person note", () => {
    const effects = fx({
      kind: "person-note",
      title: "Note on Hedy",
      fields: [{ key: "note", label: "Note", type: "text", value: "Hedy Lamarr is my friend; what are the dates she texted?" }],
    })
    expect(triageEffect(effects, plan("Hedy Lamarr is my friend; what are the dates she texted?", []))).toBe("reject")
  })

  it("rejects a someone-said wake when a second wake is on the same message", () => {
    const p = plan("carl said i woke up at 2pm", [])
    const w1 = fx({ id: "w1", kind: "file", title: "Tracking · Wake: about 12:28 AM", fields: [{ key: "as", label: "As", type: "select", value: "note" }] })
    const w2 = fx({ id: "w2", kind: "file", title: "Tracking · Wake: about 12:35 AM", fields: [{ key: "as", label: "As", type: "select", value: "note" }] })
    p.effects = [w1, w2]
    expect(triageEffect(w2, p)).toBe("reject")
  })

  it("summarizes a board", () => {
    const plans: Record<string, ReportPlan> = {
      a: plan("spotting", [fx({ id: "c", kind: "cycle", title: "Cycle: spotting" })]),
    }
    const s = triageApproveBoard(plans)
    expect(s.accept).toHaveLength(1)
    expect(s.reject).toHaveLength(0)
  })
})