/**
 * The standing way in: synced chats read as a transcript, new lines found, a corrected line confirmed as a test line,
 * and the regressions added to a run. Paraphrased lines only.
 */

import { describe, expect, it } from "vitest"
import { findCorrections } from "@/lib/verdict-replay/find"
import { fromSyncedChats, mergeSources, parseTranscriptText } from "@/lib/verdict-replay/transcript"
import { newLines } from "./new-lines"
import { draftLabel, labelProblems, regressionLine, withRegressions } from "./regressions"

const synced = {
  convos: {
    "convo-a": {
      id: "convo-a",
      title: "Errands",
      lines: {
        l2: { at: "2026-12-03T10:00:05.000Z", who: "bim", text: "Logged: who do i owe a text", kind: "event-log", status: "ok", feedback: { mark: "down" } },
        l1: { at: "2026-12-03T10:00:00.000Z", who: "you", text: "who do i owe a text" },
        l3: { at: "2026-12-03T10:02:00.000Z", who: "you", text: "who do i owe a text" },
        l4: { at: "2026-12-03T10:02:03.000Z", who: "bim", text: "Ada Lovelace is waiting on you.", kind: "tell", status: "ok" },
        l5: { at: "2026-12-03T10:03:00.000Z", who: "you", text: "yes" },
        l6: { at: "2026-12-03T10:04:00.000Z", who: "you", text: "x", status: "waiting" },
      },
    },
  },
}

describe("synced chats as a transcript", () => {
  it("reads each chat in time order, a reply's kind, a status that is not ok, and no waiting slot", () => {
    const msgs = fromSyncedChats(synced)
    expect(msgs.map((m) => `${m.role}:${m.text.slice(0, 12)}`)).toEqual([
      "you:who do i owe",
      "bim:Logged: who ",
      "you:who do i owe",
      "bim:Ada Lovelace",
      "you:yes",
    ])
    expect(msgs[1]).toMatchObject({ kind: "event-log" })
    expect(msgs[1]!.status).toBeUndefined()
    expect(fromSyncedChats(null)).toEqual([])
  })

  it("finds the thumbs down in it, and no case for the line sent again", () => {
    const found = findCorrections({ msgs: fromSyncedChats(synced) })
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ why: "down", line: "who do i owe a text", gotKind: "event-log" })
  })

  it("merges an older export, dropping what the synced chats already hold", () => {
    const text = parseTranscriptText(
      ["=== Errands 2026-12-03T09:00:00.000Z", "12-03T10:00 YOU: who do i owe a text", "12-03T09:30 YOU: started laundry"].join("\n"),
    )
    const msgs = mergeSources(fromSyncedChats(synced), text)
    expect(msgs.filter((m) => m.text === "who do i owe a text")).toHaveLength(2)
    expect(msgs.some((m) => m.text === "started laundry")).toBe(true)
    expect(msgs.map((m) => m.i)).toEqual(msgs.map((_, k) => k))
  })
})

describe("new lines", () => {
  it("keeps a line said since the day, once, with its reply; drops answers, secrets and known lines", () => {
    const msgs = mergeSources(fromSyncedChats(synced), [
      { chat: "b", i: 0, at: Date.parse("2026-12-03T11:00:00Z"), role: "you", text: "\\secret the code" },
      { chat: "b", i: 1, at: Date.parse("2026-12-03T11:01:00Z"), role: "you", text: "Started Laundry." },
      { chat: "b", i: 2, at: Date.parse("2026-11-01T11:01:00Z"), role: "you", text: "an old line" },
    ])
    const out = newLines(msgs, { since: Date.parse("2026-11-21"), known: ["started laundry"], source: "test" })
    expect(out.map((d) => d.text)).toEqual(["who do i owe a text"])
    expect(out[0]).toMatchObject({ reply: "Logged: who do i owe a text", replyKind: "event-log", expectedLane: "" })
  })
})

describe("regressions", () => {
  const [c] = findCorrections({ msgs: fromSyncedChats(synced) })

  it("says what is missing before a label can be saved", () => {
    expect(labelProblems({ expectedLane: "", expectedAction: "" })).toHaveLength(2)
    expect(labelProblems({ expectedLane: "ask", expectedAction: "list who waits", expectedChatLane: "nope" })).toHaveLength(1)
    expect(labelProblems({ expectedLane: "ask", expectedAction: "list who waits", expectWrites: ["todo plus one"] })).toHaveLength(1)
    expect(labelProblems({ expectedLane: "ask", expectedAction: "list who waits", expectedChatLane: "owed", expectWrites: ["none"] })).toEqual([])
  })

  it("a corrected route drafts its lane", () => {
    const [r] = findCorrections({ routeVerdicts: [{ text: "pull up the demo item", was: "ladder", shouldBe: "ask", at: "2026-12-03T06:14:25.565Z" }] })
    expect(draftLabel(r!)).toEqual({ expectedLane: "ask", expectedAction: "" })
  })

  it("makes a priority test line that remembers the case", () => {
    const line = regressionLine(c!, { expectedLane: "ask", expectedAction: "list who waits", expectedChatLane: "owed", expectWrites: [" none ", ""] }, "2026-12-04T00:00:00.000Z")
    expect(line).toMatchObject({
      text: "who do i owe a text",
      ts: "2026-12-03T10:00:00.000Z",
      source: "regression",
      expectedChatLane: "owed",
      expectWrites: ["none"],
      priority: true,
      missedAs: "down",
      caseId: c!.id,
    })
  })

  it("adds the regressions a run does not already hold", () => {
    const run = [{ text: "Who do I owe a text" }, { text: "started laundry" }]
    expect(withRegressions(run, [{ text: "who do i owe a text" }, { text: "set a timer" }]).map((l) => l.text)).toEqual([
      "Who do I owe a text",
      "started laundry",
      "set a timer",
    ])
  })
})
