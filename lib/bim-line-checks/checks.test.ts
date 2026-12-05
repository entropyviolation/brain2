/**
 * lib/bim-line-checks/checks.test.ts — The scorers and the store diff, without running BIM
 */

import { describe, expect, it } from "vitest"
import { scoreAsk, scoreSplit } from "./checks"
import { diffSnapshots, recordOf, recordsIn, wroteTo, type Snapshot } from "./store-diff"
import { isPicker, questionsIn, type Turn } from "./turn"

const turn = (over: Partial<Turn>): Turn => ({ text: "", reply: "", status: "ok", diff: {}, plan: [], questions: [], picker: false, fields: [], silentDrop: false, ...over })

describe("questionsIn", () => {
  it("counts BIM's question sentences", () => {
    expect(questionsIn("Added 1 to Grocery list.\n\nWhat pulled you away from \"help Marilyn\"?")).toHaveLength(1)
    expect(questionsIn("Logged. How was it? What next?")).toHaveLength(2)
  })
  it("leaves out a question mark inside the person's own quoted words", () => {
    expect(questionsIn("Kept: \"slowcook maybe ?\". Tell me when you ate it.")).toEqual([])
  })
  it("reads a pick-one prompt", () => {
    expect(isPicker("Which mood for “x”?\n1. Great\n2. Good")).toBe(true)
    expect(isPicker("Added 1 to your To Do:\n• one")).toBe(false)
  })
})

describe("store diff", () => {
  it("finds the record a leaf belongs to", () => {
    expect(recordOf("tasks[todo-1].lists[0]=list-a")).toBe("tasks[todo-1]")
    expect(recordOf("scopes[activity].pens[pen-9].name=dishes")).toBe("scopes[activity].pens[pen-9]")
    expect(recordOf("weeklyData.2026-11-28.dance.value=true")).toBe("weeklyData.2026-11-28.dance")
  })
  it("keeps only new leaves and matches values, not paths", () => {
    const before = { tasks: new Set(["tasks[a].title=old"]) } as unknown as Snapshot
    const after = { tasks: new Set(["tasks[a].title=old", "tasks[b].title=Sweet potato", "pens[pen-1].name=x"]) } as unknown as Snapshot
    const diff = diffSnapshots(before, after)
    expect(diff.tasks).toEqual(["tasks[b].title=Sweet potato", "pens[pen-1].name=x"])
    expect(wroteTo(diff, "tasks", ["sweet potato"])).toBe(true)
    expect(wroteTo(diff, "tasks", ["pen"])).toBe(false)
    expect([...recordsIn(diff, "tasks").keys()]).toEqual(["tasks[b]", "pens[pen-1]"])
  })
})

describe("scoreSplit", () => {
  const c = { id: "x", line: "to do: text Marilyn back, text Marilyn's sister back", from: "s2" as const, parts: [
    { lane: "todo", room: "tasks" as const, words: ["text marilyn back"] },
    { lane: "todo", room: "tasks" as const, words: ["sister"] },
  ] }
  it("counts two parts in one record as one part found", () => {
    const r = scoreSplit(c, turn({ diff: { tasks: ["tasks[t1].title=Text Marilyn back, text Marilyn's sister back"] } }))
    expect(r).toMatchObject({ pass: false, found: 1, of: 2 })
  })
  it("passes when each part is its own record, or proposed on a card", () => {
    const r = scoreSplit(c, turn({ diff: { tasks: ["tasks[t1].title=Text Marilyn back"] }, plan: [{ kind: "line", title: "To Do: text Marilyn's sister back" }] }))
    expect(r).toMatchObject({ pass: true, found: 2 })
    expect(r.parts.map((p) => p.found)).toEqual(["written", "proposed"])
  })
})

describe("scoreAsk", () => {
  it("fails a question on a filing", () => {
    const r = scoreAsk({ id: "x", line: "add to grocery list: sweet potato", expect: { ask: "no" }, from: "s3" }, turn({ diff: { tasks: ["tasks[b].title=Sweet potato"] }, questions: ["What pulled you away?"] }))
    expect(r).toMatchObject({ pass: false, filing: true, asked: 1 })
    expect(r.reason).toContain("on a filing")
  })
  it("passes a question about the expected thing, and holds a cap", () => {
    expect(scoreAsk({ id: "y", line: "", expect: { ask: "yes", about: "Marilyn" }, from: "s3" }, turn({ questions: ["Which Marilyn?"] })).pass).toBe(true)
    expect(scoreAsk({ id: "z", line: "", expect: { ask: "max", max: 3 }, from: "s3" }, turn({ questions: ["a?", "b?", "c?", "d?"] })).pass).toBe(false)
  })
})
