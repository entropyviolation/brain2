import { describe, expect, it } from "vitest"
import { judgedTotals, judgeRequest, judgeRow, readVerdict, wantsJudge } from "./judge"

describe("the judge", () => {
  it("asks with the line, the turns before, the expectation and what BIM did", () => {
    const req = judgeRequest({ said: "need to fix habit settings", before: [{ who: "you", text: "brain2 :" }], expectation: "Files a Brain2 item about habit settings.", reply: "No habit matches", route: "HABITS", plan: [{ kind: "todo", title: "Fix habit settings", fields: { list: "brain2" } }], diff: ["todo +1"] })
    expect(req.user).toContain("PERSON: brain2 :")
    expect(req.user).toContain("EXPECTATION:\nFiles a Brain2 item")
    expect(req.user).toContain("- todo: Fix habit settings (list=brain2)")
    expect(req.user).toContain("Store change: todo +1")
  })

  it("reads only a well-formed verdict", () => {
    expect(readVerdict({ verdict: "partial", missing: ["the deadline"], wrong: [], why: "half" }, "m", 9)).toMatchObject({ verdict: "partial", missing: ["the deadline"], model: "m" })
    expect(readVerdict({ verdict: "maybe" }, "m", 1)).toBeNull()
    expect(readVerdict("pass", "m", 1)).toBeNull()
  })

  it("a model that is down leaves the row ungraded, never failed", async () => {
    expect(await judgeRow(async () => Promise.reject(new Error("down")), "m", { said: "x", expectation: "y", reply: "z" })).toBeNull()
    expect(await judgeRow(async () => ({ verdict: "pass", missing: [], wrong: [], why: "ok" }), "m", { said: "x", expectation: "y", reply: "z" })).toMatchObject({ verdict: "pass" })
  })

  it("grades long lines and written rubrics, not one-word labels", () => {
    expect(wantsJudge("todo", "add milk")).toBe(false)
    expect(wantsJudge("A To Do with the words, due tomorrow, on the brain2 list.", "add milk")).toBe(true)
    expect(judgedTotals([{ verdict: "pass", missing: [], wrong: [], why: "", model: "m", ms: 1 }, undefined], "m")).toEqual({ pass: 1, partial: 0, fail: 0, model: "m" })
  })
})
