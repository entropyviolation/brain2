import { beforeEach, describe, expect, it } from "vitest"
import { askIntent, namedTodos, nextQuestion, openSession, readAnswer, readHours, thingsOf } from "./ask"
import { composeBrief, dateLines, moonLine } from "./brief"
import type { TodaySources } from "./types"
import { parseTell } from "@/lib/ingest/bim-tell"

const now = new Date(2026, 11, 1, 7, 44)

const src = (over: Partial<TodaySources> = {}): TodaySources => ({
  todos: [
    { id: "a", title: "Do laundry", required: true, prioritized: false },
    { id: "b", title: "Call Marilyn Monroe", required: false, prioritized: true },
    { id: "c", title: "Finish CDs", required: false, prioritized: false },
  ],
  doneToday: 1,
  overdue: [],
  dueSoon: [],
  events: [],
  upcoming: [],
  planLog: [],
  matters: "",
  wakeReminder: "",
  focusGoals: [],
  intentions: [],
  ...over,
})

describe("askIntent", () => {
  it.each([
    "what is overall the plan for today",
    "what's the plan for today?",
    "whats my plan today",
    "what does my day look like",
    "what do I have today",
    "plan my day with me",
    "ok so what's on today",
  ])("reads %s as the ask", (t) => expect(askIntent(t)).toBe(true))

  it.each([
    "what should I get at the store",
    "plan for rn: coffee, shower, call mom",
    "today I need to do laundry, call mom, finish cds and pack",
    "Today I really need to call Ada Lovelace",
    "what did Marilyn say",
  ])("leaves %s alone", (t) => expect(askIntent(t)).toBe(false))
})

describe("tell", () => {
  it("no longer files the question as an event", () => {
    expect(parseTell("what is overall the plan for today", now)).toBeNull()
  })
})

describe("brief", () => {
  it("names the date, the turn of the month, the year's end and the moon", () => {
    const lines = dateLines(now, [], [{ title: "Hanukkah", date: "2026-12-04", holiday: true }])
    expect(lines[0]).toMatch(/^Today is Tuesday, December 1, 2026, the first day of December\. 31 days left in 2026\./)
    expect(lines[1]).toMatch(/Coming up: Hanukkah/)
    expect(moonLine(now)).toMatch(/^Moon: .+% lit/)
  })

  it("shows To Do numbered with marks, the calendar, and what matters", () => {
    const text = composeBrief(src({ matters: "Get the CDs out", events: [{ title: "Dentist", date: "2026-12-01", start: "15:00", holiday: false }] }), now)
    expect(text).toContain("- 3pm Dentist")
    expect(text).toContain('You said what matters most today: "Get the CDs out"')
    expect(text).toContain("To Do today: 3 open, 1 done.\n1. Do laundry (required)\n2. Call Marilyn Monroe (priority)\n3. Finish CDs")
  })

  it("says an empty day plainly", () => {
    const text = composeBrief(src({ todos: [], doneToday: 0 }), now)
    expect(text).toContain("Nothing on the calendar today.")
    expect(text).toContain("Nothing is on To Do for today yet.")
  })
})

describe("questions and answers", () => {
  it("asks only what is not known yet", () => {
    expect(openSession(src(), now).queue).toEqual(["musts", "adds", "fixed", "hours", "matters", "energy", "dread"])
    expect(openSession(src({ matters: "x", events: [{ title: "Call", date: "2026-12-01", start: "10:00", holiday: false }] }), now).queue).toEqual(["musts", "adds", "hours", "energy", "dread"])
    expect(openSession(src({ plan: { items: [], filed: false, until: "23:00" } }), now).queue).toEqual(["adds"])
  })

  it("reads musts by number and name, and important after the word", () => {
    const todos = src().todos
    expect(namedTodos("1 and 3", todos)).toEqual(["a", "c"])
    expect(namedTodos("laundry", todos)).toEqual(["a"])
    const s = nextQuestion(openSession(src(), now))!.session
    const r = readAnswer(s, "1 and 3, important: marilyn")
    expect(r.session.musts).toEqual(["a", "c"])
    expect(r.session.important).toEqual(["b"])
    expect(r.noted).toContain("Musts: Do laundry, Finish CDs.")
  })

  it("takes hours said in passing and ends on make the plan", () => {
    expect(readHours("10am to 11pm")).toEqual({ from: "10:00", until: "23:00" })
    expect(readHours("probably until midnight")).toEqual({ until: "23:59" })
    let s = nextQuestion(openSession(src(), now))!.session
    s = readAnswer(s, "all, and I'm done by 10pm").session
    expect(s.until).toBe("22:00")
    expect(s.queue).not.toContain("hours")
    expect(readAnswer(s, "make the plan").finish).toBe(true)
    expect(readAnswer(s, "that's it").finish).toBe(true)
  })

  it("turns the answers into things for the plan", () => {
    let s = nextQuestion(openSession(src(), now))!.session
    s = readAnswer(s, "3").session
    s = nextQuestion(s)!.session
    s = readAnswer(s, "pack for ny, book flights").session
    s = nextQuestion(s)!.session
    s = readAnswer(s, "call with mom at 3pm").session
    s = { ...s, dread: ["the CDs"] }
    const things = thingsOf(s)
    expect(things.find((t) => t.taskId === "c")).toMatchObject({ tier: "must", resistance: 3 })
    expect(things.find((t) => t.taskId === "a")?.tier).toBe("rest")
    expect(things.map((t) => t.title)).toEqual(expect.arrayContaining(["Call with mom", expect.stringMatching(/pack for ny/i), expect.stringMatching(/book flights/i)]))
    expect(things.find((t) => t.title === "Call with mom")).toMatchObject({ tier: "must", note: "at 3pm" })
  })

  it("keeps To Do marks when musts were never asked", () => {
    const s = openSession(src(), now)
    expect(thingsOf(s).map((t) => t.tier)).toEqual(["must", "important", "rest"])
  })
})

describe("the lane, end to end", () => {
  beforeEach(() => localStorage.clear())

  it("briefs, asks, reads answers and makes a day plan card", async () => {
    const { useTaskStore } = await import("@/lib/task-store")
    const { tryToday } = await import("./run")
    const { useDayPlanStore } = await import("@/lib/plan-bimby/day/store")
    useTaskStore.setState({ tasks: [] })
    const first = tryToday("what is overall the plan for today", now)!
    expect(first.route).toMatch(/^TODAY · brief/)
    expect(first.text).toMatch(/^Today is Tuesday, December 1, 2026/)
    expect(first.text).toContain("Moon:")
    expect(first.text).toMatch(/What is on your mind for today\?/)
    const second = tryToday("pack for ny, call mom, finish cds", now, { lastBim: first.text })!
    expect(second.route).toMatch(/^TODAY · ask (fixed|hours)/)
    expect(second.text).toMatch(/^Added: /)
    // A line that is not right after a Today question goes on to the other lanes.
    expect(tryToday("log: coffee", now, { lastBim: "something else" })).toBeNull()
    const made = tryToday("make the plan", now)!
    expect(made.text).toContain("Here is the plan: 3 things")
    const plan = useDayPlanStore.getState().plans[made.dayId!]!
    expect(plan.items.map((i) => i.title.toLowerCase())).toEqual(expect.arrayContaining(["call mom"]))
    expect(plan.filed).toBeUndefined()
  })
})
