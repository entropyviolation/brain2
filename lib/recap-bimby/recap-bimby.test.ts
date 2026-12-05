import { beforeEach, describe, expect, it } from "vitest"
import type { DaySources } from "@/lib/day-log-bimby/types"
import { answerRecapQuestion, readRecapQuestion } from "./answer"
import { useReportStore } from "@/lib/report-bimby/store"
import { planOf } from "./plan"
import { clockReadings, fromModel, pickClock, readByRules, readTimes, soundsLikeCorrection } from "./read"
import { readStory } from "./story"
import { buildRecap, recapText } from "./render"
import { closeRecap, readCorrection, readRecapAsk, setOpenRecap, tryRecap, tryRecapReply } from "./run"
import type { Recap, RecapSources } from "./types"

const DATE = "2026-11-30"
const NOW = new Date(2026, 11, 1, 7, 46)

function day(): DaySources {
  return {
    date: DATE,
    scopes: [
      { id: "activity", name: "Activity", pens: [{ id: "act-work", name: "Work" }, { id: "act-walk", name: "Walking" }, { id: "act-cook", name: "Cooking" }, { id: "act-clean", name: "Cleaning" }] },
      { id: "location", name: "Location", pens: [{ id: "loc-home", name: "Home" }, { id: "loc-park", name: "Park" }, { id: "loc-gym", name: "Gym" }] },
      { id: "company", name: "Company", pens: [{ id: "co-ada", name: "Ada Lovelace" }] },
      { id: "mood", name: "Mood", pens: [{ id: "mood-good", name: "Good" }] },
      { id: "iphone-texts", name: "iPhone Texts", pens: [{ id: "text-carl", name: "Carl Jung" }] },
      { id: "screentime", name: "Screen Time", pens: [{ id: "st-cursor", name: "Cursor" }] },
    ],
    entries: [
      { id: "w1", date: DATE, scopeId: "activity", penId: "act-work", startMin: 9 * 60 + 10, endMin: 11 * 60 + 40 },
      { id: "w2", date: DATE, scopeId: "activity", penId: "act-work", startMin: 13 * 60, endMin: 14 * 60 },
      { id: "c1", date: DATE, scopeId: "activity", penId: "act-clean", startMin: 15 * 60, endMin: 15 * 60 + 30 },
      { id: "k1", date: DATE, scopeId: "activity", penId: "act-walk", startMin: 18 * 60, endMin: 18 * 60 + 45 },
      { id: "l1", date: DATE, scopeId: "location", penId: "loc-home", startMin: 0, endMin: 17 * 60, generatedBy: { kind: "phone-sync", id: "visit:1" } },
      { id: "l2", date: DATE, scopeId: "location", penId: "loc-park", startMin: 18 * 60 + 5, endMin: 18 * 60 + 40, generatedBy: { kind: "phone-sync", id: "visit:2" } },
      { id: "p1", date: DATE, scopeId: "company", penId: "co-ada", startMin: 18 * 60, endMin: 18 * 60 + 45 },
      { id: "t1", date: DATE, scopeId: "iphone-texts", penId: "text-carl", kind: "instant", startMin: 16 * 60, endMin: 16 * 60, title: "→ park at 6?", generatedBy: { kind: "phone-sync", id: "m:1" } },
      { id: "s1", date: DATE, scopeId: "screentime", penId: "st-cursor", startMin: 9 * 60 + 15, endMin: 10 * 60 + 30, generatedBy: { kind: "screentime", id: DATE } },
    ],
    plateKcal: {},
    sleep: { woke: { sleptMin: -60, wokeMin: 8 * 60 } },
    health: { steps: 8412, distanceM: 5200 },
    bim: [{ at: new Date(2026, 10, 30, 13, 1).toISOString(), who: "you", text: "had ravioli for lunch" }],
    telegram: [],
    logs: [],
    docs: [],
    done: [],
    events: [{ title: "Dentist", time: "15:30" }],
    plans: [],
    amendments: [],
  }
}

const SOURCES: RecapSources = {
  day: day(),
  habits: [
    { id: "h-skin", name: "Skincare", kind: "yesno", met: true },
    { id: "h-read", name: "Read", kind: "goal", met: false, value: 2, goal: 10, unit: "page" },
  ],
  todos: [
    { id: "x-taxes", title: "File taxes", done: false, why: "scheduled" },
    { id: "x-mail", title: "Mail the letter", done: true, doneAt: new Date(2026, 10, 30, 11, 50).toISOString(), why: "finished" },
  ],
}

const recap = (): Recap => buildRecap(SOURCES)
const refOf = (r: Recap, entryId: string) => `E${r.evidence.find((e) => e.entryId === entryId)!.n}`

describe("readRecapAsk", () => {
  it("takes the ways a day is asked for, and only those", () => {
    expect(readRecapAsk("give me a rundown of ALL the tracking data that you have from yesterday", NOW)).toBe(DATE)
    expect(readRecapAsk("recap my day", NOW)).toBe("2026-12-01")
    expect(readRecapAsk("what did I do monday?", NOW)).toBe(DATE)
    expect(readRecapAsk("all my tracking data", NOW)).toBe("2026-12-01")
    expect(readRecapAsk("day log yesterday", NOW)).toBeNull()
    expect(readRecapAsk("summarize my cooking ideas list", NOW)).toBeNull()
    expect(readRecapAsk("what did I do at 3pm yesterday?", NOW)).toBeNull()
    expect(readRecapAsk("last week's review", NOW)).toBeNull()
    expect(readRecapAsk("need to buy milk", NOW)).toBeNull()
  })
})

describe("recapText", () => {
  it("says every section with a ref on every row", () => {
    const r = recap()
    const text = recapText(r, NOW)
    expect(text).toMatch(/^Yesterday, Monday, Nov 30/)
    for (const s of ["OUTLINE", "SLEEP", "APPLE HEALTH", "PLACES VISITED", "WHERE, IN ORDER", "ACTIVITY", "COMPANY", "HABITS (1 of 2 done)", "TO DO (1 of 2 finished)", "CALENDAR", "SCREEN TIME, COMPUTER (MAC)", "SCREEN TIME, PHONE (IPHONE)", "CALLS AND TEXTS", "SAID TO BIM"]) expect(text).toContain(s)
    expect(text).toContain(`${refOf(r, "w1")} 09:10–11:40 Work`)
    expect(text).toContain("H2 not done: Read 2/10 page")
    expect(text).toContain("T1 open: File taxes (planned for this day)")
    expect(text).toContain("8,412 steps")
    expect(text).toContain("Carl Jung: 1 sent")
    expect(text).toContain("■ SUMMARY")
    expect(text).toContain("■ OUTLINE")
    expect(text).toContain("Day 00:00–18:45")
    expect(text).toContain("Sleep: woke 08:00 after 9 h of sleep")
    expect(text).toContain("Places: Home 00:00–17:00 (17 h) · Park 18:05–18:40 (35 min)")
    expect(text).toContain("Activity: 4 h 45 min · Work 3 h 30 min")
    expect(text).toContain("Screens: computer 1 h 15 min in 1 block · phone none recorded")
    expect(text).toContain("Habits: 1 of 2 done")
    expect(text).toContain("To Do: 1 of 2 finished")
    expect(text).toContain("People: 1 · Carl Jung: 1 sent")
    expect(text).toContain("09:15–10:30 (1 h 15 min) Cursor")
    expect(text).toContain("Whole day recorded: 1 h 15 min active on 1 block.")
    expect(text).toContain("Apps: Cursor 1 h 15 min")
    expect(text).toContain("No phone screen time was recorded on this day.")
    expect(text).toMatch(/Anything wrong or missing\?/)
  })

  it("says every screen-active block of the whole day, computer and phone, minute by minute", () => {
    const d = day()
    d.scopes = [
      ...d.scopes,
      { id: "iphone-screentime", name: "iPhone Screen Time", pens: [{ id: "st-ig", name: "Instagram" }] },
    ]
    d.scopes.find((s) => s.id === "screentime")!.pens.push({ id: "st-chrome", name: "Chrome" })
    d.entries = [
      ...d.entries,
      // Contiguous with the Cursor row, so the same computer block.
      { id: "s2", date: DATE, scopeId: "screentime", penId: "st-chrome", startMin: 10 * 60 + 30, endMin: 11 * 60, generatedBy: { kind: "screentime", id: DATE } },
      // A long gap, then a later block: the whole day, not only the morning.
      { id: "s3", date: DATE, scopeId: "screentime", penId: "st-cursor", startMin: 21 * 60 + 5, endMin: 21 * 60 + 20, generatedBy: { kind: "screentime", id: DATE } },
      // The phone at midday, apart from the computer.
      { id: "s4", date: DATE, scopeId: "iphone-screentime", penId: "st-ig", startMin: 12 * 60, endMin: 12 * 60 + 10, generatedBy: { kind: "phone-sync", id: "ig" } },
    ]
    const text = recapText(buildRecap({ ...SOURCES, day: d }), NOW)
    expect(text).toContain("SCREEN TIME, COMPUTER (MAC)")
    expect(text).toContain("09:15–11:00 (1 h 45 min) Cursor, Chrome")
    expect(text).toContain("21:05–21:20 (15 min) Cursor")
    expect(text).toContain("Whole day recorded: 2 h active on 2 blocks.")
    expect(text).toContain("Apps: Cursor 1 h 30 min · Chrome 30 min")
    expect(text).toContain("SCREEN TIME, PHONE (IPHONE)")
    expect(text).toContain("12:00–12:10 (10 min) Instagram")
    expect(text).toContain("Whole day recorded: 10 min active on 1 block.")
  })

  it("names text-log thoughts apart from timed Activity blocks", () => {
    const d = day()
    d.scopes = d.scopes.map((s) => (s.id === "activity" ? { ...s, pens: [...s.pens, { id: "act-text", name: "Text log" }] } : s))
    d.entries = [
      ...d.entries.filter((e) => e.scopeId !== "activity"),
      { id: "tl", date: DATE, scopeId: "activity", penId: "act-text", kind: "instant", startMin: 2 * 60 + 4, endMin: 2 * 60 + 4, title: "marilyn is on me about the dishes", generatedBy: { kind: "phone-sync", id: "tl" } },
    ]
    const text = recapText(buildRecap({ ...SOURCES, day: d }), NOW)
    expect(text).toContain("Activity: no timed blocks · 1 text-log thought")
    expect(text).toContain("Text log · marilyn is on me about the dishes")
  })
})

describe("questions about the open day", () => {
  it("reads the shapes a person asks in, and leaves other lanes' questions alone", () => {
    expect(readRecapQuestion("how much did I sleep and when")).toBe("sleep")
    expect(readRecapQuestion("also where all did i go and when")).toBe("places")
    expect(readRecapQuestion("how much screen time did I have")).toBe("screen")
    expect(readRecapQuestion("what did I eat")).toBe("food")
    expect(readRecapQuestion("did I do skincare")).toBe("habits")
    expect(readRecapQuestion("did I finish taxes")).toBe("todos")
    expect(readRecapQuestion("what was I doing at 10am")).toBe("activity")
    expect(readRecapQuestion("who did I text")).toBe("people")
    expect(readRecapQuestion("what did I say about ravioli")).toBe("said")
    expect(readRecapQuestion("what did I track")).toBe("tracking")
    expect(readRecapQuestion("what's the hotkey")).toBeNull()
    expect(readRecapQuestion("how much sodium have i had in last month")).toBeNull()
    expect(readRecapQuestion("how much water did i drink this week")).toBeNull()
    expect(readRecapQuestion("when did I last go to Sprouts")).toBeNull()
    expect(readRecapQuestion("where did I put my keys")).toBeNull()
    expect(readRecapQuestion("who is the president")).toBeNull()
    expect(readRecapQuestion("what's my phone number")).toBeNull()
  })

  it("says a missing sleep row plainly and quotes the person's own wake", () => {
    const d = day()
    d.sleep = {}
    d.bim = [{ at: new Date(2026, 10, 30, 13, 42).toISOString(), who: "you", text: "Woke up a bit ago" }]
    const r = buildRecap({ ...SOURCES, day: d })
    const answer = answerRecapQuestion(r, "how much did I sleep and when", NOW)!
    expect(answer.text).toContain("No sleep row was recorded")
    expect(answer.text).toContain("Woke up a bit ago")
  })

  it("answers from the day's own rows, with the clocks and refs", () => {
    const r = recap()
    expect(answerRecapQuestion(r, "how much did I sleep and when", NOW)!.text).toContain("Woke up after 9 h of sleep")
    expect(answerRecapQuestion(r, "also where all did i go and when", NOW)!.text).toContain("Park 18:05–18:40")
    expect(answerRecapQuestion(r, "how much screen time did I have", NOW)!.text).toContain("09:15–10:30 (1 h 15 min) Cursor")
    expect(answerRecapQuestion(r, "did I do skincare", NOW)!.text).toContain("H1 Skincare: done")
    expect(answerRecapQuestion(r, "did I finish taxes", NOW)!.text).toContain("T1 File taxes: open")
    expect(answerRecapQuestion(r, "what was I doing at 10am", NOW)!.text).toContain("09:10–11:40 Work")
    expect(answerRecapQuestion(r, "who did I text", NOW)!.text).toContain("Carl Jung: 1 sent")
    expect(answerRecapQuestion(r, "what did I say about ravioli", NOW)!.text).toContain("had ravioli for lunch")
  })
})

describe("clocks", () => {
  it("reads a bare hour against the row it is about", () => {
    expect(clockReadings("3")).toEqual([180, 900])
    expect(clockReadings("3pm")).toEqual([900])
    expect(pickClock("3", 14 * 60 + 50)).toBe(900)
    expect(pickClock("9", 8 * 60)).toBe(540)
    expect(readTimes("from 3 to 5", 9 * 60 + 10)).toEqual({ startMin: 900, endMin: 1020 })
    expect(readTimes("2:30-4pm")).toEqual({ startMin: 870, endMin: 960 })
    expect(readTimes("it ended at 11", 9 * 60, 11 * 60 + 40)).toEqual({ endMin: 660 })
    expect(readTimes("at least from 1:20ish to 2")).toEqual({ startMin: 13 * 60 + 20, endMin: 14 * 60 })
  })
})

describe("readByRules", () => {
  it("moves a row named by its ref", () => {
    const r = recap()
    const ref = refOf(r, "w1")
    expect(readByRules(r, `${ref} was 3 to 5`).ops).toEqual([{ op: "move", ref, startMin: 900, endMin: 1020, words: `${ref} was 3 to 5` }])
  })

  it("removes, relabels, and moves a row named by its words", () => {
    const r = recap()
    expect(readByRules(r, `remove ${refOf(r, "c1")}`).ops[0]).toMatchObject({ op: "delete", ref: refOf(r, "c1") })
    expect(readByRules(r, `${refOf(r, "c1")} was cooking, not cleaning`).ops[0]).toMatchObject({ op: "relabel", pen: "Cooking" })
    expect(readByRules(r, "the walk was 5 to 6").ops[0]).toMatchObject({ op: "move", ref: refOf(r, "k1"), startMin: 1020, endMin: 1080 })
  })

  it("asks when the words fit two rows, with tap answers that name each", () => {
    const r = recap()
    const read = readByRules(r, "work was 3 to 5")
    expect(read.ops).toEqual([])
    expect(read.questions[0]!.choices.map((c) => c.text)).toEqual([`${refOf(r, "w1")} work was 3 to 5`, `${refOf(r, "w2")} work was 3 to 5`])
  })

  it("reads habits and To Dos by name or ref", () => {
    const r = recap()
    expect(readByRules(r, "I didn't do skincare").ops).toEqual([{ op: "habit", ref: "H1", done: false, words: "I didn't do skincare" }])
    expect(readByRules(r, "read 12 pages").ops[0]).toMatchObject({ op: "habit", ref: "H2", done: true, value: 12 })
    expect(readByRules(r, "T1 was done at 4").ops[0]).toMatchObject({ op: "todo", ref: "T1", done: true, atMin: 960 })
  })

  it("adds a missing block on the view whose pen is named", () => {
    const r = recap()
    expect(readByRules(r, "I also went to the gym 7 to 8pm").ops[0]).toMatchObject({ op: "add", view: "Location", pen: "Gym", startMin: 1140, endMin: 1200 })
    // "dry cleaning" is an errand, not the Cleaning pen. "was at least" is not "was at".
    const cleaning = readByRules(r, "it was at least from 1:20ish to 2, then we got dry cleaning")
    expect(cleaning.ops.some((o) => o.op === "add" && o.pen === "Cleaning")).toBe(false)
    const unknown = readByRules(r, "I also did pottery 7 to 8pm")
    expect(unknown.ops).toEqual([])
    expect(unknown.questions[0]!.text).toMatch(/no pen has that name/)
    expect(readByRules(r, unknown.questions[0]!.choices[0]!.text).ops[0]).toMatchObject({ op: "add", view: "Activity", startMin: 1140, endMin: 1200 })
  })

  it("keeps several changes in one message apart, and the rest as a note", () => {
    const r = recap()
    const read = readByRules(r, `no, ${refOf(r, "w1")} was 10 to 12. I didn't do skincare and the walk was with my sister`)
    expect(read.ops.map((o) => o.op)).toEqual(["move", "habit", "note"])
  })

  it("never moves a text, a call or Screen Time; the words are kept as a note", () => {
    const r = recap()
    const read = readByRules(r, `${refOf(r, "t1")} was 1 to 2`)
    expect(read.ops).toEqual([{ op: "note", words: `${refOf(r, "t1")} was 1 to 2` }])
  })

  it("tells a correction from other chat", () => {
    expect(soundsLikeCorrection("actually I woke at 9")).toBe(true)
    expect(soundsLikeCorrection("E4 is wrong")).toBe(true)
    expect(soundsLikeCorrection("need to buy milk")).toBe(false)
  })
})

describe("planOf", () => {
  it("makes one card change per op, with the row as it is now", () => {
    const r = recap()
    const ref = refOf(r, "w1")
    const plan = planOf(r, "x", readByRules(r, `${ref} was 3 to 5. I didn't do skincare. T1 done at 4. it rained all afternoon`).ops, "code", NOW)!
    expect(plan.effects.map((e) => e.kind)).toEqual(["entry-edit", "habit-cell", "todo-done", "day-note"])
    const edit = plan.effects[0]!
    expect(edit.ref).toBe("w1")
    expect(edit.title).toBe(`${ref} Work: 09:10–11:40 → 15:00–17:00`)
    expect(edit.fields.find((f) => f.key === "start")!.value).toBe("15:00")
    expect(plan.effects[2]!.fields.find((f) => f.key === "at")!.value).toBe("2026-11-30T16:00")
    const penField = edit.fields.find((f) => f.key === "pen")!
    expect(penField.value).toBe("Work")
    expect(penField.options).toContain("Work")
  })

  it("keeps a block's length when only a start was said", () => {
    const r = recap()
    const ref = refOf(r, "k1")
    const plan = planOf(r, "x", [{ op: "move", ref, startMin: 17 * 60, words: "x" }], "code", NOW)!
    expect(plan.effects[0]!.fields.find((f) => f.key === "end")!.value).toBe("17:45")
  })
})

describe("fromModel", () => {
  it("checks every op in code and asks instead of guessing", () => {
    const r = recap()
    const ref = refOf(r, "c1")
    const read = fromModel(
      r,
      {
        ops: [
          { op: "relabel", ref, start: "", end: "", view: "", pen: "baking", done: "", amount: "", question: "", words: "it was baking" },
          { op: "move", ref, start: "25:99", end: "", view: "", pen: "", done: "", amount: "", question: "", words: "later" },
          { op: "habit", ref: "H2", start: "", end: "", view: "", pen: "", done: "yes", amount: "12", question: "", words: "read 12 pages" },
        ],
      },
      "x",
      "q3",
    )
    expect(read.ops).toEqual([{ op: "habit", ref: "H2", done: true, value: 12, words: "read 12 pages" }])
    expect(read.questions.map((q) => q.text)).toEqual(['No Activity pen is called “baking”. Which one is it?', expect.stringMatching(/could not tell/)])
    expect(read.questions[0]!.choices.map((c) => c.text)).toContain(`${ref} was Cooking`)
  })

  it("uses the model for free wording and the rules for exact refs", async () => {
    const r = recap()
    const calls: string[] = []
    const model = { name: "m", call: async (req: { user: string }) => (calls.push(req.user), { ops: [{ op: "habit", ref: "H1", start: "", end: "", view: "", pen: "", done: "no", amount: "", question: "", words: "skipped my face routine" }] }) }
    expect((await readCorrection(r, "skipped my face routine", model)).ops[0]).toMatchObject({ op: "habit", ref: "H1", done: false })
    expect(calls[0]).toContain("H1 habit Skincare: done")
    expect(calls[0]).not.toContain("Carl Jung")
    await readCorrection(r, `${refOf(r, "w1")} was 3 to 5`, model)
    expect(calls).toHaveLength(1)
    // Code keeps what it placed; only the rest goes to the model.
    const mixed = await readCorrection(r, `${refOf(r, "w1")} was 3 to 5. skipped my face routine`, model)
    expect(calls[1]).toContain("Correction: skipped my face routine")
    expect(mixed.ops.map((o) => o.op)).toEqual(["move", "habit"])
    expect(mixed.by).toBe("code + m")
    // A model that does not answer in time leaves what code read.
    const slow = { name: "slow", call: () => new Promise<unknown>(() => {}) }
    const timed = await readCorrection(r, `${refOf(r, "w1")} was 3 to 5. skipped my face routine`, slow, 20)
    expect(timed.ops.map((o) => o.op)).toEqual(["move", "note"])
  })
})

describe("the thread", () => {
  beforeEach(() => closeRecap())

  it("opens on the ask, takes corrections, answers a question by its number, and lets other chat through", async () => {
    const said = (await tryRecap("give me a rundown of ALL the tracking data that you have from yesterday", NOW, () => SOURCES))!
    expect(said.route).toMatch(/^RECAP · 2026-11-30/)
    const r = recap()
    const later = new Date(NOW.getTime() + 60_000)
    expect(await tryRecapReply("need to buy milk", later, { llm: false })).toBeNull()

    const ask = (await tryRecapReply("work was 3 to 5", later, { llm: false }))!
    expect(ask.reportId).toBeUndefined()
    expect(ask.choices).toHaveLength(2)

    const second = (await tryRecapReply("the second one", later, { llm: false }))!
    const plan = useReportStore.getState().plans[second.reportId!]!
    expect(plan.effects[0]!.ref).toBe("w2")
    expect(second.text).toMatch(/^1 change to yesterday on the card/)

    expect((await tryRecapReply("I didn't do skincare", later, { llm: false }))!.reportId).toBeDefined()
    expect(refOf(r, "w1")).toBeTruthy()
  })

  it("answers follow-up questions from the open recap, before the fact and correction lanes", async () => {
    await tryRecap("give me a rundown of ALL the tracking data that you have from yesterday", NOW, () => SOURCES)
    const later = new Date(NOW.getTime() + 60_000)
    const sleep = (await tryRecapReply("how much did I sleep and when", later, { llm: false }))!
    expect(sleep.route).toBe("RECAP · sleep · code")
    expect(sleep.text).toContain("Woke up after 9 h of sleep")
    const places = (await tryRecapReply("also where all did i go and when", later, { llm: false }))!
    expect(places.route).toBe("RECAP · places · code")
    expect(places.text).toContain("Home 00:00–17:00")
    expect(places.text).toContain("Park 18:05–18:40")
  })

  it("closes after three quiet hours", async () => {
    setOpenRecap(recap(), NOW)
    expect(await tryRecapReply("I didn't do skincare", new Date(NOW.getTime() + 3 * 3_600_000 + 1), { llm: false })).toBeNull()
  })

  it("reads a told day as the meeting, the food, the dose, and the rest", async () => {
    setOpenRecap(recap(), NOW)
    const told =
      "it was at least from 1:20ish to 2, then after the meeting we walked and walked and walked and got little chef chinese then ate it then got ice cream (ans dry cleaning) got cotton and their winter cypress flavor and it was so freaking good i want it rn. Then i took ibuprofen and worked until late at night. In the morning before the meeting (carl's) we went to pick up the ibuprofen and stopped at carl's bank"
    const read = readStory(recap(), told, NOW)!
    expect(read.ops.map((o) => (o.op === "intake" ? `intake ${o.class} ${o.what}` : o.op === "supply" ? `supply +${o.delta}` : o.op === "note" ? `note ${o.date ?? DATE}` : o.op))).toEqual([
      "intake food Little Chef Chinese",
      "intake food Cotton Winter Cypress ice cream",
      "intake drug Ibuprofen",
      "supply +30",
      `note ${DATE}`,
      `note ${DATE}`,
      `note ${DATE}`,
      `note ${DATE}`,
      `note ${DATE}`,
      "note 2026-12-01",
    ])
    const dose = read.ops.find((o) => o.op === "intake" && o.class === "drug")
    expect(dose && dose.op === "intake" && dose.count).toBe(2)
    expect(dose && dose.op === "intake" && dose.assumed).toBe(true)
    expect(read.ops.some((o) => o.op === "add" && o.pen === "Cleaning")).toBe(false)
    const notes = read.ops.filter((o) => o.op === "note" && !o.date).map((o) => (o.op === "note" ? o.words : "")).join("\n")
    expect(notes).toMatch(/Carl's meeting was at least about 1:20–2:00/)
    expect(notes).toMatch(/Carl's bank/i)
    expect(notes).toMatch(/long walk together/)
    expect(notes).toMatch(/18:00–18:45/)
    expect(notes).toMatch(/dry cleaning/i)
    expect(notes).toMatch(/until late/)
    expect(notes).not.toMatch(/15:00/)
    expect(read.summary).toMatch(/You want that ice cream again now/)
    expect(read.summary).toMatch(/on the card as 2/)
    expect(read.questions.some((q) => /carl's bank/i.test(q.text) && /no stop away from home/i.test(q.text))).toBe(true)
    expect(read.questions.some((q) => /how many ibuprofen/i.test(q.text))).toBe(true)
    expect(read.questions.some((q) => /refill/i.test(q.text) && /\b30\b/.test(q.text))).toBe(true)
    expect(read.questions.some((q) => /little chef/i.test(q.text) && /park/i.test(q.text))).toBe(true)
    expect(read.questions.some((q) => /what time did it end/i.test(q.text))).toBe(true)

    const said = (await tryRecapReply(told, NOW, { llm: true, model: { name: "no", call: async () => { throw new Error("a story does not go to the model") } } }))!
    expect(said.text).toMatch(/Yesterday, as I read it/)
    expect(said.text).toMatch(/No stop away from home/)
    expect(said.text).toMatch(/changes to yesterday and today on the card/)
    expect(said.text).toMatch(/Nothing is saved until you accept/)
    expect(said.route).toMatch(/^RECAP · correct · code/)
    const plan = useReportStore.getState().plans[said.reportId!]!
    expect(plan.effects.map((e) => e.kind)).toEqual(["intake", "intake", "intake", "inventory", "day-note", "day-note", "day-note", "day-note", "day-note", "day-note"])
    expect(plan.effects[0]!.fields.find((f) => f.key === "time")!.value).toBe("unknown")
    const ibuprofen = plan.effects.find((e) => e.kind === "intake" && e.fields.some((f) => f.value === "Ibuprofen"))!
    expect(ibuprofen.fields.find((f) => f.key === "count")!.value).toBe("2")
    const fill = plan.effects.find((e) => e.kind === "inventory")!
    expect(fill.fields.find((f) => f.key === "delta")!.value).toBe("30")
    expect(fill.fields.find((f) => f.key === "qty")!.value).toBe("")
    expect(plan.effects.at(-1)!.fields.find((f) => f.key === "date")!.value).toBe("2026-12-01")
    expect(plan.effects.some((e) => e.kind === "entry-add" && e.fields.some((f) => f.value === "Cleaning"))).toBe(false)
  })

  it("puts a bank stop from the tracking on the morning, when one is named", () => {
    const src: RecapSources = {
      ...SOURCES,
      day: {
        ...day(),
        scopes: day().scopes.map((s) => (s.id === "location" ? { ...s, pens: [...s.pens, { id: "loc-bank", name: "Chase Bank" }] } : s)),
        entries: [...day().entries, { id: "bank", date: DATE, scopeId: "location", penId: "loc-bank", startMin: 10 * 60 + 40, endMin: 10 * 60 + 55, generatedBy: { kind: "phone-sync", id: "visit:bank" } }],
      },
    }
    const told =
      "it was at least from 1:20ish to 2, then after the meeting we walked and walked. In the morning before the meeting (carl's) we stopped at carl's bank"
    const read = readStory(buildRecap(src), told, NOW)!
    const bank = read.ops.find((o) => o.op === "note" && /bank/i.test(o.words))
    expect(bank && bank.op === "note" ? bank.words : "").toMatch(/Chase Bank 10:40–10:55/)
    expect(read.questions.some((q) => /Chase Bank 10:40–10:55/.test(q.text))).toBe(true)
  })

  it("puts the meeting on a Meeting pen, and Carl on Company, when those pens exist", () => {
    const r = recap()
    r.scopes = r.scopes.map((s) =>
      s.id === "activity" ? { ...s, pens: [...s.pens, { id: "act-meet", name: "Meeting" }] } : s.id === "company" ? { ...s, pens: [...s.pens, { id: "co-eli", name: "Carl" }] } : s,
    )
    const told = "it was from 1:20 to 2, then after the meeting we walked and walked. In the morning before the meeting (carl's) we stopped at the bank"
    const read = readStory(r, told, NOW)!
    expect(read.ops.filter((o) => o.op === "add").map((o) => (o.op === "add" ? `${o.view} ${o.pen} ${o.startMin}-${o.endMin}` : ""))).toEqual([
      "Activity Meeting 800-840",
      "Company Carl 800-840",
    ])
  })

  it("takes a told day when no recap is open, as yesterday", async () => {
    closeRecap()
    const told =
      "In the morning before the meeting (Carl's) we went to pick up the Ibuprofen and stopped at Carl's bank. It was at least from 1:20ish to 2. Then after the meeting we walked and walked and walked and got Little Chef Chinese then ate it then got ice cream (and dry cleaning), got Cotton and their winter cypress flavor and it was so freaking good I want it right now. Then I took Ibuprofen and worked until late at night."
    const said = (await tryRecapReply(told, NOW, { llm: false }))!
    expect(said.route).toMatch(/^RECAP · correct · code/)
    expect(said.text).toMatch(/Yesterday, as I read it/)
    expect(said.text).not.toMatch(/how much do you want|how much resistance|pulled you away/)
    expect(said.reportId).toBeTruthy()
  })

  it("leaves a line about another day alone", async () => {
    setOpenRecap(recap(), NOW)
    expect(await tryRecapReply("I didn't do skincare today", NOW, { llm: false })).toBeNull()
  })
})
