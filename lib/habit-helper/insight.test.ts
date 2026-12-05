import { describe, expect, it } from "vitest"
import { readBulk } from "./bulk"
import { starterFlow } from "./flow"
import { auditLogs, looksLikeQuestion, statsReply, windowOf } from "./insight"
import { runHabitsBimby } from "./run"
import { FIXTURE, TEST_NOW, fixtureCtx } from "./tests"
import type { BimLog } from "./evidence"
import type { HabitBrief } from "./types"

const flow = starterFlow()
const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString()
const met = (days: Record<string, true>) => Object.fromEntries(Object.entries(days).map(([k]) => [k, { met: true }]))
const ctxWith = (days: Record<string, Record<string, true>>) => fixtureCtx(TEST_NOW, FIXTURE.map((h) => ({ ...h, days: met(days[h.id] ?? {}) })))
const pending = { habitId: "outside", day: "2026-10-31" }

describe("a data question while a why-question is open", () => {
  const ctx = ctxWith({ water: { "2026-10-30": true, "2026-10-31": true }, stretch: { "2026-10-31": true } })

  it("answers which habits are completed most and least, and writes nothing", async () => {
    const run = await runHabitsBimby({ text: "which habits do complete the most/least?", flow, ctx, call: null, ladder: [], pending })
    expect(run.route).toBe("insight")
    expect(run.proposals).toEqual([])
    expect(run.reply).toContain("Most:")
    expect(run.reply).toContain("Least:")
    // Default window is the last 30 days: two met days of the 29 ended days.
    expect(run.reply).toContain("Drink water 2/29 (7%)")
    // The open why-question is not lost and is not answered with the question.
    expect(run.reply).toContain("Still open: why Go outside was missed yesterday")
  })

  it("takes the window from the words", () => {
    expect(windowOf("which habits do I complete the most this week?", new Date(TEST_NOW)).days).toHaveLength(7)
    expect(windowOf("how often do I miss habits this month?", new Date(TEST_NOW)).days[0]).toBe("2026-11-01")
    expect(statsReply(ctx, "which habits do I complete the most this week?")).toContain("Drink water 2/6 (33%)")
  })

  it("does not route a question into the reason slot", async () => {
    expect(looksLikeQuestion("which habits do complete the most/least?")).toBe(true)
    expect(looksLikeQuestion("it rained all day")).toBe(false)
    expect(looksLikeQuestion("why? because I slept in")).toBe(false)
    const run = await runHabitsBimby({ text: "did I drink water yesterday?", flow, ctx, call: null, ladder: [], pending })
    expect(run.route).toBe("question")
    expect(run.proposals).toEqual([])
    expect(run.reply).not.toContain("Saved word for word")
  })
})

describe("BIM chat log audit", () => {
  const ctx = ctxWith({ water: { "2026-10-30": true } })
  const logs: BimLog[] = [
    { text: "went for a run after work", at: day(2026, 10, 30, 18) },
    { text: "drank water", at: day(2026, 10, 30, 12) },
    { text: "bought water at the store", at: day(2026, 10, 30, 10) },
    { text: "read 10 pages", at: day(2026, 10, 29, 20) },
  ]

  it("offers a row for a completion the cells do not have, on the line's own day", () => {
    const w = windowOf("this week", new Date(TEST_NOW))
    const out = auditLogs(ctx, logs, w.days)
    expect(out.linesRead).toBe(4)
    expect(out.alreadyLogged).toBe(1)
    expect(out.proposals.map((p) => `${p.habitId}:${p.day}:${p.to}`)).toEqual(["exercise:2026-10-30:30 min", "read:2026-10-29:10 pages"])
  })

  it("reads the request, answers yes or no, and leaves the rows for Accept", async () => {
    const run = await runHabitsBimby({
      text: "use my bim chat logs to see if there are any completed habits this week that got looked over or not logged.",
      flow,
      ctx,
      call: null,
      ladder: [],
      logs,
      pending,
    })
    expect(run.route).toBe("insight")
    expect(run.proposals).toHaveLength(2)
    expect(run.reply).toContain("I read 4 of your BIM chat lines from this week")
    expect(run.reply).toContain("2 look done but never logged")
    expect(run.reply).toContain("Accept a row to log it on its day")
    expect(run.reply).toContain("Still open: why Go outside was missed")
  })

  it("says so when everything the logs name is already logged", async () => {
    const run = await runHabitsBimby({ text: "check my bim chat logs for habits I looked over this week", flow, ctx, call: null, ladder: [], logs: [logs[1]!] })
    expect(run.proposals).toEqual([])
    expect(run.reply).toContain("Every habit those lines clearly name is already logged")
  })

  it("reads a “did …” list as a log, and leaves a question alone", () => {
    const out = auditLogs(ctxWith({}), [{ text: "did drink water, stretched", at: day(2026, 10, 30, 9) }], ["2026-10-30"])
    expect(out.proposals.map((p) => p.habitId)).toEqual(["water", "stretch"])
    expect(looksLikeQuestion("did I drink water?")).toBe(true)
    expect(looksLikeQuestion("did drink water, stretched")).toBe(false)
    expect(looksLikeQuestion("does that count?")).toBe(true)
    // A want is not a session, even when it says "go for a run".
    expect(auditLogs(ctxWith({}), [{ text: "want to go for a run", at: day(2026, 10, 30, 9) }], ["2026-10-30"]).proposals).toEqual([])
  })

  it("needs a done verb, not just a shared word: a values list, a shopping note, a task dump or a link is not a session", () => {
    const h = (id: string, name: string, o: Partial<HabitBrief> = {}): HabitBrief => ({ id, name, kind: "yesno", words: [], days: {}, ...o })
    const habits = [
      h("kindness", "Act of kindness"),
      h("todo", "complete 1 to-do list item"),
      h("unfollow", "Unfollow 50 people on instagram", { kind: "goal", goal: 50, unit: "people" }),
      h("logday", "log 70% of day", { kind: "goal", goal: 70 }),
      h("wake", "wake up before 9"),
      h("work", "Work for 5 hours", { kind: "goal", goal: 5, unit: "hour", per: 60 }),
    ]
    const now = new Date(2026, 11, 4, 22, 0)
    const at = (d: number, hh = 12) => new Date(2026, 11, d, hh).toISOString()
    const logs: BimLog[] = [
      { text: "honesty, curiosity, health, craft, family, play, courage, kindness, patience, music", at: at(1, 20) },
      { text: "loved the cedar candle from the corner shop, great smell. maybe ask for that scent? or pine? add to christmas list", at: at(1, 20) },
      { text: "pretty sure i did unfollow on instagram yesterday", at: at(1, 9) },
      { text: "use everything you have, location data, logs and chat logs, to fill in the tracking blocks for yesterday", at: at(1, 10) },
      { text: "Starting an unfollow spree", at: at(1, 11) },
      { text: "Pull up the", at: at(2, 9) },
      { text: "More brain2 work *fix the login screen * finish the map view *make drag and drop work", at: at(2, 9) },
      { text: "https://example.com/reel/abc123", at: at(3, 9) },
    ]
    const out = auditLogs({ now, habits }, logs, windowOf("this week", now).days)
    expect(out.proposals.map((p) => `${p.habitId}:${p.day}`)).toEqual(["unfollow:2026-11-30", "unfollow:2026-12-01"])
  })

  it("takes a bare yes/no habit word as done, but a bare goal word needs a cue", () => {
    const h = (id: string, name: string, o: Partial<HabitBrief> = {}): HabitBrief => ({ id, name, kind: "yesno", words: [], days: {}, ...o })
    const now = new Date(2026, 11, 4, 22, 0)
    const habits = [h("skin", "Skincare"), h("unfollow", "Unfollow 50 people on instagram", { kind: "goal", goal: 50 })]
    const logs: BimLog[] = [
      { text: "skincare", at: day(2026, 12, 1, 9) },
      { text: "instagram", at: day(2026, 12, 1, 10) },
    ]
    expect(auditLogs({ now, habits }, logs, windowOf("this week", now).days).proposals.map((p) => p.habitId)).toEqual(["skin"])
  })
})

describe("mark many habits in one message", () => {
  it("reads all, a list, the status and the day in code", () => {
    const ctx = fixtureCtx(TEST_NOW)
    expect(readBulk("mark all daily habits done today", ctx)).toMatchObject({ status: "done", habitIds: FIXTURE.map((h) => h.id), day: "2026-11-01" })
    expect(readBulk("mark water and stretch missed yesterday because I was sick", ctx)).toMatchObject({ status: "missed", habitIds: ["water", "stretch"], day: "2026-10-31" })
    expect(readBulk("mark read and clean undone", ctx)).toMatchObject({ status: "undone", habitIds: ["read", "clean"] })
    expect(readBulk("I drank water", ctx)).toBeNull()
  })

  it("proposes one row per habit, and a miss keeps the reason", async () => {
    const ctx = fixtureCtx(TEST_NOW)
    const all = await runHabitsBimby({ text: "mark all daily habits done today", flow, ctx, call: null, ladder: [], pending })
    expect(all.route).toBe("bulk")
    expect(all.proposals).toHaveLength(FIXTURE.length)
    expect(all.proposals.every((p) => p.day === "2026-11-01" && p.kind === "set")).toBe(true)
    expect(all.reply).toContain(`${FIXTURE.length} habits marked done today`)

    const miss = await runHabitsBimby({ text: "mark water and stretch missed yesterday because I was sick", flow, ctx, call: null, ladder: [] })
    expect(miss.proposals.map((p) => [p.habitId, p.day, p.write])).toEqual([
      ["water", "2026-10-31", { missedOpportunity: true, missReason: "I was sick" }],
      ["stretch", "2026-10-31", { missedOpportunity: true, missReason: "I was sick" }],
    ])
  })

  it("takes a goal habit back to 0 and a yes/no habit back to undone", async () => {
    const ctx = fixtureCtx(TEST_NOW, FIXTURE.map((h) => (h.id === "water" ? { ...h, days: { "2026-11-01": { met: true, completed: true } } } : h.id === "read" ? { ...h, days: { "2026-11-01": { met: true, value: 5 } } } : h)))
    const run = await runHabitsBimby({ text: "mark water and read undone today", flow, ctx, call: null, ladder: [] })
    expect(run.proposals.map((p) => [p.habitId, p.write])).toEqual([
      ["water", { completed: false }],
      ["read", { value: 0 }],
    ])
  })

  it("does not invent the words for a note habit in an “all” mark", async () => {
    const ctx = fixtureCtx(TEST_NOW, [...FIXTURE, { ...FIXTURE[0]!, id: "dream", name: "Document dream", kind: "text" }])
    const run = await runHabitsBimby({ text: "mark all daily habits done today", flow, ctx, call: null, ladder: [] })
    expect(run.proposals.some((p) => p.habitId === "dream")).toBe(false)
    expect(run.reply).toContain("Document dream is a note")
  })
})
