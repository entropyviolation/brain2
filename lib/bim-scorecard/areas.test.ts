import { describe, expect, it } from "vitest"
import { acceptLoss, areaCases, checkFloors, floorsFile, formatAreas, raiseFloors } from "./areas"
import type { SavedCard } from "./card"

type Row = SavedCard["rows"][number]
const row = (id: string, lane: string, ok: boolean, more: Partial<Row> = {}): Row =>
  ({ id, text: `line ${id}`, expected: lane, observed: ok ? lane : "log", laneRight: ok, actionRight: ok, invented: [], reply: "", ms: 1, stages: {} as Row["stages"], ...more }) as Row
const card = (rows: Row[], llm = false) => ({ rows, llm, source: "set", variant: "code", at: "2026-12-05T10:00:00Z" }) as Pick<SavedCard, "rows" | "kind" | "llm" | "source" | "variant" | "at">

describe("area floors", () => {
  it("cuts a card into checks, lanes, chat lanes, fields and conversation skills", () => {
    const a = areaCases(card([row("1", "todo", true, { expectedChatLane: "keep", chatLaneRight: true, fieldsExpected: ["mood"], fieldsCaught: [] }), row("2", "kitchen", false, { convo: { id: "c", title: "c", turn: 2, of: 2, tags: ["undo"], before: ["x"] } })]))
    expect(a["lane:todo"]).toEqual({ pass: ["1"], fail: [] })
    expect(a["chat:keep"]?.pass).toEqual(["1"])
    expect(a["field:mood"]?.fail).toEqual(["1"])
    expect(a["convo:undo"]?.fail).toEqual(["2"])
    expect(a["convo turns"]?.fail).toEqual(["2"])
  })

  it("names the area that lost a line it had, even when the total went up", () => {
    const before = raiseFloors(null, card([row("1", "todo", true), row("2", "kitchen", false), row("3", "kitchen", false)]))
    const after = card([row("1", "todo", false), row("2", "kitchen", true), row("3", "kitchen", true)])
    const losses = checkFloors(after, before)
    expect(losses.map((l) => l.area)).toContain("lane:todo")
    expect(losses.find((l) => l.area === "lane:todo")!.lost).toEqual([{ id: "1", text: "line 1" }])
    expect(losses.every((l) => !l.soft)).toBe(true)
    expect(formatAreas(after, before, losses)).toContain("LOST 1")
  })

  it("a new line or a line taken out is not a loss; LLM-on and judge losses are soft", () => {
    const floors = raiseFloors(null, card([row("1", "todo", true, { judge: { verdict: "pass", missing: [], wrong: [], why: "", model: "m", ms: 1 } })]))
    expect(checkFloors(card([row("9", "todo", false)]), floors)).toEqual([])
    const judged = checkFloors(card([row("1", "todo", true, { judge: { verdict: "fail", missing: [], wrong: [], why: "", model: "m", ms: 1 } })]), floors)
    expect(judged.map((l) => [l.area, l.soft])).toEqual([["judge", true], ["judge:todo", true]])
    expect(checkFloors(card([row("1", "todo", false)], true), floors).every((l) => l.soft)).toBe(true)
  })

  it("raising keeps old passes; accepting a loss takes it out", () => {
    const f1 = raiseFloors(null, card([row("1", "todo", true)]))
    const f2 = raiseFloors(f1, card([row("1", "todo", false), row("2", "todo", true)]))
    expect(f2.areas["lane:todo"]!.passing).toEqual(["1", "2"])
    const losses = checkFloors(card([row("1", "todo", false), row("2", "todo", true)]), f2)
    expect(acceptLoss(f2, losses).areas["lane:todo"]!.passing).toEqual(["2"])
    expect(floorsFile("loop.jsonl · vault", "code")).toBe("loop.jsonl_vault.code.json")
  })
})
