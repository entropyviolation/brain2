import { describe, expect, it } from "vitest"
import {
  buildDeadlineItem,
  calendarEventForDeadline,
  deadlineItems,
  parseDeadlineDate,
} from "@/lib/operation-deadlines"

const NOW = new Date("2026-12-13T12:00:00.000Z")

describe("operation deadlines", () => {
  it("rejects a bad date and builds a calendar event for the item", () => {
    expect(parseDeadlineDate("2026-02-31")).toBeNull()
    expect(buildDeadlineItem({ id: "d", operationId: "op", name: "Master", date: "2026-02-31", now: NOW })).toBeNull()

    const item = buildDeadlineItem({
      id: "d1",
      operationId: "op",
      name: "Master",
      date: "2026-12-20",
      note: "Ada's listening copy",
      now: NOW,
    })
    expect(item?.type).toBe("item")
    expect(item?.attributes?.deadlineOn).toBe("2026-12-20")
    const event = calendarEventForDeadline(item!)
    expect(event).toMatchObject({
      id: "op-deadline-d1",
      title: "Master",
      taskId: "d1",
      isAllDay: true,
      type: "event",
      description: "Ada's listening copy",
    })
    expect(event?.date.getFullYear()).toBe(2026)
    expect(event?.date.getMonth()).toBe(11)
    expect(event?.date.getDate()).toBe(20)

    const later = buildDeadlineItem({ id: "d2", operationId: "op", name: "Press", date: "2026-12-01", now: NOW })!
    expect(deadlineItems([item!, later], "op").map((row) => row.id)).toEqual(["d2", "d1"])
  })
})
