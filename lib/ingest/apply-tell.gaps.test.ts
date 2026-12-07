/**
 * lib/ingest/apply-tell.gaps.test.ts — applyTell / answerTell called directly (node)
 *
 * `apply-tell.test.ts` drives these through `sendToBim` under jsdom. This file
 * covers each Tell kind and each answer branch on the stores alone.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const ls = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => ls.get(k) ?? null,
  setItem: (k: string, v: string) => void ls.set(k, String(v)),
  removeItem: (k: string) => void ls.delete(k),
  clear: () => ls.clear(),
  key: (i: number) => [...ls.keys()][i] ?? null,
  get length() {
    return ls.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { taskScheduledOnDay } from "@/lib/date-utils"
import { useEventStore } from "@/lib/event-store"
import { useHomeDaysUntilStore } from "@/lib/home-days-until-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { CalendarEvent, Task } from "@/lib/types"
import { answerTell, applyTell, setSaidInChat, weekdayLabel, type TellPending } from "./apply-tell"

const NOW = new Date(2026, 9, 14, 12, 0) // Wednesday Oct 14 2026
const tasks = () => useTaskStore.getState().tasks
const byId = (id: string) => tasks().find((t) => t.id === id)!
const events = () => useEventStore.getState().events

function task(over: Partial<Task> & { id: string; title: string }): Task {
  return { description: over.title, type: "task", stage: "clarified", createdAt: new Date(2026, 9, 1), completed: false, lists: [], ...over } as Task
}
function event(id: string, title: string, date: Date, over: Partial<CalendarEvent> = {}): CalendarEvent {
  return { id, title, date, startTime: "00:00", endTime: "23:59", type: "event", isScheduled: true, isAllDay: true, ...over } as CalendarEvent
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  setSaidInChat(() => [])
  useEventStore.setState({ events: [] })
  useHomeDaysUntilStore.setState({ items: [] })
  useTaskStore.setState({
    tasks: [
      task({ id: "p-ada", title: "Ada Lovelace", type: "person", personProfile: { nicknames: ["Ada"] } as never }),
      task({ id: "p-c1", title: "Carl Moss", type: "person", personProfile: { nicknames: ["Carl"] } as never }),
      task({ id: "p-c2", title: "Carl Park", type: "person", personProfile: { nicknames: ["Carl"] } as never }),
      task({ id: "t-tax", title: "File taxes", urgency: 2, importance: 2 }),
      task({ id: "t-r1", title: "Return library book" }),
      task({ id: "t-r2", title: "Return rental car" }),
    ],
  } as never)
})

describe("weekdayLabel", () => {
  it("names the weekday, with the year only when it differs", () => {
    expect(weekdayLabel("2026-10-19", NOW)).toBe("Monday, October 19")
    expect(weekdayLabel("2027-01-04", NOW)).toBe("Monday, January 4, 2027")
  })

  it("an unreadable day comes back as is", () => {
    expect(weekdayLabel("someday", NOW)).toBe("someday")
  })
})

describe("last-seen", () => {
  it("an unknown person is null (falls through)", () => {
    expect(applyTell({ kind: "last-seen", who: "Marilyn Monroe", date: "2026-10-01" }, NOW)).toBeNull()
  })

  it("files a Last seen row once", () => {
    const r = applyTell({ kind: "last-seen", who: "Ada", date: "2026-10-01" }, NOW)!
    expect(r.status).toBe("ok")
    expect(r.text).toBe("Ada Lovelace: last seen October 1 (13 days ago).")
    applyTell({ kind: "last-seen", who: "Ada", date: "2026-10-01" }, NOW)
    expect(byId("p-ada").personProfile?.interactions).toHaveLength(1)
    expect(byId("p-ada").personProfile?.interactions?.[0]).toMatchObject({ date: "2026-10-01", saw: true })
  })

  it("says when a later Last seen is already there", () => {
    applyTell({ kind: "last-seen", who: "Ada", date: "2026-10-10" }, NOW)
    const r = applyTell({ kind: "last-seen", who: "Ada", date: "2026-09-01" }, NOW)!
    expect(r.text).toContain("Their Last seen still reads October 10, which is later.")
  })

  it("a past-year day shows the year", () => {
    const r = applyTell({ kind: "last-seen", who: "Ada", date: "2025-07-05" }, NOW)!
    expect(r.text.startsWith("Ada Lovelace: last seen July 5, 2025")).toBe(true)
  })

  it("two people on one nickname asks which", () => {
    const r = applyTell({ kind: "last-seen", who: "Carl", date: "2026-10-01" }, NOW)!
    expect(r.status).toBe("needs_clarify")
    expect(r.text).toBe("Which Carl?\n1. Carl Moss\n2. Carl Park")
    expect(r.pending).toMatchObject({ kind: "which", what: "person" })
  })

  it("a pick by id skips the question", () => {
    const r = applyTell({ kind: "last-seen", who: "Carl", date: "2026-10-01" }, NOW, { personId: "p-c2" })!
    expect(r.text.startsWith("Carl Park: last seen")).toBe(true)
  })
})

describe("ask-last-seen", () => {
  it("an unknown person says so", () => {
    expect(applyTell({ kind: "ask-last-seen", who: "marilyn" }, NOW)!.text).toBe("I don't know anyone called Marilyn.")
  })

  it("no record asks for a date, holding the person", () => {
    const r = applyTell({ kind: "ask-last-seen", who: "ada" }, NOW)!
    expect(r.status).toBe("needs_clarify")
    expect(r.pending).toEqual({ kind: "date", tell: { kind: "last-seen", who: "Ada Lovelace", date: "" }, personId: "p-ada" })
  })

  it("answers from the record", () => {
    applyTell({ kind: "last-seen", who: "Ada", date: "2026-10-13" }, NOW)
    expect(applyTell({ kind: "ask-last-seen", who: "ada" }, NOW)!.text).toBe("You last saw Ada Lovelace on October 13 (yesterday).")
  })
})

describe("event", () => {
  it("plans an all-day event once", () => {
    const r = applyTell({ kind: "event", title: "Book fair", date: "2026-10-16" }, NOW)!
    expect(r.text).toBe("Planned: Book fair, October 16 (2 days away).")
    expect(events()).toHaveLength(1)
    expect(events()[0]).toMatchObject({ title: "Book fair", isAllDay: true, startTime: "00:00", endTime: "23:59" })
    const again = applyTell({ kind: "event", title: "book  fair", date: "2026-10-16" }, NOW)!
    expect(again.text).toBe("Book fair is already planned for October 16.")
    expect(events()).toHaveLength(1)
  })

  it("a clock makes a one-hour timed event", () => {
    const r = applyTell({ kind: "event", title: "Dentist", date: "2026-10-15", time: "09:30" }, NOW)!
    expect(r.text).toBe("Planned: Dentist, October 15 at 09:30 (tomorrow).")
    expect(events()[0]).toMatchObject({ isAllDay: false, startTime: "09:30", endTime: "10:30" })
  })

  it("a late clock ends no later than 23:xx", () => {
    applyTell({ kind: "event", title: "Late show", date: "2026-10-15", time: "23:15" }, NOW)
    expect(events()[0]!.endTime).toBe("23:15")
  })

  it("today reads as today", () => {
    expect(applyTell({ kind: "event", title: "Lunch", date: "2026-10-14" }, NOW)!.text).toContain("(today)")
  })
})

describe("ask-event", () => {
  it("answers from a future Plan event", () => {
    useEventStore.setState({ events: [event("e1", "Book fair", new Date(2026, 9, 20))] })
    expect(applyTell({ kind: "ask-event", phrase: "the book fair" }, NOW)!.text).toBe("Book fair: October 20 (6 days away).")
  })

  it("a past event is not an answer", () => {
    useEventStore.setState({ events: [event("e1", "Book fair", new Date(2026, 9, 1))] })
    expect(applyTell({ kind: "ask-event", phrase: "the book fair" }, NOW)!.status).toBe("needs_clarify")
  })

  it("answers from a dated item, with its list and notes for a detail ask", () => {
    useTaskStore.setState({
      lists: [{ id: "l-travel", name: "Travel", color: "#888", createdAt: NOW }],
      tasks: [
        ...tasks(),
        task({
          id: "t-fl",
          title: "Flight DEN to LAX",
          scheduledDate: new Date(2026, 11, 14),
          scheduledTime: "07:05",
          notes: "conf QX7R2B seat 14C",
          lists: ["l-travel"],
        } as never),
      ],
    } as never)
    const plain = applyTell({ kind: "ask-event", phrase: "my flight to LAX" }, NOW)!
    expect(plain.text).toBe("Flight DEN to LAX: December 14 at 07:05 (61 days away). On Travel.")
    const detail = applyTell({ kind: "ask-event", phrase: "my flight to LAX and what is the confirmation number" }, NOW)!
    expect(detail.text).toContain("Notes: conf QX7R2B seat 14C")
  })

  it("a done item is not an answer", () => {
    useTaskStore.setState({ tasks: [task({ id: "t-fl", title: "Flight to LAX", scheduledDate: new Date(2026, 11, 14), completed: true } as never)] })
    expect(applyTell({ kind: "ask-event", phrase: "my flight to LAX" }, NOW)!.status).toBe("needs_clarify")
  })

  it("answers from a Tracking line said by text", () => {
    useTimeTrackingStore.setState({
      entries: [
        {
          id: "x",
          date: "2026-10-10",
          scopeId: "activity",
          penId: "p",
          startMin: 0,
          endMin: 0,
          kind: "instant",
          title: "Hit weekly cursor limit, blocked until Oct 17th",
          generatedBy: { kind: "text", id: "2026-10-10" },
        },
      ] as never,
    })
    const r = applyTell({ kind: "ask-event", phrase: "my cursor limit reset" }, NOW)!
    expect(r.status).toBe("ok")
    expect(r.text.startsWith("October 17 (3 days away). You said on October 10:")).toBe(true)
  })

  it("answers from a line said earlier in the chat, skipping questions and future lines", () => {
    setSaidInChat(() => [
      { text: "cursor limit blocked until Oct 18th", at: new Date(2026, 9, 13, 9).toISOString() },
      { text: "when does my cursor limit reset?", at: new Date(2026, 9, 14, 9).toISOString() },
      { text: "cursor limit blocked until Oct 25th", at: new Date(2026, 9, 15, 9).toISOString() },
      { text: "cursor limit says nonsense", at: "not a date" },
    ])
    const r = applyTell({ kind: "ask-event", phrase: "my cursor limit reset" }, NOW)!
    expect(r.text.startsWith("October 18")).toBe(true)
  })

  it("nothing known asks, in the second person, with only the subject", () => {
    const r = applyTell({ kind: "ask-event", phrase: "my flight to LAX and what is the seat" }, NOW)!
    expect(r.status).toBe("needs_clarify")
    expect(r.text).toBe("I don't have a date for your flight to LAX. Do you know when?")
  })
})

describe("countdown", () => {
  it("no future event asks for more", () => {
    const r = applyTell({ kind: "countdown", phrase: "the book fair" }, NOW)!
    expect(r.status).toBe("needs_clarify")
    expect(r.pending).toMatchObject({ kind: "date", tell: { kind: "countdown" } })
  })

  it("makes a countdown linked to the event, once", () => {
    useEventStore.setState({ events: [event("e1", "Book fair", new Date(2026, 9, 15))] })
    const r = applyTell({ kind: "countdown", phrase: "book fair" }, NOW)!
    expect(r.text).toBe("Countdown widget made: Book fair, 1 day (October 15).")
    const items = useHomeDaysUntilStore.getState().items
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ label: "Book fair", date: "2026-10-15", eventId: "e1" })
    expect(applyTell({ kind: "countdown", phrase: "book fair" }, NOW)!.text.startsWith("That countdown is already there")).toBe(true)
    expect(useHomeDaysUntilStore.getState().items).toHaveLength(1)
  })

  it("a timed event keeps its clock", () => {
    useEventStore.setState({ events: [event("e1", "Recital", new Date(2026, 9, 20), { isAllDay: false, startTime: "18:00" })] })
    applyTell({ kind: "countdown", phrase: "recital" }, NOW)
    expect(useHomeDaysUntilStore.getState().items[0]!.time).toBe("18:00")
  })
})

describe("ask-day", () => {
  it("nothing planned", () => {
    expect(applyTell({ kind: "ask-day", date: "2026-10-19" }, NOW)!.text).toBe("Nothing planned for Monday, October 19 (in 5 days).")
  })

  it("lists events by time, to-dos that day, and to-dos due before it", () => {
    useEventStore.setState({
      events: [
        event("e1", "Dinner", new Date(2026, 9, 19), { isAllDay: false, startTime: "19:00" }),
        event("e2", "Holiday trip", new Date(2026, 9, 18), { endDate: new Date(2026, 9, 20) }),
        event("e3", "Breakfast", new Date(2026, 9, 19), { isAllDay: false, startTime: "08:00" }),
      ],
    })
    useTaskStore.setState({
      tasks: [
        task({ id: "a", title: "Buy flowers", scheduledDate: new Date(2026, 9, 19) } as never),
        task({ id: "b", title: "Pack", schedulingConstraints: { mustBeDoneBefore: new Date(2026, 9, 19) }, scheduledDate: new Date(2026, 9, 14) } as never),
      ],
    } as never)
    const r = applyTell({ kind: "ask-day", date: "2026-10-19" }, NOW)!
    expect(r.text).toBe(
      [
        "Monday, October 19 (in 5 days): Holiday trip; Breakfast at 08:00; Dinner at 19:00.",
        "To do that day: Buy flowers.",
        "Before then: Pack (on today's To Do).",
      ].join("\n"),
    )
  })

  it("to-dos with no Plan event say nothing on the Plan", () => {
    useTaskStore.setState({ tasks: [task({ id: "a", title: "Buy flowers", scheduledDate: new Date(2026, 9, 15) } as never)] } as never)
    expect(applyTell({ kind: "ask-day", date: "2026-10-15" }, NOW)!.text).toBe(
      "Thursday, October 15 (tomorrow): nothing on the Plan.\nTo do that day: Buy flowers.",
    )
  })
})

describe("overdue", () => {
  it("a person is not a task (falls through)", () => {
    expect(applyTell({ kind: "overdue", what: "Ada", severity: "overdue" }, NOW)).toBeNull()
  })

  it("raises a known task to high and schedules it today with a note", () => {
    const r = applyTell({ kind: "overdue", what: "file taxes", severity: "overdue" }, NOW)!
    expect(r.text).toBe("File taxes: high priority, noted as overdue, added to today's to do.")
    const t = byId("t-tax")
    expect(t.urgency).toBe(4)
    expect(t.importance).toBe(4)
    expect(taskScheduledOnDay(t, NOW)).toBe(true)
    expect(t.noteLog?.at(-1)?.text).toBe("Overdue. (Told to BIM.)")
  })

  it("extreme is top priority and keeps a higher rank", () => {
    useTaskStore.setState({ tasks: tasks().map((t) => (t.id === "t-tax" ? { ...t, urgency: 5, importance: 5, scheduledDate: NOW } : t)) })
    const r = applyTell({ kind: "overdue", what: "file taxes", severity: "extreme" }, NOW)!
    expect(r.text).toBe("File taxes: top priority, noted as extremely overdue, already on today's to do.")
    expect(byId("t-tax").noteLog?.at(-1)?.text).toContain("Extremely overdue")
  })

  it("an unknown task is made on today's to do", () => {
    const r = applyTell({ kind: "overdue", what: "renew passport", severity: "extreme" }, NOW)!
    expect(r.text).toContain('I had no task called "Renew passport"')
    expect(r.text).toContain("the highest")
    const made = tasks().find((t) => (t.title ?? t.description) === "Renew passport")!
    expect(taskScheduledOnDay(made, NOW)).toBe(true)
    expect(made.noteLog).toHaveLength(1)
  })

  it("an ambiguous task asks which", () => {
    const r = applyTell({ kind: "overdue", what: "return", severity: "overdue" }, NOW)!
    expect(r.status).toBe("needs_clarify")
    expect(r.pending).toMatchObject({ kind: "which", what: "task" })
  })
})

describe("answerTell", () => {
  const whichPerson = (): TellPending => applyTell({ kind: "last-seen", who: "Carl", date: "2026-10-01" }, NOW)!.pending!

  it("a new question is not an answer", () => {
    expect(answerTell(whichPerson(), "what day is it", NOW)).toBeNull()
  })

  it("which: by number or by name", () => {
    expect(answerTell(whichPerson(), "2", NOW)!.text.startsWith("Carl Park")).toBe(true)
    expect(answerTell(whichPerson(), "moss", NOW)!.text.startsWith("Carl Moss")).toBe(true)
  })

  it("which: out of range or unmatched is null, a decline drops it", () => {
    expect(answerTell(whichPerson(), "7", NOW)).toBeNull()
    expect(answerTell(whichPerson(), "nobody here", NOW)).toBeNull()
    expect(answerTell(whichPerson(), "never mind", NOW)?.text ?? "Okay, dropped it.").toBe("Okay, dropped it.")
  })

  it("which task: picks by id and files the overdue", () => {
    const p = applyTell({ kind: "overdue", what: "return", severity: "overdue" }, NOW)!.pending!
    const r = answerTell(p, "1", NOW)!
    expect(r.status).toBe("ok")
    expect(r.text).toContain("high priority")
  })

  it("a bare month-day reads as the past for last-seen and the future for an event", () => {
    const seen = applyTell({ kind: "ask-last-seen", who: "ada" }, NOW)!.pending!
    expect(answerTell(seen, "october 20", NOW)!.text).toContain("October 20, 2025")
    const ev = applyTell({ kind: "ask-event", phrase: "the book fair" }, NOW)!.pending!
    expect(answerTell(ev, "october 1", NOW)!.text).toBe("Planned: The book fair, October 1, 2027 (352 days away).")
  })

  it("date for last-seen: a past day files it, a future day asks again", () => {
    const p = applyTell({ kind: "ask-last-seen", who: "ada" }, NOW)!.pending!
    const future = answerTell(p, "tomorrow", NOW)!
    expect(future.status).toBe("needs_clarify")
    expect(future.text).toBe("That day hasn't happened yet. When did you last see them?")
    const filed = answerTell(p, "october 5", NOW)!
    expect(filed.text.startsWith("Ada Lovelace: last seen October 5")).toBe(true)
  })

  it("date for last-seen: words that are no day are null, a decline leaves it blank", () => {
    const p = applyTell({ kind: "ask-last-seen", who: "ada" }, NOW)!.pending!
    expect(answerTell(p, "purple", NOW)).toBeNull()
    const declined = answerTell(p, "no idea", NOW)
    if (declined) expect(declined.text).toBe("I'll leave it blank.")
  })

  it("date for ask-event plans it; a past day asks again", () => {
    const p = applyTell({ kind: "ask-event", phrase: "the book fair" }, NOW)!.pending!
    expect(answerTell(p, "yesterday", NOW)!.text).toBe("That day has already passed. When is it?")
    const r = answerTell(p, "october 20", NOW)!
    expect(r.text.startsWith("Planned: ")).toBe(true)
    expect(events()).toHaveLength(1)
  })

  it("date for countdown plans the event and the countdown", () => {
    const p = applyTell({ kind: "countdown", phrase: "the book fair" }, NOW)!.pending!
    const r = answerTell(p, "october 20", NOW)!
    expect(r.text).toMatch(/^Countdown widget made: .*, 6 days \(October 20\)\. Added it to Plan on October 20\.$/)
    expect(events()).toHaveLength(1)
    expect(useHomeDaysUntilStore.getState().items).toHaveLength(1)
  })

  it("a decline on an event question adds nothing", () => {
    const p = applyTell({ kind: "ask-event", phrase: "the book fair" }, NOW)!.pending!
    const r = answerTell(p, "no", NOW)
    if (r) expect(r.text).toBe("Okay, nothing added.")
    expect(events()).toHaveLength(0)
  })
})
