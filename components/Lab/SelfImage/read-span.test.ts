import { describe, expect, it } from "vitest"
import { earliestChatDay, inSpan, spanBounds } from "./read-span"

describe("read span", () => {
  it("presets end today and dates keep the earlier day first", () => {
    const days = spanBounds({ id: "30", today: "2026-12-16" })
    expect(days.to).toBe("2026-12-16")
    expect(days.days).toBe(30)
    expect(days.from < days.to).toBe(true)
    const swapped = spanBounds({ id: "dates", today: "2026-12-16", customFrom: "2026-06-01", customTo: "2026-01-01" })
    expect(swapped.from).toBe("2026-01-01")
    expect(swapped.to).toBe("2026-06-01")
  })

  it("all time starts at the earliest chat line, and a line outside the span is left out", () => {
    const earliest = earliestChatDay([{ at: "2024-03-02T15:00:00" }, { at: "2026-12-01T08:00:00" }])
    expect(earliest).toBe("2024-03-02")
    const all = spanBounds({ id: "all", today: "2026-12-16", earliest })
    expect(all.from).toBe("2024-03-02")
    expect(all.to).toBe("2026-12-16")
    expect(inSpan("2024-03-02T01:00:00", all.from, all.to)).toBe(true)
    expect(inSpan("2020-01-01T01:00:00", all.from, all.to)).toBe(false)
  })
})