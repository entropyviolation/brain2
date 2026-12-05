/**
 * lib/bim-chat-test/bim-chat-test.test.ts — Pairs, export and view helpers for the BIM chat test page
 *
 * Made-up lines only (the repo is public); people from the approved example list.
 */
import { describe, expect, it } from "vitest"
import { chatPairs } from "./pairs.mjs"
import { exportJson, exportMarkdown } from "./export"
import { casesOf, filterPairs, rangeIds, rerunChanged } from "./view"
import type { TestPair, TestRerun } from "./types"

const hub = {
  convos: {
    c1: {
      id: "c1",
      title: "Morning",
      origin: "mac",
      lines: {
        y1: { id: "y1", at: "2026-11-01T09:00:00.000Z", who: "you", text: "call Ada Lovelace tomorrow" },
        b1: { id: "b1", at: "2026-11-01T09:00:02.000Z", who: "bim", text: "Added: call Ada Lovelace", route: "FILE · code", replyTo: "y1" },
        y2: { id: "y2", at: "2026-11-01T09:05:00.000Z", who: "you", text: "what did I eat yesterday", from: "iphone" },
        // An older reply with no `replyTo`: it belongs to the line just before it.
        b2: { id: "b2", at: "2026-11-01T09:05:03.000Z", who: "bim", text: "Toast and tea.", evidence: ["food: toast"], reportId: "r9" },
      },
    },
  },
  kept: {
    c2: {
      id: "c2",
      title: "Gone",
      lines: { y3: { id: "y3", at: "2026-10-30T12:00:00.000Z", who: "you", text: "hello" } },
    },
  },
}

const exportRows = [
  { ts: "2026-10-01T08:00:00.000Z", role: "you", text: "old line", id: "e1" },
  { ts: "2026-10-01T08:00:01.000Z", role: "bim", text: "old reply", id: "e2" },
  // Already on the hub: not shown twice.
  { ts: "2026-11-01T09:00:00.000Z", role: "you", text: "call Ada Lovelace tomorrow", id: "y1" },
]

describe("chatPairs", () => {
  const pairs = chatPairs(hub, exportRows) as TestPair[]

  it("makes one stream, oldest first, from hub, deleted chats and the older export", () => {
    expect(pairs.map((p) => p.id)).toEqual(["e1", "y3", "y1", "y2"])
    expect(pairs.map((p) => p.source)).toEqual(["export", "deleted", "hub", "hub"])
  })

  it("pairs replies by replyTo, else by order, and keeps BIM's line before as lastBim", () => {
    const y1 = pairs.find((p) => p.id === "y1")!
    const y2 = pairs.find((p) => p.id === "y2")!
    expect(y1.replies.map((r) => r.text)).toEqual(["Added: call Ada Lovelace"])
    expect(y2.replies.map((r) => r.text)).toEqual(["Toast and tea."])
    expect(y2.lastBim).toBe("Added: call Ada Lovelace")
    expect(y2.device).toBe("iphone")
    expect(y1.device).toBe("mac")
  })

  it("names the card a reply drew", () => {
    const y2 = pairs.find((p) => p.id === "y2")!
    expect(y2.replies[0]!.cardKind).toBe("report card")
    expect(y2.replies[0]!.evidence).toEqual(["food: toast"])
  })

  it("keeps a line with no reply", () => {
    expect(pairs.find((p) => p.id === "y3")!.replies).toEqual([])
  })
})

const pair: TestPair = {
  id: "y1",
  at: "2026-11-01T09:00:00.000Z",
  text: "call Ada Lovelace tomorrow",
  chatId: "c1",
  chatTitle: "Morning",
  source: "hub",
  replies: [{ id: "b1", at: "2026-11-01T09:00:02.000Z", text: "Added: call Ada Lovelace", route: "FILE · code" }],
}

const rerun = (text: string, extra: Partial<TestRerun> = {}): TestRerun => ({
  id: `r-${text}`,
  at: "2026-12-04T10:00:00.000Z",
  llm: true,
  now: pair.at,
  ms: 1200,
  reply: { id: "x", at: "2026-12-04T10:00:00.000Z", text, route: "TODO · code", writes: ["task: call Ada Lovelace"] },
  steps: [
    { actor: "hello", kind: "decision", status: "pass", ms: 0, depth: 0 },
    { actor: "todo", kind: "lane", status: "ok", ms: 30, depth: 0 },
  ],
  ...extra,
})

describe("export", () => {
  const at = new Date("2026-12-04T12:00:00.000Z")

  it("writes each case: line, reply then, reruns, optimal", () => {
    const md = exportMarkdown([{ pair, reruns: [rerun("Added to Today: call Ada Lovelace")], note: { optimal: "Should file it for tomorrow.", at: at.toISOString() } }], at)
    expect(md).toContain("# BIM chat cases")
    expect(md).toContain("_1 case · exported 2026-12-04 12:00 UTC_")
    expect(md).toContain("**Me:**\n```\ncall Ada Lovelace tomorrow\n```")
    expect(md).toContain("**BIM then** (`FILE · code`):")
    expect(md).toContain("**BIM now** (rerun 2026-12-04 10:00 UTC, LLM on, 1.2s, `TODO · code`):")
    expect(md).toContain("Would have written: task: call Ada Lovelace")
    expect(md).toContain("Steps that took it: todo")
    expect(md).toContain("**Optimal:**\n```\nShould file it for tomorrow.\n```")
  })

  it("says when a rerun failed and fences text that holds backticks", () => {
    const md = exportMarkdown([{ pair: { ...pair, text: "run ```ls```" }, reruns: [rerun("", { error: "worker down", reply: undefined })] }], at)
    expect(md).toContain("failed: worker down")
    expect(md).toContain("````\nrun ```ls```\n````")
  })

  it("writes JSON a script can read", () => {
    const out = JSON.parse(exportJson([{ pair, reruns: [rerun("ok")] }], at))
    expect(out.cases).toHaveLength(1)
    expect(out.cases[0].line).toBe(pair.text)
    expect(out.cases[0].then[0].route).toBe("FILE · code")
    expect(out.cases[0].now[0].steps).toEqual(["hello:pass", "todo:ok"])
    expect(out.cases[0].optimal).toBeUndefined()
  })
})

describe("view", () => {
  const other: TestPair = { ...pair, id: "y2", at: "2026-11-02T09:00:00.000Z", text: "what did Carl Jung say", replies: [] }
  const pairs = [pair, other]

  it("tells a rerun that changed the reply", () => {
    expect(rerunChanged(pair, [rerun("Added: call Ada Lovelace")])).toBe(false)
    expect(rerunChanged(pair, [rerun("Added:   call Ada  Lovelace")])).toBe(false)
    expect(rerunChanged(pair, [rerun("Something else")])).toBe(true)
    expect(rerunChanged(pair, [])).toBe(false)
  })

  it("filters by words and by what a line has", () => {
    expect(filterPairs(pairs, { q: "jung" }).map((p) => p.id)).toEqual(["y2"])
    expect(filterPairs(pairs, { q: "file · code" }).map((p) => p.id)).toEqual(["y1"])
    expect(filterPairs(pairs, { filter: "no-reply" }).map((p) => p.id)).toEqual(["y2"])
    expect(filterPairs(pairs, { filter: "reruns", reruns: { y2: [rerun("x")] } }).map((p) => p.id)).toEqual(["y2"])
    expect(filterPairs(pairs, { filter: "notes", notes: { y1: { optimal: "x", at: "" }, y2: { optimal: " ", at: "" } } }).map((p) => p.id)).toEqual(["y1"])
    expect(filterPairs(pairs, { filter: "changed", reruns: { y1: [rerun("new words")] } }).map((p) => p.id)).toEqual(["y1"])
  })

  it("selects a shift-click range either way", () => {
    expect(rangeIds(["a", "b", "c", "d"], "b", "d")).toEqual(["b", "c", "d"])
    expect(rangeIds(["a", "b", "c", "d"], "c", "a")).toEqual(["a", "b", "c"])
    expect(rangeIds(["a", "b"], "a", "z")).toEqual([])
  })

  it("builds export cases oldest first with their reruns and notes", () => {
    const cases = casesOf(["y2", "y1"], [other, pair], { y1: [rerun("x")] }, { y2: { optimal: "o", at: "" } })
    expect(cases.map((c) => c.pair.id)).toEqual(["y1", "y2"])
    expect(cases[0]!.reruns).toHaveLength(1)
    expect(cases[1]!.note?.optimal).toBe("o")
  })
})
