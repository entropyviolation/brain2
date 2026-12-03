import { describe, expect, it } from "vitest"
import { findCorrections, normLine } from "./find"
import { keptRow, mergeTranscripts, toReplayRun } from "./run"
import { fromChatRows, parseTranscriptText } from "./transcript"

// Paraphrased from the shape of the real export; the person is Marilyn Monroe.
const TIMEOUT = "The model did not finish (timed out after 45s). What your data has on it: ⏎ • Messages and notes: 104 rows."
const EIGHT = `=== Checking Time Until Someone 2026-11-24T16:37:09.789Z
11-24T16:38 YOU: how many minutes until marilyn gets back?
11-24T16:38 bim: ${TIMEOUT}
11-24T16:52 YOU: how many minutes until marilyn gets back?
11-24T16:54 bim: ${TIMEOUT}
11-24T16:53 YOU: what is my name?
11-24T16:54 bim[tell]: Your name is Ada.
11-24T16:55 YOU: how many minutes until marilyn gets back?
11-24T16:55 bim: ${TIMEOUT}
11-24T16:57 YOU: How many minutes until Marilyn gets back
11-24T16:58 bim: ${TIMEOUT}
11-24T17:09 YOU: how many minutes until marilyn gets back?
11-24T17:10 bim: ${TIMEOUT}
11-24T17:10 YOU: how many minutes until marilyn gets back?
11-24T17:11 bim: ${TIMEOUT}
11-24T17:17 YOU: how many minutes until marilyn gets back?
11-24T17:18 bim: ${TIMEOUT}
11-24T17:26 YOU: how many minutes until marilyn gets back? and what do i have to do in the minutes
11-24T17:26 bim: ${TIMEOUT}
11-24T17:34 YOU: need to find another usb-c cable
11-24T17:34 bim[todo-today]: To do today: find another usb-c cable
11-24T17:39 bim{needs_clarify}: How are you feeling right now?
11-24T17:39 YOU: good
11-24T17:39 bim[mood]: Mood: Good from 9:39 AM
11-24T17:39 YOU: undo
11-24T17:40 bim[unknown]: Undid mood: good.
`

const SKIPS = `=== Text Response 2026-11-24T15:12:18.473Z
11-24T15:12 YOU: maybe in llm mode you should not log so much
11-24T15:12 bim[event-log]: Logged: maybe in llm mode you should not log so much · 7:12 AM ⏎  ⏎ 3 steps to confirm.
11-24T15:14 YOU: skip all
11-24T15:14 bim: Skipped. I will not ask about these steps again.
11-24T15:23 YOU: who do i need to text back?
11-24T15:23 bim{error}: Not answered: BIM was closed before this line's turn ran. Send it again.
11-24T15:30 YOU: who do i need to text back?
11-24T15:30 bim[owed]: Marilyn Monroe is waiting on a text (2 h).
11-24T16:11 YOU: who do i need to text back?
11-24T16:12 bim: ${TIMEOUT}
=== OPEN
12-01T15:00 YOU: add to grocery list: sweet potato
12-01T15:00 bim: I read that as 1 filing. ⏎  ⏎ What pulled you away from "help Marilyn with paperwork ASAP"?
12-01T15:00 YOU: skip: help Marilyn with paperwork ASAP
12-01T15:00 bim: Skipped.
`

describe("parseTranscriptText", () => {
  it("reads chats, roles, kinds, statuses and the header's year", () => {
    const msgs = parseTranscriptText(EIGHT)
    expect(msgs[0]).toMatchObject({
      chat: "Checking Time Until Someone",
      role: "you",
      at: Date.UTC(2026, 10, 24, 16, 38),
    })
    expect(msgs[1]!.text).toContain("\n")
    expect(msgs.find((m) => m.kind === "tell")?.text).toBe("Your name is Ada.")
    expect(msgs.find((m) => m.status === "needs_clarify")?.role).toBe("bim")
  })

  it("gives a header with no time the fallback year", () => {
    const msgs = parseTranscriptText(SKIPS, { fallbackYear: 2026 })
    expect(msgs.at(-1)).toMatchObject({
      chat: "OPEN",
      at: Date.UTC(2026, 11, 1, 15, 0),
    })
  })
})

describe("findCorrections", () => {
  const found = findCorrections({ msgs: parseTranscriptText(EIGHT) })

  it("folds a line sent 8 times (one with more after it) into one resend with 8 sends", () => {
    const r = found.filter((c) => c.why === "resend")
    expect(r).toHaveLength(1)
    expect(r[0]!.sends).toHaveLength(8)
    expect(r[0]!.line).toBe("how many minutes until marilyn gets back?")
    expect(r[0]!.got).toContain("timed out")
    expect(r[0]!.expected).toMatch(/sent 8 times in 48 min, every send got the same/)
  })

  it("marks the filing before an undo wrong, never the needs-clarify question as the line", () => {
    const u = found.find((c) => c.why === "undo")!
    expect(u.line).toBe("good")
    expect(u.gotKind).toBe("mood")
    expect(u.expected).toBe("no write here (undone)")
    expect(u.note).toBe("Undid mood: good.")
  })

  it("never counts a one-off line, an undo or a skip as a resend", () => {
    expect(found.some((c) => c.why === "resend" && /name|undo|good/.test(c.line))).toBe(false)
  })

  it("marks the card before skip all and the question before skip: wrong", () => {
    const f = findCorrections({
      msgs: parseTranscriptText(SKIPS, { fallbackYear: 2026 }),
    })
    const skips = f.filter((c) => c.why === "skip")
    expect(skips.map((c) => c.line)).toEqual(["add to grocery list: sweet potato", "maybe in llm mode you should not log so much"])
    expect(skips[1]!.expected).toBe("no card or question here (skip all)")
    expect(skips[0]!.expected).toContain('skipped "help Marilyn with paperwork ASAP"')
  })

  it("ends a resend chain after 30 minutes, and notes the last send's different reply", () => {
    const f = findCorrections({
      msgs: parseTranscriptText(SKIPS, { fallbackYear: 2026 }),
    })
    const r = f.filter((c) => c.why === "resend")
    expect(r).toHaveLength(1)
    expect(r[0]!.sends).toHaveLength(2)
    expect(r[0]!.gotKind).toBe("{error}")
    expect(r[0]!.expected).toContain("the last send got owed")
  })

  it("reads rejected cards (latest verdict wins) and route corrections", () => {
    const f = findCorrections({
      suggestionVerdicts: [
        {
          suggestionId: "a",
          verdict: "rejected",
          reason: "I was not on YouTube",
          at: "2026-10-31T07:00:00Z",
          suggestion: {
            kind: "timeblock",
            title: "youtube",
            evidence: ["Screen Time: YouTube 20 min"],
          },
        },
        {
          suggestionId: "b",
          verdict: "rejected",
          reason: "",
          at: "2026-10-31T07:00:00Z",
        },
        {
          suggestionId: "b",
          verdict: "accepted",
          reason: "",
          at: "2026-10-31T08:00:00Z",
        },
      ],
      routeVerdicts: [
        {
          text: "what books do i own",
          was: "log",
          shouldBe: "ask",
          at: "2026-11-30T10:00:00Z",
        },
      ],
    })
    expect(f.map((c) => c.why)).toEqual(["route", "reject"])
    expect(f[1]).toMatchObject({
      line: "Screen Time: YouTube 20 min",
      got: "timeblock: youtube",
      expected: "not this card: I was not on YouTube",
    })
    expect(f[0]).toMatchObject({ got: "log", expected: "ask" })
  })
})

describe("verdict-replay run", () => {
  it("makes one failing case per correction, sends as neurons, and a kept row", () => {
    const f = findCorrections({ msgs: parseTranscriptText(EIGHT) })
    const run = toReplayRun(f, {
      at: "2026-12-01T00:00:00.000Z",
      sources: ["transcript"],
    })
    expect(run.source).toBe("verdict-replay")
    expect(run.cases).toHaveLength(f.length)
    expect(run.cases.every((c) => c.status === "fail")).toBe(true)
    const resend = run.cases.find((c) => c.tags?.includes("resend"))!
    expect(resend.neurons.map((n) => n.status)).toEqual([...Array(7).fill("error"), "ok"])
    expect(run.summary).toMatchObject({ resend: 1, undo: 1 })
    const kept = keptRow(f[0]!, "2026-12-01T01:00:00.000Z")
    expect(kept).toMatchObject({
      v: 1,
      why: f[0]!.why,
      case: { id: f[0]!.id },
    })
  })

  it("normalizes a line and merges the two exports without overlap", () => {
    expect(normLine("  How many  minutes?? ")).toBe("how many minutes")
    const text = parseTranscriptText(EIGHT)
    const rows = fromChatRows([
      { ts: "2026-11-01T10:00:00Z", role: "you", text: "hi" },
      {
        ts: "2026-11-24T16:38:00Z",
        role: "you",
        text: "how many minutes until marilyn gets back?",
      },
      { ts: "nope", role: "you", text: "x" },
    ])
    const merged = mergeTranscripts(text, rows)
    expect(merged).toHaveLength(text.length + 1)
    expect(merged[0]!.text).toBe("hi")
  })
})
