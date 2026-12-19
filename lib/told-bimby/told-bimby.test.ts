import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { forgetBetweenTurns } from "@/lib/ingest/bim-chat-memory"
import { createOperation } from "@/components/Operations/operation-actions"
import { FLIGHT_ATTR, FLIGHT_TYPE_ID } from "@/lib/flight-types"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { storyPlan, storyRecords } from "./apply"
import {
  findStoryDay,
  readLaunchBefore,
  readLessons,
  readPastDayStory,
  readPeople,
  readWorkBlock,
  type StoryRecord,
} from "./read"
import { resetToldForTests } from "./run"

// Dec 18 2026, 11:51 local.
const now = new Date(2026, 11, 18, 11, 51)

/** A minimal Flight item a story or a launch deadline can land on. */
function flightTask(departDate: string, to = "JFK", from = "SFO"): Task {
  return {
    id: `flight-${departDate}-${from}-${to}`,
    type: FLIGHT_TYPE_ID,
    description: "Flight",
    title: "Flight",
    stage: "inbox",
    createdAt: new Date(2026, 0, 1),
    completed: false,
    lists: [],
    attributes: {
      [FLIGHT_ATTR.departureAirport]: from,
      [FLIGHT_ATTR.arrivalAirport]: to,
      [FLIGHT_ATTR.departureTime]: `${departDate}T08:00`,
    },
  } as unknown as Task
}

beforeEach(() => {
  resetAllStores()
  resetToldForTests()
  forgetBetweenTurns()
  useBimChatStore.setState({ lines: [], busy: false })
  useReportStore.setState({ plans: {}, order: [] })
  useTaskStore.setState({ tasks: [] })
})

// ── the pure readers ────────────────────────────────────────────────────────

describe("readPastDayStory", () => {
  const line =
    "when I flew to New York in November … got to the airport at 11pm, had nowhere to go, met up with Ada Lovelace. Lessons: be more communicative, book flights well in advance"

  it("reads the place, month, people and lessons of a past-day story", () => {
    const story = readPastDayStory(line, now, [])!
    expect(story).toBeTruthy()
    expect(story.place).toBe("New York")
    expect(story.month).toEqual({ month: 10, year: 2026 })
    expect(story.people).toEqual(["Ada Lovelace"])
    expect(story.lessons).toEqual(["be more communicative", "book flights well in advance"])
  })

  it("leaves a question and a bare travel line alone", () => {
    expect(readPastDayStory("when am I flying to New York?", now, [])).toBeNull()
    expect(readPastDayStory("I flew to New York", now, [])).toBeNull()
    expect(readPastDayStory("had coffee with Ada Lovelace", now, [])).toBeNull()
  })
})

describe("readPeople and readLessons", () => {
  it("matches known people whole and a title-cased name after a person verb", () => {
    expect(readPeople("met up with Ada Lovelace", [])).toEqual(["Ada Lovelace"])
    expect(readPeople("hung out with Carl Jung and Ada Lovelace", ["Carl Jung"])).toEqual(["Carl Jung", "Ada Lovelace"])
    expect(readPeople("had nowhere to go", [])).toEqual([])
  })

  it("reads a lessons list and a stated lesson", () => {
    expect(readLessons("Lessons: be more communicative, book flights in advance")).toEqual([
      "be more communicative",
      "book flights in advance",
    ])
    expect(readLessons("next time I'll book flights well in advance")).toEqual(["book flights well in advance"])
    expect(readLessons("it was a good day")).toEqual([])
  })
})

describe("findStoryDay", () => {
  const story = readPastDayStory("when I flew to New York in November ... got to the airport late and met up with Ada Lovelace", new Date(2026, 11, 18), [])!

  it("lands the story on the matching past flight's departure day", () => {
    const records: StoryRecord[] = [
      { title: "SFO → JFK", date: "2026-11-14", where: "New York" },
      { title: "LAX → ORD", date: "2026-11-20", where: "Chicago" },
    ]
    const day = findStoryDay(story, records, now)
    expect(day?.date).toBe("2026-11-14")
    expect(day?.why).toContain("November")
  })

  it("falls back to the named month's last day when no record matches", () => {
    const day = findStoryDay(story, [], now)
    expect(day?.date).toBe("2026-11-30")
    expect(day?.guessed).toBe(true)
  })
})

describe("readLaunchBefore", () => {
  it("splits the named projects and the trip place", () => {
    expect(readLaunchBefore("Launch Lighthouse Film, Moth Parade Site and Brain2 before New York")).toEqual({
      items: ["Lighthouse Film", "Moth Parade Site", "Brain2"],
      place: "New York",
    })
  })

  it("leaves a goal line to the head-list lane", () => {
    expect(readLaunchBefore("goal: launch all apps before my flight home for christmas")).toBeNull()
  })
})

describe("readWorkBlock", () => {
  it("reads the operation and its short asides", () => {
    expect(readWorkBlock("I've mostly been working on Lighthouse Film this whole time with short asides on Moth Parade")).toEqual({
      op: "Lighthouse Film",
      asides: ["Moth Parade"],
    })
  })

  it("leaves other lines alone", () => {
    expect(readWorkBlock("I finished the Lighthouse Film")).toBeNull()
  })
})

// ── the pure writers ────────────────────────────────────────────────────────

describe("storyRecords and storyPlan", () => {
  it("turns a past flight into a story record with its destination city", () => {
    const records = storyRecords([flightTask("2026-11-14")])
    expect(records).toHaveLength(1)
    expect(records[0]!.date).toBe("2026-11-14")
    expect(records[0]!.where).toBe("New York")
  })

  it("skips a completed flight; future records are filtered to the past later", () => {
    const done = { ...flightTask("2026-11-14"), completed: true }
    expect(storyRecords([done])).toHaveLength(0)
    // The record list is date-agnostic; `findStoryDay` keeps only days before today.
    expect(storyRecords([flightTask("2027-01-02")])).toHaveLength(1)
  })

  it("proposes one day note, one note per person and one reminder per lesson", () => {
    const story = readPastDayStory(
      "when I flew to New York in November … met up with Ada Lovelace. Lessons: be more communicative, book flights in advance",
      now,
      [],
    )!
    const plan = storyPlan(story, { date: "2026-11-14", why: "SFO → JFK (November)" }, now)
    const kinds = plan.effects.map((e) => e.kind)
    expect(kinds).toEqual(["day-note", "person-note", "reminder", "reminder"])
    const note = plan.effects.find((e) => e.kind === "person-note")!
    expect(note.fields.find((f) => f.key === "person")?.value).toBe("Ada Lovelace")
    expect(plan.trace.length).toBeGreaterThan(1)
  })
})

// ── in BIM chat, one undo step each ─────────────────────────────────────────

describe("in BIM chat", () => {
  it("sets each operation's launch deadline to the flight's departure day", async () => {
    createOperation("Lighthouse Film")
    createOperation("Moth Parade Site")
    createOperation("Brain2")
    useTaskStore.setState({ tasks: [...useTaskStore.getState().tasks, flightTask("2026-12-25")] })

    const r = await sendToBim("Launch Lighthouse Film, Moth Parade Site and Brain2 before New York", now)
    expect(r.route).toMatch(/^TOLD · launch/)

    for (const name of ["Lighthouse Film", "Moth Parade Site", "Brain2"]) {
      const op = useTaskStore.getState().tasks.find((t) => t.title === name)!
      expect(op.attributes?.[OPERATION_ATTR.targetDate]).toBe("2026-12-25")
      expect(op.deadline?.getFullYear()).toBe(2026)
      expect(op.deadline?.getMonth()).toBe(11)
      expect(op.deadline?.getDate()).toBe(25)
    }
  })

  it("asks for the day when no trip matches the place", async () => {
    createOperation("Lighthouse Film")
    const r = await sendToBim("Launch Lighthouse Film before Tokyo", now)
    expect(r.route).toContain("TOLD · launch · asked")
    expect(r.text).toContain("What day does it leave?")
  })

  it("files a past-day story as one acceptable card", async () => {
    useTaskStore.setState({ tasks: [flightTask("2026-11-14")] })

    const r = await sendToBim(
      "when I flew to New York in November … got to the airport at 11pm, had nowhere to go, met up with Ada Lovelace. Lessons: be more communicative, book flights well in advance",
      now,
    )
    expect(r.route).toContain("TOLD · story · card")
    expect(r.reportId).toBeTruthy()

    const plan = useReportStore.getState().plans[r.reportId!]
    expect(plan).toBeTruthy()
    expect(plan!.effects.map((e) => e.kind)).toEqual(["day-note", "person-note", "reminder", "reminder"])
    const note = plan!.effects.find((e) => e.kind === "person-note")!
    expect(note.fields.find((f) => f.key === "person")?.value).toBe("Ada Lovelace")
    const dayNote = plan!.effects.find((e) => e.kind === "day-note")!
    expect(dayNote!.fields.find((f) => f.key === "date")?.value).toBe("2026-11-14")
  })

  it("logs a work block on the operation from the last sitting until now", async () => {
    const op = createOperation("Lighthouse Film")
    const sitting: Task["timeLogs"] = [
      { id: "log-1", date: "2026-12-18", startTime: "09:00", endTime: "10:00", durationMinutes: 60, notes: "worked on lighthouse film", activityLabel: "worked on lighthouse film", taskId: op.id },
    ]
    useTaskStore.setState({ tasks: useTaskStore.getState().tasks.map((t) => (t.id === op.id ? { ...t, timeLogs: sitting } : t)) })

    const r = await sendToBim("I've mostly been working on Lighthouse Film this whole time with short asides on Moth Parade", now)
    expect(r.route).toMatch(/^TOLD · work/)
    expect(r.text).toContain("Logged")
  })
})
