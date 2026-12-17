import { describe, expect, it } from "vitest"
import { answeredElsewhere, carryProposals, chatOrder, confirmRows, healthCounts, isParked, laneSlips, loopReport, mergeLoopSet, missCause, rowRight, type CardRow, type LoopDraft } from "./loop"

const draft = (text: string, extra: Partial<LoopDraft> = {}): LoopDraft => ({
  text,
  ts: "2026-12-03T18:00:00.000Z",
  source: "bim-chat-synced",
  chat: "Test chat",
  reply: "Logged: " + text,
  expectedLane: "",
  expectedAction: "",
  labelConfidence: 0,
  user: "3",
  flags: ["resent"],
  ...extra,
})

const row = (text: string, ok: boolean, extra: Partial<CardRow> = {}): CardRow => ({
  text,
  expected: "todo",
  laneRight: ok,
  actionRight: ok,
  observed: ok ? "todo" : "log",
  reply: "",
  ...extra,
})

describe("carryProposals", () => {
  it("numbers the drafts and takes an earlier night's proposal for the same line", () => {
    const earlier = [draft("text Ada Lovelace back", { proposed: { expectedLane: "todo", expectedAction: "a To Do with the words" }, proposedBy: "claude-nightly" })]
    const out = carryProposals([draft("buy oat milk", { flags: undefined }), draft("text Ada Lovelace back")], earlier)
    expect(out.map((d) => d.n)).toEqual([1, 2])
    expect(out[1].proposed?.expectedLane).toBe("todo")
    expect(out[0].proposed).toBeUndefined()
  })

  it("reads a bare-string expectWrites as a list of one", () => {
    const loose = { expectedLane: "chat", expectedAction: "nothing is logged", expectWrites: "none" } as unknown as LoopDraft["proposed"]
    const out = carryProposals([draft("wait", { proposed: loose })], [])
    expect(out[0].proposed?.expectWrites).toEqual(["none"])
  })
})

describe("confirmRows", () => {
  const drafts = carryProposals(
    [
      draft("text Ada Lovelace back", { proposed: { expectedLane: "todo", expectedAction: "a To Do", expectedChatLane: "keep", expectWrites: ["todo +1 'Ada'"] } }),
      draft("what did Carl Jung say", { proposed: { expectedLane: "nope", expectedAction: "answer" } }),
      draft("no label yet"),
      draft("wait", { proposed: { expectedLane: "", expectedAction: "", skip: true, why: "needs the line before" } }),
    ],
    [],
  )

  it("saves only the proposals that pass the label check, and says why the rest did not", () => {
    const { lines, refused } = confirmRows(drafts, "all", "2026-12-05T12:00:00.000Z")
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ source: "loop", user: "3", expectedLane: "todo", expectedChatLane: "keep", missedAs: "resent", priority: true })
    expect(refused).toEqual([{ n: 2, problems: ["Pick the lane BIM should have taken."] }])
    expect(confirmRows(drafts, [4], "z")).toMatchObject({ lines: [], refused: [], skipped: [4] })
  })

  it("refuses a picked number with no proposal instead of guessing", () => {
    const { lines, refused } = confirmRows(drafts, [3], "2026-12-05T12:00:00.000Z")
    expect(lines).toHaveLength(0)
    expect(refused[0].problems).toEqual(["No label proposed yet."])
  })

  it("never confirms a line twice", () => {
    const done = drafts.map((d) => (d.n === 1 ? { ...d, confirmedAt: "x" } : d))
    expect(confirmRows(done, [1], "y").refused[0].problems).toEqual(["Already confirmed."])
    expect(mergeLoopSet([{ text: "A" }], [{ text: "a " }, { text: "B" }, { text: "b" }])).toEqual([{ text: "A" }, { text: "B" }])
  })
})

describe("laneSlips", () => {
  it("groups misses by cause across lanes, lost lines first, one branch per cause with no date", () => {
    const prev = [row("remind me at 5 to call Marilyn Monroe", true, { expectedChatLane: "remind" })]
    const now = [
      row("remind me at 5 to call Marilyn Monroe", false, { expectedChatLane: "remind", chatLane: "ladder" }),
      row("groc: eggs", false, { expected: "shopping", expectedChatLane: "kitchen", chatLane: "ladder" }),
      row("groc: miso", false, { expected: "shopping", expectedChatLane: "kitchen", chatLane: "list-add", observed: "list" }),
      row("buy tickets", true),
      row("call the bank", false, { writeRight: false, laneRight: true, actionRight: true }),
    ]
    const slips = laneSlips(now, prev, "2026-12-05")
    expect(slips.map((s) => [s.lane, s.lanes, s.failing.length, s.lost.length])).toEqual([
      ["fell-to-log", ["kitchen", "remind"], 2, 1],
      ["other-lane", ["kitchen"], 1, 0],
      ["wrong-write", ["todo"], 1, 0],
    ])
    expect(slips[0].branch).toBe("fix/bim-fell-to-log")
  })

  it("parks a line waiting on a plan slice, and counts a question answered by another lane as right", () => {
    const rows = [
      row("about a thing and another, both at once", false, { waitsOn: "M10", chatLane: "filing", expectedChatLane: "fanout" }),
      row("when am i going home for christmas", true, { expected: "ask", observed: "command", expectedChatLane: "self-ask", chatLane: "today", chatLaneRight: false }),
    ]
    expect(answeredElsewhere(rows[1])).toBe(true)
    expect(rowRight(rows[1])).toBe(true)
    expect(isParked(rows[0])).toBe(true)
    expect(laneSlips(rows, null)).toEqual([])
  })

  it("a declined question is its own cause", () => {
    expect(missCause(row("what was i about to do?", false, { expected: "ask", observed: "declined", chatLane: "ladder" }))).toBe("declined")
  })
})

describe("loopReport", () => {
  it("counts flagged turns since the day, lists labels to confirm, and says when nothing is confirmed yet", () => {
    expect(healthCounts([{ user: "3", at: "2026-12-04T01:00:00Z", reasons: ["undone", "slow"] }, { user: "3", at: "2026-11-01T00:00:00Z", reasons: ["error"] }, { user: "3", at: "2026-12-04T02:00:00Z", reasons: ["undone"], bimby: "operation" }], "2026-12-03")).toEqual([
      { user: "3", flagged: 1, reasons: { undone: 1, slow: 1 } },
    ])
    const md = loopReport({
      day: "2026-12-05",
      since: "2026-12-03",
      draftsFile: "data/bim-test-sets/drafts/2026-12-05-new-lines.jsonl",
      drafts: carryProposals([draft("text Ada Lovelace back", { proposed: { expectedLane: "todo", expectedAction: "a To Do" } })], []),
      health: [],
      card: null,
      slips: [],
      setSize: 0,
    })
    expect(md).toContain("| 1 | 3 | Test chat | resent | text Ada Lovelace back |")
    expect(md).toContain("npm run bim:loop -- --confirm all --drafts 2026-12-05")
    expect(md).toContain("No confirmed lines yet.")
    expect(md).not.toContain("Side BIMBYs")
  })

  it("lists a side BIMBY miss on its own and refuses to confirm it as a BIM lane", () => {
    const md = loopReport({
      day: "2026-12-16",
      since: "2026-12-16",
      draftsFile: "data/bim-test-sets/drafts/2026-12-16-new-lines.jsonl",
      drafts: [],
      health: [
        { user: "3", at: "2026-12-16T12:00:00Z", reasons: ["undone"], text: "all drafts done", reply: "Marked the drafts.", bimby: "operation", subject: "studio" },
        { user: "3", at: "2026-12-16T12:01:00Z", reasons: [], text: "what phase am I on", reply: "Phase two.", bimby: "operation", subject: "studio" },
      ],
      card: null,
      slips: [],
      setSize: 0,
    })
    expect(md).toContain("## Side BIMBYs")
    expect(md).toContain("lib/operation-bimby")
    expect(md).toContain("all drafts done")
    expect(md).toContain("what phase am I on")
    expect(chatOrder([draft("later", { chat: "b", ts: "2026-12-16T12:02:00Z" }), draft("first", { chat: "a", ts: "2026-12-16T12:01:00Z" }), draft("second", { chat: "a", ts: "2026-12-16T12:03:00Z" })]).map((d) => d.text)).toEqual(["first", "second", "later"])
    expect(md).toContain("No flagged turns since then.")
    const side = carryProposals([draft("all drafts done", { bimby: "operation", proposed: { expectedLane: "todo", expectedAction: "ticks them" } })], [])
    expect(confirmRows(side, "all", "2026-12-16T12:00:00Z")).toMatchObject({ lines: [], refused: [{ n: 1, problems: ["This line is the Operation BIMBY. It is not a BIM chat lane."] }] })
  })
})
