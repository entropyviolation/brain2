import { afterEach, describe, expect, it } from "vitest"
import { readDay } from "./day-log-bimby/amend"
import { periodElapsedFraction } from "./habit-period-pace"
import { breakdown, monthTotals, type BudgetRow } from "./budget-math"
import { computeStreak, periodIndex } from "./streaks"

/**
 * Gaps found by profiling real Tracking, habit and budget data by shape
 * (2026-12-06). Tests run in America/Los_Angeles; one case switches the zone
 * to Europe/London, where local midnight is before UTC midnight. Synthetic data.
 */

describe("streaks in a zone east of UTC", () => {
  const saved = process.env.TZ
  afterEach(() => {
    process.env.TZ = saved
  })

  it("gives each day its own index across the spring clock change", () => {
    process.env.TZ = "Europe/London"
    expect(periodIndex(new Date(2026, 2, 30), "day") - periodIndex(new Date(2026, 2, 29), "day")).toBe(1)
    const days = ["2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31"]
    expect(computeStreak(days, { today: new Date(2026, 2, 31, 12) }).current).toBe(5)
  })
})

describe("Day Log BIMBY reads a day", () => {
  const now = new Date(2027, 0, 2, 9)
  it("rolls a slash date in the future back a year, like a month name does", () => {
    expect(readDay("dec 30", now)).toBe("2026-12-30")
    expect(readDay("12/30", now)).toBe("2026-12-30")
  })
  it("refuses a date that does not exist", () => {
    expect(readDay("feb 30", now)).toBeNull()
    expect(readDay("2/30", now)).toBeNull()
    expect(readDay("13/45", now)).toBeNull()
  })
})

describe("habit pace on clock-change days", () => {
  it("counts the 23-hour spring day", () => {
    const f = periodElapsedFraction("daily", new Date(2026, 2, 8), new Date(2026, 2, 8, 23, 0))
    expect(f).toBeCloseTo(22 / 23, 3)
  })
  it("counts the 25-hour fall day", () => {
    const f = periodElapsedFraction("daily", new Date(2026, 10, 1), new Date(2026, 10, 1, 23, 0))
    expect(f).toBeCloseTo(24 / 25, 3)
  })
})

describe("budget totals", () => {
  const row = (r: Partial<BudgetRow> & Pick<BudgetRow, "id" | "date" | "cents" | "kind">): BudgetRow => ({
    origin: "budget",
    name: r.id,
    source: "",
    ...r,
  })
  const rows: BudgetRow[] = [
    row({ id: "pay", date: "2026-11-03", cents: 10000, kind: "earning", source: "Lovelace Labs" }),
    row({ id: "lunch", date: "2026-11-04", cents: 2500, kind: "spend", origin: "log", source: "cafe" }),
    row({ id: "sure", date: "2026-11-20", cents: 5000, kind: "earning", expected: true, certainty: "sure" }),
    row({ id: "maybe", date: "2026-11-22", cents: 1000, kind: "spend", expected: true, certainty: "maybe" }),
    row({ id: "next", date: "2026-12-01", cents: 999, kind: "spend" }),
  ]
  it("splits received from expected, and keeps other months out", () => {
    expect(monthTotals(rows, "2026-11")).toMatchObject({ earned: 10000, spent: 2500, net: 7500, aheadSure: 5000, aheadAll: 4000 })
  })
  it("puts a blank category under Uncategorized and leaves expected rows out", () => {
    expect(breakdown(rows, "spend", "category")).toEqual([{ label: "Uncategorized", cents: 3499 }])
  })
})
