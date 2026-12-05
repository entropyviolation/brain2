import { describe, expect, it } from "vitest"
import type { LaneSlip, LoopDraft } from "./loop"
import { freshSuggestions, mergeSuggestions, weekByUser, weekReport, type Suggestion } from "./suggestions"

const NOW = Date.parse("2026-12-05T12:00:00Z")
const draft = (text: string, extra: Partial<LoopDraft> = {}): LoopDraft => ({
  text,
  ts: "2026-12-05T01:00:00Z",
  source: "bim-chat-synced",
  chat: "c",
  reply: "Logged",
  expectedLane: "",
  expectedAction: "",
  labelConfidence: 0,
  user: "3",
  flags: ["fell-to-log"],
  ...extra,
})
const slip: LaneSlip = {
  lane: "flight-ask",
  n: 2,
  right: 1,
  lost: ["when do I fly to see Ada Lovelace?"],
  failing: [{ text: "when do I fly to see Ada Lovelace?", expected: "ask", laneRight: false, actionRight: true, observed: "asked", chatLane: "tell", reply: "Do you know when?" }],
  branch: "fix/bim-flight-ask-2026-12-05",
}

describe("freshSuggestions", () => {
  const out = freshSuggestions({
    day: "2026-12-05",
    now: NOW,
    draftFiles: [
      { file: "d.jsonl", drafts: [draft("text Carl Jung back", { n: 1, proposed: { expectedLane: "todo", expectedAction: "a To Do" } }), draft("unlabelled", { n: 2 }), draft("done", { n: 3, proposed: { expectedLane: "todo", expectedAction: "x" }, confirmedAt: "x" })] },
      { file: "older.jsonl", drafts: [draft("all confirmed", { n: 1, proposed: { expectedLane: "todo", expectedAction: "x" }, confirmedAt: "x" })] },
    ],
    health: [
      { user: "3", at: "2026-12-05T01:00:00Z", reasons: ["slow", "resent"], text: "a" },
      { user: "3", at: "2026-12-04T01:00:00Z", reasons: ["slow"] },
      { user: "1", at: "2026-11-01T01:00:00Z", reasons: ["error"] },
    ],
    slips: [slip],
    userOf: () => "3",
  })

  it("makes one label suggestion for the waiting proposals, one per slipping lane, one per user and failure reason this week", () => {
    expect(out.map((s) => [s.id, s.count])).toEqual([
      ["label|d.jsonl", 1],
      ["code-fix|flight-ask", 1],
      ["reliability|3|slow", 2],
    ])
    expect(out[0].lines[0].proposed).toBe('todo · "a To Do"')
    expect(out[1]).toMatchObject({ users: ["3"], lane: "flight-ask", lines: [{ lost: true }] })
  })

  it("keeps a status across nights, refreshes what it saw, and resolves an open one that is gone", () => {
    const kept: Suggestion[] = [
      { ...out[1], status: "queued", branch: "fix/bim-flight-ask-2026-12-04", firstSeen: "2026-12-04", count: 5 },
      { ...out[2], id: "reliability|3|error", status: "open" },
      { ...out[2], id: "reliability|1|slow", status: "dismissed" },
    ]
    const merged = mergeSuggestions(kept, out, "2026-12-05")
    const by = Object.fromEntries(merged.map((s) => [s.id, s]))
    expect(by["code-fix|flight-ask"]).toMatchObject({ status: "queued", branch: "fix/bim-flight-ask-2026-12-04", firstSeen: "2026-12-04", count: 1 })
    expect(by["reliability|3|error"].status).toBe("resolved")
    expect(by["reliability|1|slow"].status).toBe("dismissed")
    expect(by["label|d.jsonl"].status).toBe("open")
  })

  it("rolls the week up per user with no chat lines in it", () => {
    const weeks = weekByUser([{ user: "3", at: "2026-12-05T01:00:00Z", reasons: ["slow"] }, { user: "3", at: "2026-12-01T01:00:00Z", reasons: ["undone"] }], out, NOW)
    expect(weeks[0].perDay.map((d) => d.flagged)).toEqual([0, 0, 1, 0, 0, 0, 1])
    expect(weeks[0].open).toBe(3)
    const md = weekReport(weeks, out, "2026-12-05")
    expect(md).toContain("2 flagged turns")
    expect(md).not.toContain("Carl Jung")
  })
})
