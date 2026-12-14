/**
 * lib/phone-sync/call-blocks.test.ts — Answered calls as Activity blocks, notes, and the transcript focus
 */
import { describe, expect, it } from "vitest"
import { matchCallFocus } from "@/lib/ambient/transcript-nav"
import type { TimeEntry } from "@/lib/time-entries"
import type { TrackScope } from "@/lib/time-tracking-store"
import {
  CALL_PEN_ID,
  CALL_SOURCE_NOTE,
  linkCallsToActivity,
  callLength,
  callNotes,
  callTranscriptFocus,
  isCallEntry,
  withCallPen,
  type CallBlockTargets,
} from "./call-blocks"

const call = (over: Partial<TimeEntry> = {}): TimeEntry => ({
  id: "ps-calls-a-b",
  date: "2026-12-13",
  scopeId: "iphone-calls",
  penId: "iphone-call-ada",
  startMin: 600,
  endMin: 630,
  title: "→ call",
  notes: "Outgoing · Phone · 30 min\n+15551234567\nFrom the iPhone call history.",
  spanId: "ps-calls-a-b",
  generatedBy: { kind: "phone-sync", id: "calls:A" },
  logSource: "phone-sync",
  ...over,
})

const targets = (entries: TimeEntry[], over: Partial<CallBlockTargets> = {}): CallBlockTargets => ({
  entries,
  removedEntryIds: [],
  callsScopeId: "iphone-calls",
  activityScopeId: "activity",
  penId: CALL_PEN_ID,
  nameFor: (id) => (id === "iphone-call-ada" ? "Ada Lovelace" : ""),
  sinceDate: "2026-12-01",
  ...over,
})

describe("callNotes", () => {
  it("says the way, service, length, number and source", () => {
    expect(callNotes({ direction: "out", answered: true, durationSec: 750, service: "facetime-audio", handle: "+15551234567" })).toBe(
      `Outgoing · FaceTime audio · 12 min 30 s\n+15551234567\n${CALL_SOURCE_NOTE}`,
    )
    expect(callNotes({ direction: "in", answered: false, durationSec: 0, handle: "+15551234567" })).toMatch(/^Incoming · missed/)
  })
  it("reads lengths", () => {
    expect(callLength(45)).toBe("45 s")
    expect(callLength(120)).toBe("2 min")
    expect(callLength(3720)).toBe("1 h 2 min")
  })
})

/** Activity rows after linking. */
const link = (t: CallBlockTargets) => linkCallsToActivity(t).entries.filter((e) => e.scopeId === "activity")
const added = (t: CallBlockTargets) => link(t).filter((e) => e.penId === CALL_PEN_ID)

describe("linkCallsToActivity", () => {
  it("paints an answered call on Activity with the person, the call's notes, and the link", () => {
    const out = linkCallsToActivity(targets([call()]))
    const [block, ...rest] = out.entries.filter((e) => e.scopeId === "activity")
    expect(rest).toEqual([])
    expect(block).toMatchObject({
      penId: CALL_PEN_ID,
      startMin: 600,
      endMin: 630,
      title: "Call with Ada Lovelace",
      callId: "calls:A",
      generatedBy: { kind: "phone-sync", id: "calls:A:activity" },
    })
    expect(block!.notes).toContain("Outgoing")
    expect(isCallEntry(block!)).toBe(true)
    expect(out.entries.find((e) => e.id === "ps-calls-a-b")?.activityLinked).toBe(true)
  })

  it("builds notes for an old row that has none", () => {
    const [block] = added(targets([call({ notes: undefined, title: "← call" })]))
    expect(block!.notes).toBe(`Incoming · about 30 min\n${CALL_SOURCE_NOTE}`)
  })

  it("shares painted minutes: the block is cut at the call's edges and the inside piece carries the call pen", () => {
    const host: TimeEntry = { id: "h", date: "2026-12-13", scopeId: "activity", penId: "work", startMin: 590, endMin: 620, title: "Brain2" }
    const rows = link(targets([call(), host])).sort((a, b) => a.startMin - b.startMin)
    expect(rows.map((e) => [e.id, e.penId, e.startMin, e.endMin, e.secondaryPenIds ?? [], e.callId ?? ""])).toEqual([
      ["h", "work", 590, 600, [], ""],
      ["h-call-600", "work", 600, 620, [CALL_PEN_ID], "calls:A"],
      ["ps-calls-a-b-act-620", CALL_PEN_ID, 620, 630, [], "calls:A"],
    ])
    expect(rows[0]!.splitAfter).toBe(true)
    expect(rows[1]!.title).toBe("Brain2")
  })

  it("shares a block inside the call whole, keeping its id", () => {
    const host: TimeEntry = { id: "h", date: "2026-12-13", scopeId: "activity", penId: "work", startMin: 605, endMin: 615 }
    const rows = link(targets([call(), host]))
    expect(rows.find((e) => e.id === "h")).toMatchObject({ startMin: 605, endMin: 615, secondaryPenIds: [CALL_PEN_ID], callId: "calls:A" })
  })

  it("links a call once, and leaves a call whose block was deleted", () => {
    const first = linkCallsToActivity(targets([call()]))
    expect(linkCallsToActivity(targets(first.entries)).entries).toBe(first.entries)
    const blockId = first.entries.find((e) => e.scopeId === "activity")!.id
    expect(added(targets([call()], { removedEntryIds: [blockId] }))).toEqual([])
  })

  it("shares the busy minutes of a call painted before links existed, without painting it twice", () => {
    const old: TimeEntry = { ...added(targets([call({ endMin: 610 })]))[0]!, callId: undefined }
    const host: TimeEntry = { id: "h", date: "2026-12-13", scopeId: "activity", penId: "work", startMin: 610, endMin: 630 }
    const rows = link(targets([call(), old, host]))
    expect(rows.filter((e) => e.penId === CALL_PEN_ID)).toHaveLength(1)
    expect(rows.find((e) => e.id === "h")?.secondaryPenIds).toEqual([CALL_PEN_ID])
  })

  it("skips missed calls, other scopes, and days before the window", () => {
    expect(added(targets([call({ kind: "instant", endMin: 600 })]))).toEqual([])
    expect(added(targets([call({ scopeId: "iphone-texts" })]))).toEqual([])
    expect(added(targets([call({ date: "2026-11-20" })]))).toEqual([])
  })

  it("paints each day's slice of a call past midnight", () => {
    const a = call({ startMin: 1430, endMin: 1440 })
    const b = call({ id: "ps-calls-a-b-1", date: "2026-12-14", startMin: 0, endMin: 5 })
    const out = added(targets([a, b]))
    expect(out.map((e) => e.date)).toEqual(["2026-12-13", "2026-12-14"])
    expect(new Set(out.map((e) => e.generatedBy!.id)).size).toBe(2)
  })
})

describe("withCallPen", () => {
  const activity = (pens: TrackScope["pens"]): TrackScope[] => [{ id: "activity", name: "Activity", pens } as TrackScope]
  it("uses a pen the person already named for calls", () => {
    const got = withCallPen(activity([{ id: "pen-1", name: "phone call", color: "#000" }]))
    expect(got?.penId).toBe("pen-1")
  })
  it("makes the Phone call pen when there is none", () => {
    const got = withCallPen(activity([]))
    expect(got?.penId).toBe(CALL_PEN_ID)
    expect(got?.scopes[0]!.pens.map((p) => p.name)).toEqual(["Phone call"])
  })
})

describe("transcript focus", () => {
  it("finds the call on the shelf by its clock span", () => {
    const focus = callTranscriptFocus(call())
    const day = new Date(2026, 11, 13).getTime()
    expect(focus).toEqual({ from: day + 600 * 60_000, to: day + 630 * 60_000 })
    const shelf = [
      { id: "other", from: day + 700 * 60_000, to: day + 710 * 60_000 },
      { id: "this", from: focus.from + 20_000, to: focus.to },
    ]
    expect(matchCallFocus(shelf, focus)?.id).toBe("this")
  })
})
