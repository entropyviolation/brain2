/**
 * The Reviewer BIMBY: the used-day gate, gathering, ref checks, hunches, questions, day and week runs with a fake
 * Claude. Demo fiction only (Ada Lovelace, Carl Jung).
 */
import { describe, expect, it, vi } from "vitest"
import { parseThreadFile, textsOnDay } from "@/scripts/reviewer-claude.mjs"
import type { StreamRow } from "@/lib/stream/stream"
import { checkClaim } from "@/lib/modas/claim"
import { answerClaim } from "./answer"
import { hunchClaim, loopsAnAnswerSettles, reviewerAbout } from "./share"
import { distillConvos, isFiller } from "./distill"
import { applyPacket, dayPacket, readAnswerFile, weekPacket } from "./packet"
import { batchConvos, bimConvos, compactLedger, refsOf, textConvos } from "./gather"
import { hunchStrength, keepRefs, placeHunches, readQuestions } from "./parse"
import { reviewDay, reviewWeek, weekRef } from "./review"
import { backfillPeriods, duePeriods, mondayOf } from "./run"
import type { Evidence } from "@/lib/day-log-bimby/types"
import type { DayMaterial, Hunch, ReviewConvo, ReviewerCall, ReviewQuestion, ReviewRun } from "./types"
import { checkUse } from "./used"

const row = (p: Partial<StreamRow>): StreamRow => ({ id: Math.random().toString(36), address: "x", source: "chat", order: "said", day: "2026-12-10", at: "2026-12-10T10:00:00", text: "t", ...p })
const at = (h: number, m = 0) => new Date(2026, 11, 10, h, m).toISOString()

describe("used-day gate", () => {
  it("counts only rows the person made", () => {
    const rows = [
      row({ source: "chat" }),
      row({ source: "block", order: "observed" }), // a phone place
      row({ source: "text", order: "observed" }),
      row({ source: "activity", machine: true }),
      row({ source: "block", order: "recorded" }),
    ]
    const u = checkUse(rows, 3)
    expect(u.rows).toBe(2)
    expect(u.used).toBe(false)
    expect(checkUse([...rows, row({ source: "ingest" })], 3).used).toBe(true)
  })

  it("an unused day makes no call", async () => {
    const call = vi.fn<ReviewerCall>()
    const m: DayMaterial = { date: "2026-12-10", use: { used: false, rows: 1, min: 3, bySource: { chat: 1 } }, ledger: [], convos: [], loops: [], missing: [], aliases: {} }
    const out = await reviewDay(m, { hunches: [], questions: [] }, call)
    expect(call).not.toHaveBeenCalled()
    expect(out.run.skipped).toMatch(/not used: 1 of 3/)
    expect(out.run.calls).toBe(0)
  })
})

describe("gathering", () => {
  it("reads one day's texts from the report's thread files", () => {
    const sec = (h: number) => new Date(2026, 11, 10, h).getTime() / 1000
    const t = parseThreadFile(`window.__thread&&window.__thread(${JSON.stringify({ id: "p1", name: "Ada Lovelace", msgs: [[sec(9), 0, "Ada Lovelace", "engine tonight?", 11, 0], [sec(9) + 60, 1, "", "yes, after dinner", 12, 0], [sec(9) - 86400, 1, "", "yesterday", 10, 0]] })})`)
    const days = textsOnDay([t], "2026-12-10")
    expect(days).toHaveLength(1)
    expect(days[0].msgs.map((m: { text: string }) => m.text)).toEqual(["engine tonight?", "yes, after dinner"])
    const convo = textConvos(days)[0]!
    expect(convo.lines[1]).toMatchObject({ ref: "text:p1:12", who: "you" })
  })

  it("keeps a BIM conversation whole when it has a line that day", () => {
    const convos = bimConvos(
      [
        { id: "c1", title: "Plans", lines: [{ id: "a", at: new Date(2026, 11, 9, 22).toISOString(), who: "you", text: "tomorrow I write to Carl Jung" }, { id: "b", at: at(9), who: "you", text: "did not write" }] },
        { id: "c2", title: "Old", lines: [{ id: "z", at: new Date(2026, 11, 1).toISOString(), who: "you", text: "old" }] },
      ],
      "2026-12-10",
    )
    expect(convos.map((c) => c.id)).toEqual(["bim:c1"])
    expect(convos[0]!.lines[0]!.at).toMatch(/^2026-12-09 22:00$/)
    expect(refsOf({ ledger: ["E1 09:00 place: Home"], convos }).has("message:bim:a")).toBe(true)
  })

  it("packs small conversations together and keeps a big one alone", () => {
    const mk = (id: string, n: number) => ({ id, kind: "bim" as const, title: id, with: [], from: n, to: n, lines: [{ ref: `r${id}`, at: "09:00", who: "you", text: "x".repeat(n) }] })
    const groups = batchConvos([mk("a", 100), mk("b", 100), mk("c", 5000)], 1000)
    expect(groups.map((g) => g.map((c) => c.id))).toEqual([["a", "b"], ["c"]])
  })
})

describe("parse", () => {
  it("drops refs the material does not hold", () => {
    expect(keepRefs(["[E1]", "E9", "message:bim:a", "E1"], new Set(["E1", "message:bim:a"]))).toEqual(["E1", "message:bim:a"])
  })

  it("strength comes from days and rows, not the model", () => {
    expect(hunchStrength(1, 2)).toBeLessThan(hunchStrength(5, 2))
    expect(hunchStrength(5, 10)).toBeGreaterThan(0.75)
  })

  it("continues an open hunch and opens a new one", () => {
    const old: Hunch = { id: "h-old", lens: "intention", text: "late plans move", refs: ["2026-12-09/E3"], days: ["2026-12-09"], strength: 0.3, status: "open", firstSeen: "2026-12-09", lastSeen: "2026-12-09" }
    let n = 0
    const out = placeHunches(
      [old],
      [
        { key: "h1", continues: "h-old", lens: "intention", text: "late plans move", refs: ["2026-12-10/E2"] },
        { key: "h2", continues: "", lens: "place", text: "the studio on rainy days", refs: ["2026-12-10/E5"] },
      ],
      () => ["2026-12-10"],
      () => `h-new-${n++}`,
    )
    const cont = out.hunches.find((h) => h.id === "h-old")!
    expect(cont.days).toEqual(["2026-12-09", "2026-12-10"])
    expect(cont.strength).toBeGreaterThan(0.3)
    expect(out.ids.get("h2")).toBe("h-new-0")
  })

  it("caps day questions at 5, skips asked ones and ones with fewer than 2 keys", () => {
    const q = (text: string, keys = 2) => ({ text, why: "", hunches: ["h1"], keys: Array.from({ length: keys }, (_, i) => ({ label: `k${i}`, effect: i ? "denies" : "confirms" })), claimText: "c", claimKind: "pattern", claimRoot: "social", refs: ["E1"] })
    let n = 0
    const out = readQuestions([q("asked before"), q("one key", 1), ...["a", "b", "c", "d", "e", "f"].map((t) => q(t))], {
      scope: "day",
      period: "2026-12-10",
      allowed: new Set(["E1"]),
      hunchIds: new Map([["h1", "hunch-1"]]),
      keptIds: new Set(),
      askedAt: "x",
      newId: () => `q${n++}`,
      asked: ["Asked before"],
    })
    expect(out.map((x) => x.text)).toEqual(["a", "b", "c", "d", "e"])
    expect(out[0]!.hunchIds).toEqual(["hunch-1"])
  })
})

const synth = {
  summary: "Worked at home; texts with Ada Lovelace about the engine.",
  readings: [{ lens: "people", text: "Ada Lovelace came up twice", refs: ["text:p1:11", "E9"] }],
  hunches: [{ key: "h1", continues: "", lens: "intention", text: "Said they would write to Carl Jung; did not", refs: ["message:bim:a", "E1"] }],
  questions: [
    { text: "Is writing to Carl Jung still on?", why: "Said it at 22:00, not done by 09:00.", hunches: ["h1"], keys: [{ label: "Yes", effect: "confirms" }, { label: "Dropped it", effect: "denies" }], claimText: "I still mean to write to Carl Jung.", claimKind: "intends", claimRoot: "social", refs: ["message:bim:a"] },
  ],
}

describe("day review", () => {
  it("reads each conversation, then writes the day; E refs are kept with their day", async () => {
    const call = vi.fn<ReviewerCall>(async (req) => ({
      json: req.schema === undefined ? {} : "convos" in (req.schema.properties as object) ? { convos: [{ convoId: "text:p1", readings: [{ lens: "people", text: "plans with Ada", refs: ["text:p1:11"] }] }] } : synth,
      model: "claude-opus-5-5",
      usage: { input: 100, output: 10, cacheRead: 50, cacheWrite: 0 },
    }))
    const m: DayMaterial = {
      date: "2026-12-10",
      use: { used: true, rows: 4, min: 3, bySource: { chat: 4 } },
      ledger: ["E1 09:00 bim: did not write", "E9 10:00 text: Ada Lovelace"],
      convos: [
        { id: "text:p1", kind: "text", title: "Texts with Ada Lovelace", with: ["Ada Lovelace"], from: 1, to: 2, lines: [{ ref: "text:p1:11", at: "09:00", who: "Ada Lovelace", text: "engine tonight?" }] },
        { id: "bim:c1", kind: "bim", title: "Plans", with: ["BIM"], from: 0, to: 1, lines: [{ ref: "message:bim:a", at: "22:00", who: "you", text: "tomorrow I write to Carl Jung" }] },
      ],
      loops: [],
      missing: [],
      aliases: {},
    }
    let n = 0
    const out = await reviewDay(m, { hunches: [], questions: [] }, call, { newId: (p) => `${p}-${n++}` })
    expect(call).toHaveBeenCalledTimes(2)
    expect(call.mock.calls[0]![0].context).toContain("E1 09:00")
    expect(out.run.calls).toBe(2)
    expect(out.run.usage.cacheRead).toBe(100)
    expect(out.run.notes[0]!.convoId).toBe("text:p1")
    expect(out.hunches[0]!.refs).toEqual(["message:bim:a", "2026-12-10/E1"])
    expect(out.questions).toHaveLength(1)
    expect(out.questions[0]!.claim).toEqual({ text: "I still mean to write to Carl Jung.", kind: "intends", root: "social" })
  })
})

describe("week review", () => {
  it("reads day reviews and the raw material of skipped days, and cites rows by day", async () => {
    const dayRun: ReviewRun = {
      id: "review-day-2026-12-08", scope: "day", period: "2026-12-08", at: "x", calls: 2, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, convos: 1,
      summary: "A studio day.", readings: [{ lens: "place", text: "studio all day", refs: ["E4"] }], notes: [], hunchIds: [], questionIds: [],
    }
    const skipped: ReviewRun = { ...dayRun, id: "review-day-2026-12-10", period: "2026-12-10", skipped: "Brain2 not used: 0 of 3 rows written by you", summary: "", readings: [] }
    let seen = ""
    const call: ReviewerCall = async (req) => {
      seen = req.user
      return {
        json: { summary: "s", readings: [], hunches: [{ key: "h1", continues: "", lens: "place", text: "studio days and quiet evenings", refs: ["2026-12-08/E4", "heard:r1"] }], questions: [] },
        model: "m",
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
      }
    }
    const days = Array.from({ length: 7 }, (_, i) => `2026-12-${String(7 + i).padStart(2, "0")}`)
    const out = await reviewWeek(
      {
        monday: "2026-12-07",
        days,
        dayRuns: [dayRun, skipped],
        passive: [{ date: "2026-12-10", aliases: {}, ledger: ["E2 08:00 place: Studio [machine]"], convos: [{ id: "heard:r1", kind: "heard", title: "Heard in person", with: [], from: 0, to: 0, lines: [{ ref: "heard:r1", at: "19:00", who: "you", text: "quiet tonight" }] }] }],
      },
      { hunches: [], questions: [] },
      call,
      { newId: () => "h-week" },
    )
    expect(seen).toContain("2026-12-10/E2 08:00 place: Studio")
    expect(seen).toContain("[heard:r1] 19:00 you: quiet tonight")
    expect(seen).toContain("studio all day (2026-12-08/E4)")
    expect(out.hunches[0]!.days).toEqual(["2026-12-08", "2026-12-10"])
    expect(weekRef("2026-12-08", "E4")).toBe("2026-12-08/E4")
  })
})

describe("answers and schedule", () => {
  const q: ReviewQuestion = {
    id: "q1", scope: "day", period: "2026-12-10", text: "Still on?", why: "", hunchIds: ["h"], keys: [], claim: { text: "I still mean to write to Carl Jung.", kind: "intends", root: "social" }, refs: ["message:bim:a", "2026-12-10/E1"], askedAt: "x",
  }
  it("confirms and denies write a told claim; neither writes only when you add words", () => {
    const now = new Date(2026, 11, 11, 9)
    expect(answerClaim(q, "confirms", "", now)).toMatchObject({ text: "I still mean to write to Carl Jung.", by: "told", supportedBy: ["review:q1@2026-12-11", "message:bim:a"] })
    expect(answerClaim(q, "confirms", "Yes, on Friday", now)!.text).toBe("Yes, on Friday")
    expect(answerClaim(q, "denies", "", now)).toMatchObject({ text: "Not so: I still mean to write to Carl Jung.", by: "told", etc: `denied the Reviewer: "Still on?"` })
    expect(answerClaim(q, "denies", "I dropped that letter", now)!.text).toBe("I dropped that letter")
    expect(answerClaim(q, "neither", "", now)).toBeNull()
    expect(answerClaim(q, "neither", "maybe Friday", now)!.text).toBe("maybe Friday")
  })

  it("a hunch on two days is a counted claim; one day and a retired hunch are not", () => {
    const base: Hunch = { id: "h1", lens: "intention", text: "Late plans move to the next morning", refs: ["message:bim:a", "2026-12-10/E1"], days: ["2026-12-09"], strength: 0.3, status: "open", firstSeen: "2026-12-09", lastSeen: "2026-12-09" }
    expect(hunchClaim(base)).toBeNull()
    expect(hunchClaim({ ...base, status: "retired", days: ["2026-12-09", "2026-12-10"] })).toBeNull()
    const placed = hunchClaim({ ...base, days: ["2026-12-09", "2026-12-10"], lastSeen: "2026-12-10", strength: 0.5 })!
    expect(placed.text).toBe("Late plans move to the next morning (seen across 2+ days)")
    expect(placed).toMatchObject({ kind: "intends", order: "counted", by: "derived", me: "material", supportedBy: ["review-hunch:h1", "message:bim:a"] })
    expect(checkClaim(placed)).toEqual([])
    expect(hunchClaim({ ...base, days: ["2026-12-09", "2026-12-10"], text: "I'm a night person" })).toBeNull()
  })

  it("an intention answer settles only the open loop it is about", () => {
    const letter = { status: "open", what: "write to Carl Jung" }
    const milk = { status: "open", what: "buy oat milk" }
    const closed = { status: "closed", what: "write to Carl Jung" }
    expect(loopsAnAnswerSettles(q, "confirms", "", [], [letter, milk, closed])).toEqual([{ loop: letter, decision: "done" }])
    expect(loopsAnAnswerSettles(q, "denies", "", [], [letter])).toEqual([{ loop: letter, decision: "not-a-loop" }])
    expect(loopsAnAnswerSettles({ ...q, claim: { ...q.claim, kind: "pattern" }, hunchIds: [] }, "confirms", "", [], [letter])).toEqual([])
    expect(loopsAnAnswerSettles(q, "neither", "still writing", [], [letter])).toEqual([])
  })

  it("BIM hears told answers, denials, and suspected patterns as labeled lines", () => {
    const h: Hunch = { id: "h", lens: "thought", text: "The studio question comes back", refs: ["message:bim:a"], days: ["2026-12-08", "2026-12-10"], strength: 0.5, status: "open", firstSeen: "2026-12-08", lastSeen: "2026-12-10" }
    const text = reviewerAbout({
      hunches: [h, { ...h, id: "gone", status: "retired", text: "Behind on letters" }],
      questions: [{ ...q, answer: { text: "Yes", effect: "confirms", at: "2026-12-11T09:00:00" } }],
      readings: [{ lens: "intention", text: "A letter was named and not sent.", refs: ["message:bim:a"] }],
      period: "day 2026-12-10",
    })
    expect(text).toContain("a reading, not a claim")
    expect(text).toContain("they answered, told")
    expect(text).toContain("Yes")
    expect(text).toContain("they said not so")
    expect(text).toContain("Behind on letters")
    expect(text).toContain("suspected across days")
  })

  it("runs yesterday after 4 and last week on any day after", () => {
    expect(mondayOf("2026-12-13")).toBe("2026-12-07")
    expect(duePeriods(new Date(2026, 11, 14, 3), () => false)).toEqual({ days: [], week: null })
    const due = duePeriods(new Date(2026, 11, 14, 5), (id) => id !== "review-day-2026-12-13" && id !== "review-week-2026-12-07")
    expect(due).toEqual({ days: ["2026-12-13"], week: "2026-12-07" })
    expect(backfillPeriods("2026-12-17", () => false, { days: 3, weeks: 2 })).toEqual({
      days: ["2026-12-14", "2026-12-15", "2026-12-16"],
      weeks: ["2026-11-30", "2026-12-07"],
    })
    expect(backfillPeriods("2026-12-17", (id) => id === "review-day-2026-12-15", { days: 3, weeks: 1 }).days).toEqual(["2026-12-14", "2026-12-16"])
  })
})

describe("BIM chat", async () => {
  const { askLine, pendingQuestion, readAnswer, tryReviewChat, REVIEW_ASK } = await import("./chat")
  const { useReviewerStore } = await import("./store")
  const mk = (id: string, text: string): ReviewQuestion => ({
    id, scope: "day", period: "2026-12-10", text, why: "Said twice.", hunchIds: [], refs: [], askedAt: "2026-12-11T05:00:00.000Z",
    keys: [{ label: "Still on", effect: "confirms" }, { label: "Dropped it", effect: "denies" }],
    claim: { text: "I still mean to write to Carl Jung.", kind: "intends", root: "social" },
  })

  it("hears the ask and reads answers", () => {
    expect(REVIEW_ASK.test("review questions")).toBe(true)
    expect(REVIEW_ASK.test("what do you want to ask me?")).toBe(true)
    expect(REVIEW_ASK.test("I need to review questions for the exam tomorrow")).toBe(false)
    const q = mk("q1", "Is writing to Carl Jung still on?")
    expect(readAnswer("dropped it", q)).toEqual({ kind: "answer", effect: "denies", words: "" })
    expect(readAnswer("yes", q)).toEqual({ kind: "answer", effect: "confirms", words: "" })
    expect(readAnswer("yes, this Friday after lunch", q)).toMatchObject({ effect: "confirms", words: "yes, this Friday after lunch" })
    expect(readAnswer("only if Ada Lovelace reminds me", q)).toMatchObject({ effect: "neither" })
    expect(readAnswer("not now", q)).toEqual({ kind: "not-now" })
    expect(askLine(q, 3).choices!.map((c) => c.label)).toEqual(["Still on", "Dropped it", "Not now", "Stop"])
  })

  it("answers only the question BIM's last line still shows", () => {
    const q = mk("q1", "Is writing to Carl Jung still on?")
    expect(pendingQuestion("Is writing to Carl Jung still on?\n(Said twice.)", [q], "q1")).toBe(q)
    expect(pendingQuestion("Logged.", [q], "q1")).toBeNull()
    expect(pendingQuestion("Is writing to Carl Jung still on?", [{ ...q, dismissed: true }], "q1")).toBeNull()
  })

  it("goes question by question", () => {
    useReviewerStore.setState({ questions: [mk("q1", "First one?"), mk("q2", "Second one?")], asking: undefined, nudgedOn: undefined })
    const first = tryReviewChat("review questions", new Date(2026, 11, 11, 9))!
    expect(first.text).toContain("First one?")
    expect(useReviewerStore.getState().asking).toBe("q1")
    const second = tryReviewChat("not now", new Date(2026, 11, 11, 9), first.text)!
    expect(second.text).toMatch(/^Set aside\.\n\nSecond one\?/)
    expect(tryReviewChat("logged a run", new Date(2026, 11, 11, 9), "Logged.")).toBeNull()
  })

  it("reads an emphatic yes and splits off an aside", async () => {
    const { splitAside } = await import("./chat")
    const q = mk("q1", "Is writing to Carl Jung still on?")
    expect(readAnswer("FOR SURE because the letters matter to me", q)).toMatchObject({ effect: "confirms" })
    expect(readAnswer("ABSOLUTELY it does, if someone is coming over i HAVE to clean", q)).toMatchObject({ effect: "confirms" })
    expect(splitAside("i want it exact. THAT REMINDS ME create operation \"star chart\"")).toEqual({ answer: "i want it exact", aside: 'create operation "star chart"' })
    expect(splitAside("it reminds me of the summer")).toEqual({ answer: "it reminds me of the summer" })
  })

  it("takes a reply to a question line as its answer, and keeps nudges off review lines", async () => {
    const { takeReplyQuestion, isReviewRoute } = await import("./chat")
    useReviewerStore.setState({ questions: [mk("q1", "First one?"), mk("q2", "Second one?")], asking: "q1", nudgedOn: undefined })
    expect(takeReplyQuestion("Answer kept.\n\nSecond one?\nFrom the review of 2026-12-10.")?.id).toBe("q2")
    expect(useReviewerStore.getState().asking).toBe("q2")
    expect(takeReplyQuestion("Logged.")).toBeNull()
    expect(isReviewRoute("REVIEW · ask · q2")).toBe(true)
    expect(isReviewRoute("OPEN LOOP · cue · code")).toBe(false)
  })
})

describe("claim sentence", () => {
  it("keeps a long answer's first sentence, cut at a word", async () => {
    const { claimSentence } = await import("./answer")
    expect(claimSentence("short answer")).toBe("short answer")
    const long = `It was the asking that scared me. ${"And then a lot more happened after that. ".repeat(10)}`
    expect(claimSentence(long)).toBe("It was the asking that scared me.")
    const run = "word ".repeat(80).trim()
    const cut = claimSentence(run)
    expect(cut.length).toBeLessThanOrEqual(280)
    expect(cut.endsWith("…")).toBe(true)
  })
})

describe("distilling before a model reads", () => {
  const convo: ReviewConvo = {
    id: "text:p1", kind: "text", title: "Texts with Ada Lovelace", with: ["Ada Lovelace"], from: 0, to: 0,
    lines: [
      { ref: "text:p1:1", at: "09:00", who: "Ada Lovelace", text: "engine tonight?" },
      { ref: "text:p1:2", at: "09:01", who: "Ada Lovelace", text: "bring the cards" },
      { ref: "text:p1:3", at: "09:05", who: "you", text: "ok" },
      { ref: "text:p1:4", at: "09:06", who: "you", text: 'Loved "bring the cards"' },
      { ref: "text:p1:5", at: "09:30", who: "you", text: "yes, at eight, after the walk" },
    ],
  }

  it("drops filler, merges a run, and gives short aliases", () => {
    expect(isFiller("lol")).toBe(true)
    expect(isFiller("ok!!")).toBe(true)
    expect(isFiller("ok, see you at the studio")).toBe(false)
    const d = distillConvos([convo])
    expect(d.convos[0]!.lines.map((l) => [l.ref, l.text])).toEqual([
      ["T1", "engine tonight? / bring the cards"],
      ["T2", "yes, at eight, after the walk"],
    ])
    expect(d.aliases).toEqual({ T1: "text:p1:1", T2: "text:p1:5" })
    expect(d.linesIn).toBe(5)
    expect(d.linesOut).toBe(2)
  })

  it("leaves out a conversation with nothing from a person", () => {
    const bimOnly: ReviewConvo = { ...convo, id: "bim:x", kind: "bim", lines: [{ ref: "message:bim:z", at: "10:00", who: "BIM", text: "Logged." }] }
    expect(distillConvos([bimOnly]).convos).toEqual([])
  })

  it("drops short screen time and widens repeated rows", () => {
    const ev = (p: Partial<Evidence>): Evidence => ({ n: 1, source: "place", what: "Studio", startMin: 540, endMin: 600, ...p }) as Evidence
    const rows = [ev({ n: 1 }), ev({ n: 2, startMin: 605, endMin: 660 }), ev({ n: 3, source: "screen-mac", what: "Mail", startMin: 700, endMin: 704 })]
    const out = compactLedger(rows)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ n: 1, startMin: 540, endMin: 660 })
  })
})

describe("Claude Code engine: packets", () => {
  const m: DayMaterial = {
    date: "2026-12-10",
    use: { used: true, rows: 4, min: 3, bySource: { chat: 4 } },
    ledger: ["E1 09:00 bim: did not write"],
    convos: [{ id: "bim:c1", kind: "bim", title: "Plans", with: ["BIM"], from: 0, to: 1, lines: [{ ref: "B1", at: "22:00", who: "you", text: "tomorrow I write to Carl Jung" }] }],
    loops: [],
    missing: [],
    aliases: { B1: "message:bim:a" },
  }

  it("skips an unused day without a packet", () => {
    expect(dayPacket({ ...m, use: { ...m.use, used: false, rows: 0 } }, { hunches: [], questions: [] })).toEqual({ skipped: "Brain2 not used: 0 of 3 rows written by you" })
  })

  it("writes one file to read, and applies the answer with full refs restored", () => {
    const p = dayPacket(m, { hunches: [], questions: [] })
    if ("skipped" in p) throw new Error("expected a packet")
    expect(p.meta.id).toBe("review-day-2026-12-10")
    expect(p.markdown).toContain("[B1] 22:00 you: tomorrow I write to Carl Jung")
    expect(p.markdown).toContain("E1 09:00 bim: did not write")
    expect(p.markdown).not.toContain("message:bim:a")
    const answer = "```json\n" + JSON.stringify({ convos: [{ convoId: "bim:c1", readings: [{ lens: "intention", text: "means to write", refs: ["B1"] }] }], ...synth, hunches: [{ ...synth.hunches[0], refs: ["B1", "E1", "T99"] }], questions: [{ ...synth.questions[0], refs: ["B1"] }] }) + "\n```"
    let n = 0
    const out = applyPacket(p.meta, readAnswerFile(answer), { hunches: [], questions: [] }, { newId: (x) => `${x}-${n++}` })
    expect(out.run.model).toBe("claude-code")
    expect(out.run.notes[0]!.readings[0]!.refs).toEqual(["B1"])
    expect(out.run.refMap).toMatchObject({ B1: "message:bim:a" })
    expect(out.hunches[0]!.refs).toEqual(["message:bim:a", "2026-12-10/E1"])
    expect(out.questions[0]!.refs).toEqual(["message:bim:a"])
  })

  it("a week packet carries day refs back to their full form and day", () => {
    const dayRun: ReviewRun = {
      id: "review-day-2026-12-08", scope: "day", period: "2026-12-08", at: "x", calls: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, convos: 1,
      summary: "A studio day.", readings: [{ lens: "people", text: "texts Ada", refs: ["T3"] }], notes: [], hunchIds: [], questionIds: [], refMap: { T3: "text:p1:9" },
    }
    const days = Array.from({ length: 7 }, (_, i) => `2026-12-${String(7 + i).padStart(2, "0")}`)
    const p = weekPacket({ monday: "2026-12-07", days, dayRuns: [dayRun], passive: [] }, { hunches: [], questions: [] })
    if ("skipped" in p) throw new Error("expected a packet")
    expect(p.markdown).toContain("texts Ada (2026-12-08/T3)")
    const out = applyPacket(p.meta, { summary: "s", readings: [], hunches: [{ key: "h1", continues: "", lens: "people", text: "Ada most weeks", refs: ["2026-12-08/T3"] }], questions: [] }, { hunches: [], questions: [] }, { newId: () => "h" })
    expect(out.hunches[0]!.refs).toEqual(["text:p1:9"])
    expect(out.hunches[0]!.days).toEqual(["2026-12-08"])
  })
})
