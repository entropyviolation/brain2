// @vitest-environment jsdom
/**
 * lib/selves/selves.test.ts — Selves over time and the Mirror (S13), on demo fiction
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { claimFields, type ClaimItemLike, type ClaimProposal } from "@/lib/self-image/claim"
import type { StreamRow } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { readSelfAsk } from "@/lib/self-ask/read"
import { trySelfAsk } from "@/lib/self-ask/run"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { forgetBetweenTurns } from "@/lib/ingest/bim-chat-memory"
import { answerChangedSince, answerWasLike } from "./ask"
import { frameOf, interpretiveWord, mirrorDue, mirrorLines, type MirrorLine } from "./mirror"
import { backfillSnapshots, diffLines, selfDiff, snapshotLines, snapshotOf } from "./snapshot"
import { keepSnapshots, useSelvesStore } from "./store"
import { revisionProposal } from "./act"
import { monthFromPhrase } from "./when"

const NOW = new Date(2026, 11, 13, 12)
const TODAY = "2026-12-13"

function claim(id: string, p: Omit<ClaimProposal, "supportedBy"> & { supportedBy?: string[]; until?: string; status?: string }): ClaimItemLike {
  const f = claimFields({ supportedBy: [`block:${id}-1@2026-01-01`, `activity:${id}-2`, `message:bim:${id}`], ...p })
  if (p.until) f.attributes[CLAIM_ATTR.until] = p.until
  if (p.status) f.attributes[CLAIM_ATTR.status] = p.status
  return { id, title: p.text, type: CLAIM_TYPE_ID, ...f }
}

/** Demo fiction: one person's year of claims. */
const ITEMS: ClaimItemLike[] = [
  claim("linen", { text: "Chose linen over wool 7 of 9 times", me: "material", face: "lived", kind: "likes", order: "counted", by: "derived", seenFirst: "2026-09-02", seenLast: "2026-12-01" }),
  claim("run", { text: "Ran before 8 on 12 of 30 days", me: "spiritual", face: "lived", kind: "pattern", order: "counted", by: "derived", seenFirst: "2025-11-01", seenLast: "2026-04-20" }),
  claim("ada", { text: "Saw Ada Lovelace 11 weeks in a row", me: "social:Ada Lovelace", face: "lived", kind: "relation", order: "counted", by: "derived", seenFirst: "2026-09-01", seenLast: "2026-12-10" }),
  claim("marilyn", { text: "Met Marilyn Monroe for lunch 6 times", me: "social:Marilyn Monroe", face: "lived", kind: "relation", order: "counted", by: "derived", seenFirst: "2025-10-01", seenLast: "2026-05-30", until: "2026-07-01" }),
  claim("hand", { text: "I value making things by hand", me: "spiritual", face: "told", kind: "values", order: "said", by: "told", seenFirst: "2026-11-20", seenLast: "2026-11-20" }),
  claim("music", { text: "I want to make music every week", me: "spiritual", face: "told", kind: "wants", order: "said", by: "told", seenFirst: "2026-11-01", seenLast: "2026-11-01", supportedBy: ["message:bim:music-1"] }),
  claim("nope", { text: "Bought 3 hats", me: "material", face: "lived", kind: "likes", order: "counted", by: "derived", seenFirst: "2026-02-01", seenLast: "2026-12-01", status: "rejected" }),
]

describe("snapshots", () => {
  it("a month holds what was seen by its last day, not closed and not faded", () => {
    const dec25 = snapshotOf(ITEMS, "2025-12", TODAY)
    expect(dec25.at).toBe("2025-12-31")
    expect(dec25.how).toBe("backfilled")
    expect(dec25.claims.map((c) => c.id).sort()).toEqual(["marilyn", "run"])
    const now = snapshotOf(ITEMS, "2026-12", TODAY)
    expect(now.how).toBe("kept")
    // The run pattern faded unfed since April; Marilyn closed in July; the rejected claim never shows.
    expect(now.claims.map((c) => c.id).sort()).toEqual(["ada", "hand", "linen", "music"])
  })

  it("backfills every month from the first claim seen, and skips months already kept", () => {
    const all = backfillSnapshots(ITEMS, TODAY)
    expect(all[0]!.month).toBe("2025-10")
    expect(all.at(-1)!.month).toBe("2026-11")
    expect(all).toHaveLength(14)
    expect(backfillSnapshots(ITEMS, TODAY, new Set(["2025-10", "2025-11"]))[0]!.month).toBe("2025-12")
  })

  it("keeps a month once and never rewrites it", () => {
    resetAllStores()
    useSelvesStore.setState({ snapshots: {} })
    const first = keepSnapshots(ITEMS, NOW)
    expect(Object.keys(first)).toHaveLength(15)
    const kept = first["2026-03"]!
    // A later change to the claims does not rewrite a kept month.
    const later = keepSnapshots([...ITEMS, claim("late", { text: "Chose tea 5 of 6 times", me: "material", face: "lived", kind: "likes", order: "counted", by: "derived", seenFirst: "2026-03-02", seenLast: "2026-12-01" })], NOW)
    expect(later["2026-03"]).toEqual(kept)
    expect(later["2026-12"]!.claims.some((c) => c.id === "late")).toBe(true)
  })
})

describe("selfDiff", () => {
  const spring = snapshotOf(ITEMS, "2026-03", TODAY)
  const now = snapshotOf(ITEMS, "2026-12", TODAY)
  const d = selfDiff(spring, now)

  it("finds new likes, dropped patterns, people closer and further, values that moved, and closed claims", () => {
    expect(d.newLikes.map((c) => c.id)).toEqual(expect.arrayContaining(["linen", "music"]))
    expect(d.droppedPatterns.map((c) => c.id)).toEqual(["run"])
    expect(d.closer.map((p) => p.who)).toEqual(["Ada Lovelace"])
    expect(d.further.map((p) => p.who)).toEqual(["Marilyn Monroe"])
    expect(d.valuesMoved).toEqual([{ text: "I value making things by hand", from: null, to: expect.any(Number) }])
    expect(d.closed.map((c) => c.id)).toEqual(["marilyn"])
    // A closed claim is not also a dropped one.
    expect(d.droppedPatterns.some((c) => c.id === "marilyn")).toBe(false)
    expect(d.byMeFace.find((r) => r.me === "social:Ada Lovelace")).toEqual({ me: "social:Ada Lovelace", face: "lived", added: 1, gone: 0 })
  })

  it("says it in counts and dated sentences", () => {
    const lines = diffLines(d)
    expect(lines).toContain("Claims you closed (1):")
    expect(lines).toContain("• Met Marilyn Monroe for lunch 6 times (until 2026-07-01)")
    expect(lines.some((l) => l.startsWith("• Ada Lovelace: 0 claims at 0.00 to 1 claim at"))).toBe(true)
    for (const l of [...lines, ...snapshotLines(now)]) expect(interpretiveWord(l), l).toBeNull()
  })

  it("no change reads as no lines", () => {
    expect(diffLines(selfDiff(now, now))).toEqual([])
  })
})

describe("Self-ask: selves over time", () => {
  it("reads the two questions and resolves the period", () => {
    expect(readSelfAsk("What was I like last December?")).toEqual({ kind: "was-like", period: "last December" })
    expect(readSelfAsk("what changed since spring")).toEqual({ kind: "changed-since", period: "spring" })
    expect(readSelfAsk("how have I changed since March 2026?")).toEqual({ kind: "changed-since", period: "March 2026" })
    expect(readSelfAsk("what was I doing yesterday")).toBeNull()
    expect(monthFromPhrase("last December", NOW)).toBe("2025-12")
    expect(monthFromPhrase("December", NOW)).toBe("2025-12")
    expect(monthFromPhrase("spring", NOW)).toBe("2026-03")
    expect(monthFromPhrase("winter", new Date(2026, 1, 3))).toBe("2025-12")
    expect(monthFromPhrase("3 months ago", NOW)).toBe("2026-09")
    expect(monthFromPhrase("last year", NOW)).toBe("2025-12")
    expect(monthFromPhrase("the band", NOW)).toBeNull()
  })

  it("answers from kept snapshots through the lane", () => {
    resetAllStores()
    useSelvesStore.setState({ snapshots: {} })
    for (const item of ITEMS) useTaskStore.getState().addTask({ ...(item as unknown as Task), description: item.title ?? "", completed: false } as Task)
    const was = trySelfAsk("What was I like last December?", NOW)!
    expect(was.text).toContain("December 2025, as of 2025-12-31")
    expect(was.text).toContain("Ran before 8 on 12 of 30 days")
    expect(was.route).toContain("was like · 2025-12")
    const changed = trySelfAsk("What changed since spring?", NOW)!
    expect(changed.text).toContain("Since March 2026")
    expect(changed.text).toContain("Patterns held then, not now (1):")
    expect(changed.text).toContain("• Ada Lovelace: 0 claims at 0.00 to 1 claim at")
    for (const r of [was, changed]) expect(interpretiveWord(r.text), r.text).toBeNull()
  })

  it("reaches the Self-ask lane from BIM chat", async () => {
    resetAllStores()
    forgetBetweenTurns()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
    useSelvesStore.setState({ snapshots: {} })
    for (const item of ITEMS) useTaskStore.getState().addTask({ ...(item as unknown as Task), description: item.title ?? "", completed: false } as Task)
    expect((await sendToBim("what was I like last December?", NOW, { llm: false })).route).toMatch(/^SELF-ASK · was like · 2025-12/)
    expect((await sendToBim("what changed since spring", NOW, { llm: false })).route).toMatch(/^SELF-ASK · changed since · 2026-03/)
  })

  it("says so when there is no snapshot", () => {
    expect(answerWasLike({}, "2024-01").text).toContain("No self-claims were held in January 2024")
    expect(answerChangedSince({}, "2024-01", "2026-12").text).toContain("no snapshot for January 2024")
  })
})

// ── The Mirror ────────────────────────────────────────────────────────────────

function day(i: number): string {
  const d = new Date(2026, 11, 13 - i)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** 30 days: a work block 9 to 6 each day, one short walk, a chat line about errands. Nothing about music or Ada. */
function stream(days = 30): Map<string, StreamRow[]> {
  const out = new Map<string, StreamRow[]>()
  for (let i = 0; i < days; i++) {
    const d = day(i)
    const rows: StreamRow[] = [
      { id: `b${i}`, address: `block:w${i}@${d}`, source: "block", order: "recorded", day: d, at: `${d}T09:00:00`, startMin: 540, endMin: 1080, text: "Work" },
      { id: `w${i}`, address: `block:k${i}@${d}`, source: "block", order: "recorded", day: d, at: `${d}T18:30:00`, startMin: 1110, endMin: 1140, text: "Walk" },
      { id: `c${i}`, address: `message:bim:c${i}`, source: "chat", order: "said", day: d, at: `${d}T08:00:00`, text: "buy milk and stamps" },
    ]
    out.set(d, rows)
  }
  return out
}

describe("mirrorLines", () => {
  const lines = mirrorLines({ items: ITEMS, byDay: stream(), now: NOW })
  const byKind = (k: MirrorLine["kind"]) => lines.filter((l) => l.kind === k)

  it("told and not lived: a told want with no lived day touching it", () => {
    const [music] = byKind("told-not-lived").filter((l) => l.claimId === "music")
    expect(music!.text).toBe('Told: "I want to make music every week" (2026-11-01). Lived: 0 days of 30 live days touch it.')
    expect(music!.quotes[0]).toEqual({ text: "I want to make music every week", from: "message:bim:music-1" })
    expect(music!.counts).toMatchObject({ days: 0, liveDays: 30 })
  })

  it("told and lived: no line when the record touches the aim", () => {
    const byDay = stream()
    for (let i = 0; i < 12; i++) byDay.get(day(i))!.push({ id: `m${i}`, address: `block:m${i}@${day(i)}`, source: "block", order: "recorded", day: day(i), at: `${day(i)}T20:00:00`, startMin: 1200, endMin: 1260, text: "Make music" })
    expect(mirrorLines({ items: ITEMS, byDay, now: NOW }).some((l) => l.claimId === "music")).toBe(false)
  })

  it("lived and not told: a strong lived claim nothing told or said mentions", () => {
    const ada = byKind("lived-not-told").find((l) => l.claimId === "ada")!
    expect(ada.text).toContain('Lived: "Saw Ada Lovelace 11 weeks in a row" (3 rows, seen 2026-09-01 to 2026-12-10)')
    expect(ada.text).toContain("Told: no claim, and no chat line in 30 live days of chat.")
    // Say her name once in chat, and the line goes.
    const byDay = stream()
    byDay.get(day(2))!.push({ id: "x", address: "message:bim:x", source: "chat", order: "said", day: day(2), at: `${day(2)}T10:00:00`, text: "coffee with Ada Lovelace was lovely" })
    expect(mirrorLines({ items: ITEMS, byDay, now: NOW }).some((l) => l.claimId === "ada")).toBe(false)
  })

  it("a one-sided lean, as a count", () => {
    const [lean] = byKind("lean")
    expect(lean!.text).toBe('30 days: "Work" on 30 of 30 block days, 95% of blocked time. Days with a block of anything else over 2 hours: 0.')
    expect(lean!.counts).toEqual({ blockDays: 30, labelDays: 30, share: 95, longOther: 0 })
  })

  it("absence counts only on live days: a dead week writes nothing", () => {
    expect(mirrorLines({ items: ITEMS, byDay: stream(6), now: NOW })).toEqual([])
  })

  it("Not now hides a line until its day", () => {
    const id = "told-not-lived:music"
    expect(mirrorLines({ items: ITEMS, byDay: stream(), now: NOW, snoozed: { [id]: "2027-01-12" } }).some((l) => l.id === id)).toBe(false)
    expect(mirrorLines({ items: ITEMS, byDay: stream(), now: NOW, snoozed: { [id]: "2026-12-01" } }).some((l) => l.id === id)).toBe(true)
  })

  it("never interprets, scores, or names what someone is", () => {
    expect(lines.length).toBeGreaterThanOrEqual(3)
    for (const l of lines) {
      expect(interpretiveWord(frameOf(l)), l.text).toBeNull()
      expect(l.text.toLowerCase()).not.toContain("shadow")
      expect(l.text.toLowerCase()).not.toContain("unsaid")
    }
  })

  it("the words check catches interpretation and identity", () => {
    expect(interpretiveWord("You are a night owl")).toBe("you are")
    expect(interpretiveWord("This gap means you avoid music")).toBe("means")
    expect(interpretiveWord("Your shadow side")).toBe("shadow")
    expect(interpretiveWord("Score: 4 of 10")).toBe("score")
    expect(interpretiveWord("I am a morning person")).toBe("morning")
    expect(interpretiveWord("Lived: 0 days of 30 live days touch it.")).toBeNull()
  })

  it("Revise the aim writes a told claim citing the Mirror line", () => {
    const music = lines.find((l) => l.claimId === "music")!
    const p = revisionProposal(music, "I want to make music once a month", NOW)
    expect(p).toMatchObject({ face: "told", order: "said", by: "told", kind: "wants", supportedBy: ["mirror:told-not-lived:music@2026-12-13"] })
  })
})

describe("the Mirror is off by default", () => {
  it("starts off, weekly off, and weekly cannot be on while it is off", () => {
    resetAllStores()
    useSelvesStore.setState(useSelvesStore.getInitialState())
    const s = useSelvesStore.getState()
    expect(s.mirror).toBe(false)
    expect(s.weekly).toBe(false)
    s.setWeekly(true)
    expect(useSelvesStore.getState().weekly).toBe(false)
    s.setMirror(true)
    useSelvesStore.getState().setWeekly(true)
    expect(useSelvesStore.getState().weekly).toBe(true)
    useSelvesStore.getState().setMirror(false)
    expect(useSelvesStore.getState()).toMatchObject({ mirror: false, weekly: false })
  })

  it("is due weekly only when on and asked for", () => {
    expect(mirrorDue({ mirror: false, weekly: true }, NOW)).toBe(false)
    expect(mirrorDue({ mirror: true, weekly: false }, NOW)).toBe(false)
    expect(mirrorDue({ mirror: true, weekly: true }, NOW)).toBe(true)
    expect(mirrorDue({ mirror: true, weekly: true, lastShown: "2026-12-10" }, NOW)).toBe(false)
    expect(mirrorDue({ mirror: true, weekly: true, lastShown: "2026-12-06" }, NOW)).toBe(true)
  })
})
