import { describe, expect, it } from "vitest"
import { contentTotals, filterContents, isToday, testContents, type ContentFile, type LastRun } from "./contents"

const files: ContentFile[] = [
  {
    file: "bim-test-sets/2026-12-01-s1.jsonl",
    group: "set",
    rows: [{ text: "add miso to the grocery list", ts: "2026-12-01T14:00:00.000Z", expectedLane: "kitchen", expectedChatLane: "kitchen", expectedAction: "grocery: miso", expectWrites: ["lists +1 grocery 'miso'"], labelConfidence: 0.9 }],
  },
  {
    file: "bim-test-sets/drafts/2026-12-05-new-lines.jsonl",
    group: "draft",
    rows: [{ text: "ada lovelace called about the engine", ts: "2026-12-05T18:00:00.000Z", expectedLane: "", expectedAction: "", reply: "Logged.", flags: ["resent"] }],
  },
  {
    file: "bim-test-sets/2026-12-01-line-checks.jsonl",
    group: "line-checks",
    rows: [{ set: "s2", case: { id: "c1", line: "eggs also milk", parts: [{ lane: "kitchen", room: "tasks", words: ["eggs"] }, { lane: "kitchen", room: "tasks", words: ["milk"] }] } }],
  },
  {
    file: "bim-test-sets/convos/real.jsonl",
    group: "convo",
    rows: [{ id: "undo", title: "File then undo", start: "2026-12-02T10:00:00", turns: [{ text: "add oat milk" }, { text: "undo", expect: { writes: ["lists -1 grocery"] } }] }],
  },
]
const last: Record<string, LastRun> = {
  "add miso to the grocery list": { run: "x-code.json", observed: "log", laneRight: false, actionRight: false, reply: "Logged.", runs: 3, right: 1 },
}

describe("testContents", () => {
  const lines = testContents(files, last, { lines: [{ file: "lib/bim-scorecard/fixture.ts", rows: [{ text: "spent $4 on coffee", ts: "", source: "f", expectedLane: "money", expectedAction: "money: coffee", labelConfidence: 1 }] }], convos: [] })

  it("makes one row per line, check and conversation turn, fixtures last", () => {
    expect(lines.map((l) => l.text)).toEqual(["add miso to the grocery list", "ada lovelace called about the engine", "eggs also milk", "add oat milk", "undo", "spent $4 on coffee"])
    expect(lines[2]!.expectedAction).toContain("2 parts")
    expect(lines[3]!.expectedAction).toBe("context only: not scored")
    expect(lines[4]!.convo).toEqual({ id: "undo", title: "File then undo", turn: 2, of: 2 })
    expect(lines[4]!.expectWrites).toEqual(["lists -1 grocery"])
    expect(lines[5]!.group).toBe("fixture")
  })

  it("joins the last run by text and keeps the draft's own reply", () => {
    expect(lines[0]!.last?.observed).toBe("log")
    expect(lines[1]!.reply).toBe("Logged.")
    expect(lines[1]!.last).toBeUndefined()
  })

  it("filters by today, unlabelled, missed and words", () => {
    const today = "2026-12-05"
    expect(isToday(lines[1]!, today)).toBe(true)
    expect(filterContents(lines, { show: "today", today }).map((l) => l.text)).toEqual(["ada lovelace called about the engine"])
    expect(filterContents(lines, { show: "unlabelled" }).map((l) => l.text)).toEqual(["ada lovelace called about the engine"])
    expect(filterContents(lines, { show: "missed" }).map((l) => l.text)).toEqual(["add miso to the grocery list"])
    expect(filterContents(lines, { q: "MISO" })).toHaveLength(1)
    expect(filterContents(lines, { chatLane: "kitchen" })).toHaveLength(1)
    expect(contentTotals(lines, today)).toMatchObject({ lines: 6, labelled: 5, chatLane: 1, writes: 2, ran: 1, today: 1 })
  })
})
