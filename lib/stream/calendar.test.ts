import { describe, expect, it } from "vitest"
import { isObservationAddress } from "@/lib/graph/vault-graph"
import { calendarProposals, peopleInTitle } from "@/lib/modas/self-image/calendar-reader"
import { checkClaim } from "@/lib/modas/claim"
import { calendarDays, calendarEventId, calendarRows, calendarRowsRange, type StreamCalendarEvent } from "./calendar"
import { heartbeat, sourceLive, streamCounts, streamOf, streamRange } from "./stream"

const d = (day: string) => {
  const [y, m, dd] = day.split("-").map(Number)
  return new Date(y!, m! - 1, dd!)
}

const events: StreamCalendarEvent[] = [
  { id: "e1", title: "Lunch with Ada Lovelace", date: d("2026-12-10"), startTime: "12:30", endTime: "13:30", type: "event" },
  { id: "e2", title: "Conference in Vienna", date: d("2026-12-10"), endDate: d("2026-12-12"), isAllDay: true, startTime: "00:00", endTime: "23:59", type: "event" },
  { id: "e3", title: "Write chapter", date: d("2026-12-10"), startTime: "09:00", endTime: "10:00", type: "task", taskId: "t1" },
  { id: "e4", title: "  ", date: d("2026-12-10"), startTime: "08:00", endTime: "09:00", type: "event" },
]

describe("calendar rows", () => {
  it("spans multi-day events and skips To Dos on the grid and empty titles", () => {
    expect(calendarDays(events[1]!)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"])
    const rows = calendarRows(events, "2026-12-10")
    expect(rows.map((r) => [r.text, r.kind, r.startMin, r.endMin])).toEqual([
      ["Lunch with Ada Lovelace", "timed", 750, 810],
      ["Conference in Vienna", "all-day", undefined, undefined],
    ])
    expect(calendarRows(events, "2026-12-11").map((r) => r.text)).toEqual(["Conference in Vienna"])
  })

  it("addresses rows so a claim can cite them", () => {
    const [row] = calendarRows(events, "2026-12-10")
    expect(row!.address).toBe("calendar:e1@2026-12-10")
    expect(isObservationAddress(row!.address)).toBe(true)
    expect(calendarEventId(row!.address)).toBe("e1")
    expect(row!.order).toBe("recorded")
  })

  it("joins the Stream, its counts, the range read, and the heartbeat", () => {
    const rows = streamOf("2026-12-10", { calendar: events })
    expect(streamCounts(rows).calendar).toBe(2)
    expect(streamOf("2026-12-10", {}).length).toBe(0)
    const range = streamRange("2026-12-09", "2026-12-12", { calendar: events })
    for (const day of ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]) expect(range.get(day)).toEqual(streamOf(day, { calendar: events }))
    const beats = heartbeat(range)
    expect(sourceLive(beats, "calendar", "2026-12-11")).toBe(true)
    expect(sourceLive(beats, "calendar", "2026-12-09")).toBe(false)
  })
})

describe("calendar reader", () => {
  const today = "2026-12-13"
  // Choir on four Tuesdays; Carl Jung seen three times; a trip ahead.
  const week: StreamCalendarEvent[] = [
    ...["2026-11-17", "2026-11-24", "2026-12-01", "2026-12-08"].map((day, i) => ({ id: `ch${i}`, title: "Choir", date: d(day), startTime: "19:00", endTime: "21:00" })),
    { id: "j1", title: "Coffee with Carl Jung", date: d("2026-11-20"), startTime: "10:00", endTime: "11:00" },
    { id: "j2", title: "Walk w/ Carl", date: d("2026-12-02"), startTime: "17:00", endTime: "18:00" },
    { id: "j3", title: "Dinner Carl Jung", date: d("2026-12-09"), startTime: "20:00", endTime: "22:00" },
    { id: "m1", title: "Lunch with Marilyn Monroe", date: d("2026-12-03"), startTime: "12:00", endTime: "13:00" },
    { id: "t1", title: "Fly to Zurich", date: d("2026-12-20"), endDate: d("2026-12-22"), isAllDay: true },
    { id: "t2", title: "Choir", date: d("2026-12-15"), startTime: "19:00", endTime: "21:00" },
    { id: "far", title: "Dentist", date: d("2027-06-01"), startTime: "09:00", endTime: "10:00" },
  ]
  const rows = calendarRowsRange(week, "2026-08-15", "2027-12-31")
  const proposals = calendarProposals(rows, today, { people: ["Carl Jung"] })

  it("reads names after with, w/, and from the people list", () => {
    expect(peopleInTitle("Coffee with Carl Jung")).toEqual(["Carl Jung"])
    expect(peopleInTitle("Sync with the Team")).toEqual([])
    expect(peopleInTitle("Walk w/ Carl", ["Carl Jung"])).toEqual(["Carl"])
    expect(peopleInTitle("Dinner Carl Jung", ["Carl Jung"])).toEqual(["Carl Jung"])
  })

  it("proposes a routine on its weekday, citing every row", () => {
    const routine = proposals.find((p) => p.title === "Routine: Choir")!
    expect(routine).toMatchObject({ kind: "pattern", face: "lived", order: "counted", by: "derived", me: "spiritual", seenFirst: "2026-11-17", seenLast: "2026-12-08" })
    expect(routine.text).toBe('"Choir" on the calendar on Tuesdays, 3+ times')
    expect(routine.supportedBy).toHaveLength(4)
  })

  it("proposes people seen often enough, as a social claim", () => {
    const seen = proposals.filter((p) => p.me.startsWith("social:") && p.kind === "pattern")
    expect(seen.map((p) => p.me)).toEqual(["social:Carl Jung"])
    expect(seen[0]!.supportedBy).toEqual(["calendar:j1@2026-11-20", "calendar:j3@2026-12-09"])
  })

  it("proposes upcoming plans, not routines and not past the window", () => {
    const plans = proposals.filter((p) => p.kind === "plan")
    expect(plans.map((p) => p.text)).toEqual(['"Fly to Zurich" on the calendar from 2026-12-20 to 2026-12-22'])
    expect(plans[0]!.supportedBy).toHaveLength(3)
  })

  it("passes the claim check, and a later read words each claim the same", () => {
    for (const p of proposals) expect(checkClaim(p)).toEqual([])
    const more = calendarRowsRange([...week, { id: "ch9", title: "Choir", date: d("2026-12-15") }], "2026-08-15", "2027-12-31")
    const later = calendarProposals(more, "2026-12-16", { people: ["Carl Jung"] })
    expect(later.find((p) => p.title === "Routine: Choir")!.text).toBe(proposals.find((p) => p.title === "Routine: Choir")!.text)
  })
})
