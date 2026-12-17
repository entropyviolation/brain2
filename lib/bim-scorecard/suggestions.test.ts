import { describe, expect, it } from "vitest"
import type { LaneSlip, LoopDraft } from "./loop"
import { freshSuggestions, mergeSuggestions, sideSuggestions, weekByUser, weekReport, type Suggestion, shiftSuggestions } from "./suggestions"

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
  lanes: ["flight-ask"],
  n: 2,
  right: 1,
  lost: ["when do I fly to see Ada Lovelace?"],
  failing: [{ text: "when do I fly to see Ada Lovelace?", expected: "ask", laneRight: false, actionRight: true, observed: "asked", chatLane: "tell", reply: "Do you know when?" }],
  branch: "fix/bim-flight-ask-2026-12-05",
}

describe("shiftSuggestions", () => {
  const row = (text: string, extra: Record<string, unknown>) => ({ text, expected: "ask", laneRight: false, actionRight: false, observed: "log", reply: "Logged", ...extra })
  const files = [{ file: "d.jsonl", drafts: [draft("how long until Friday noon", { n: 1, user: "3", proposed: { expectedLane: "ask", expectedAction: "says it", expectedChatLane: "clock" } })] }]
  const base = { firstSeen: "2026-12-09", lastSeen: "2026-12-09", status: "open" as const }

  it("leaves out a line that is right now, and splits code rules from model tuning", () => {
    const out = shiftSuggestions(
      [
        row("how long until Friday noon", { expectedChatLane: "clock", chatLane: "ladder" }),
        row("what did Ada Lovelace talk about at dinner", { expectedChatLane: "heard", chatLane: "ladder" }),
        row("what are my habits", { expectedChatLane: "habits", chatLane: "habits", laneRight: true, actionRight: true }),
        row("what time is it", { expectedChatLane: "clock", chatLane: "list-show", observed: "answer" }),
      ],
      files,
      base,
    )
    expect(out.map((s) => [s.id, s.count])).toEqual([
      ["code-rule|clock", 2],
      ["model-tune|heard", 1],
    ])
    expect(out[0]).toMatchObject({ kind: "code-rule", users: ["1", "3"] })
  })
})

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

  it("aims a flagged side chat at that BIMBY and leaves it out of BIM reliability", () => {
    const side = freshSuggestions({
      day: "2026-12-05",
      now: NOW,
      draftFiles: [],
      health: [
        { user: "3", at: "2026-12-05T01:00:00Z", reasons: ["undone"], text: "all drafts done", reply: "Marked.", bimby: "operation", subject: "studio" },
        { user: "3", at: "2026-12-05T02:00:00Z", reasons: ["error"], text: "a" },
      ],
      slips: [],
    })
    expect(side.find((s) => s.id === "side|operation")).toMatchObject({
      kind: "side",
      lane: "operation",
      detail: expect.stringContaining("lib/operation-bimby"),
      lines: [{ subject: "studio", text: "all drafts done" }],
    })
    expect(side.map((s) => s.id)).toEqual(["reliability|3|error", "side|operation"])
    expect(side[1].title).toContain("1 turn")
    expect(sideSuggestions([{ user: "1", at: "2026-12-05T01:00:00Z", reasons: ["slow"], bimby: "nope" }], { firstSeen: "2026-12-05", lastSeen: "2026-12-05", status: "open" })).toEqual([])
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

  it("never resolves a review suggestion: only the person or the fix task moves it", () => {
    const review: Suggestion = { id: "review|ask-back-on-vague-times", kind: "review", users: ["3"], title: "Ask back on vague times", detail: "d", count: 1, lines: [{ text: "see Carl Jung sometime" }], firstSeen: "2026-12-04", lastSeen: "2026-12-04", status: "open" }
    const merged = mergeSuggestions([review], [], "2026-12-05")
    expect(merged).toEqual([review])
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

describe("a code fix stuck for days", () => {
  it("goes to needs-you with a note after five nights at the same count, and is never dropped", () => {
    const fix = (count: number, firstSeen: string, status: Suggestion["status"] = "open"): Suggestion => ({ id: "code-fix|fell-to-log", kind: "code-fix", users: ["1"], title: "Fix fell-to-log", detail: "", count, lines: [], firstSeen, lastSeen: firstSeen, status })
    const [stuck] = mergeSuggestions([fix(9, "2026-12-10")], [fix(9, "2026-12-16")], "2026-12-16")
    expect(stuck.status).toBe("needs-you")
    expect(stuck.result).toMatch(/6 nights with no progress/)
    const [moving] = mergeSuggestions([fix(9, "2026-12-14")], [fix(9, "2026-12-16")], "2026-12-16")
    expect(moving.status).toBe("open")
  })
})
