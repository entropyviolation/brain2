import { describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import type { TrackScope } from "@/lib/time-tracking-store"
import { appUse, appUseText, asksScreenTime, namedApps } from "./app-use"

const NOW = new Date(2026, 11, 1, 7, 16)
const scopes = [{ id: "screentime", name: "Screen Time", pens: [{ id: "st-app-adobe-photoshop-2025", name: "Adobe Photoshop 2025", color: "#000" }, { id: "st-app-adobe-acrobat", name: "Adobe Acrobat", color: "#000" }] }] as unknown as TrackScope[]
const block = (date: string, startMin: number, endMin: number, penId = "st-app-adobe-photoshop-2025"): TimeEntry => ({ id: `${date}-${startMin}`, date, scopeId: "screentime", penId, startMin, endMin }) as TimeEntry

describe("appUse", () => {
  const line = "i was doing it on photoshop so u can use screentime to determine exactly when i stopped working on that 3 documents thing"
  it("finds the app the line names and when it was last used", () => {
    expect(asksScreenTime(line)).toBe(true)
    expect(asksScreenTime("when did i stop using photoshop")).toBe(true)
    expect(asksScreenTime("made pasta")).toBe(false)
    const apps = namedApps(line, scopes)
    expect(apps.map((a) => a.name)).toEqual(["Adobe Photoshop 2025"])
    const entries = [block("2026-11-30", 21 * 60 + 12, 22 * 60), block("2026-11-30", 22 * 60 + 5, 23 * 60 + 40), block("2026-12-01", 5, 167), block("2026-11-29", 600, 700), block("2026-12-01", 200, 260, "st-app-adobe-acrobat")]
    const use = appUse(apps[0]!, entries, NOW)!
    expect(use.sessions).toHaveLength(2)
    expect(use.lastEnd.getHours()).toBe(2)
    expect(use.lastEnd.getMinutes()).toBe(47)
    expect(appUseText(use)).toBe("Adobe Photoshop 2025 on Screen Time, yesterday noon to now: 9:12 PM–11:40 PM, 12:05 AM–2:47 AM (5 h 10 min). Last used 2:47 AM, so that is when you stopped.")
  })
  it("says nothing for an app with no blocks", () => {
    expect(appUse({ id: "st-app-x", name: "X" }, [], NOW)).toBeNull()
  })
})
