import { describe, expect, it } from "vitest"
import { daysBetween, phoneQuietLine, quietReminderDue } from "./phone-quiet"

const base = { today: "2026-12-16", macDate: "2026-12-16" }

describe("phone quiet", () => {
  it("stays quiet about yesterday and about a phone that never shared", () => {
    expect(phoneQuietLine({ ...base, locationDate: "2026-12-15", healthDate: "2026-12-15" })).toBeNull()
    expect(phoneQuietLine({ ...base })).toBeNull()
    expect(phoneQuietLine({ today: "2026-12-16", locationDate: "2026-12-10" })).toBeNull()
  })

  it("speaks when Location and Health stopped and the Mac is still filing", () => {
    const line = phoneQuietLine({ ...base, locationDate: "2026-12-10", healthDate: "2026-12-10" })
    expect(line).toMatch(/since 2026-12-10/)
    expect(line).toMatch(/Open the app/)
  })

  it("uses the newer of Location and Health", () => {
    expect(phoneQuietLine({ ...base, locationDate: "2026-12-10", healthDate: "2026-12-16" })).toBeNull()
  })

  it("counts calendar days and spaces reminders", () => {
    expect(daysBetween("2026-12-10", "2026-12-16")).toBe(6)
    expect(daysBetween("nope", "2026-12-16")).toBeNull()
    const now = Date.parse("2026-12-16T12:00:00Z")
    expect(quietReminderDue(undefined, now)).toBe(true)
    expect(quietReminderDue(new Date(now - 3 * 3600 * 1000).toISOString(), now)).toBe(false)
    expect(quietReminderDue(new Date(now - 13 * 3600 * 1000).toISOString(), now)).toBe(true)
  })
})
