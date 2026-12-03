import { describe, expect, it } from "vitest"
import { daysLeftLabel, periodDayBounds, todoPeriodKey } from "@/lib/todo-commitment"
import { createScheduledTodoTask } from "./todo-utils"
import { todoViewPhrase } from "./ranges/todo-ranges"
import { isSpanTab, shiftSpan, spanAnchorDate, spanKey, spanLabel, spanPlacement, taskTouchesSpan } from "./span-lens"

const now = new Date(2026, 11, 1, 10)

describe("span lens", () => {
  it("knows season and year", () => {
    expect(isSpanTab("quarter")).toBe(true)
    expect(isSpanTab("year")).toBe(true)
    expect(isSpanTab("month")).toBe(false)
    expect(spanKey("year", now)).toBe("2026")
    expect(spanKey("quarter", now)).toBe("2026-Q4")
    expect(spanLabel("year", "2026")).toBe("Year 2026")
  })

  it("keys match the stored mark keys", () => {
    expect(todoPeriodKey("year", now)).toBe(spanKey("year", now))
  })

  it("year holds year-only rows and dated rows in that year", () => {
    expect(taskTouchesSpan({ scheduledYear: "2026" }, "year", "2026")).toBe(true)
    expect(taskTouchesSpan({ scheduledMonth: "2026-03" }, "year", "2026")).toBe(true)
    expect(taskTouchesSpan({ scheduledMonth: "2027-01" }, "year", "2026")).toBe(false)
    // Season keeps leaving year-only rows on the year.
    expect(taskTouchesSpan({ scheduledYear: "2026" }, "quarter", "2026-Q4")).toBe(false)
  })

  it("pages a year at a time", () => {
    expect(shiftSpan("year", now, 1).getFullYear()).toBe(2027)
    expect(shiftSpan("year", now, -1).getFullYear()).toBe(2025)
  })

  it("adds on the Year lens land on scheduledYear", () => {
    const place = spanPlacement("year", new Date(2027, 5, 1), now)
    expect(place.period).toBe("year")
    const task = createScheduledTodoTask({ description: "Plan the trip", ...place })
    expect(task.scheduledYear).toBe("2027")
    expect(task.scheduledMonth).toBeUndefined()
    expect(spanAnchorDate("year", new Date(2027, 5, 1), now)).toEqual(new Date(2027, 0, 1))
    expect(spanAnchorDate("year", now, now)).toBe(now)
  })

  it("load and title read a year", () => {
    expect(periodDayBounds("year", now)).toEqual({ start: new Date(2026, 0, 1), end: new Date(2026, 11, 31) })
    expect(daysLeftLabel("year", now, now)).toBe("31 days left in year")
    expect(todoViewPhrase("year", now, now)).toBe("this year")
    expect(todoViewPhrase("year", new Date(2027, 0, 1), now)).toBe("next year")
  })
})
