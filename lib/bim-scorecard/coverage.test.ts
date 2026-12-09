import { describe, expect, it } from "vitest"
import { coverageMap, formatCoverage, labelOrder, usageArea } from "./coverage"

describe("coverage map", () => {
  const lines = [...Array(40)].map(() => ({ expectedLane: "track" })).concat([{ expectedLane: "money" }])
  const drafts = [
    ...[...Array(6)].map((_, i) => ({ text: `spent ${i} on lunch`, user: "7", replyKind: "event-log", proposed: { expectedLane: "money" }, ts: `2026-12-05T0${i}:00:00Z` })),
    { text: "walked to the park", user: "1", replyKind: "event-log", ts: "2026-12-05T09:00:00Z" },
  ]

  it("puts a used, thin area first and names the user who leans on it", () => {
    const map = coverageMap({ lines, drafts, lanes: ["track", "money", "kitchen"] })
    expect(map.areas[0]!.area).toBe("money")
    expect(map.areas.find((a) => a.area === "money")).toMatchObject({ tests: 1, usage: 6, thin: true, byUser: { "7": 6 } })
    expect(map.areas.find((a) => a.area === "track")!.thin).toBe(false)
    expect(map.leans.find((l) => l.user === "7")!.areas[0]!.area).toBe("money")
    expect(map.areas.some((a) => a.area === "convo:undo")).toBe(true)
    expect(formatCoverage(map)).toContain("| money | 1 (thin) | 6")
  })

  it("leaves out a set row with no lane instead of making an undefined area", () => {
    const rows = [...lines, { text: "a line check" } as unknown as { expectedLane: string }, { expectedLane: "" }]
    const map = coverageMap({ lines: rows, drafts, lanes: ["track", "money"] })
    expect(map.areas.every((x) => typeof x.area === "string" && x.area.length > 0)).toBe(true)
    expect(map.areas.find((x) => x.area === "track")!.tests).toBe(40)
  })

  it("reads an unlabelled line by what BIM did, and skips a skipped one", () => {
    expect(usageArea({ text: "x", replyKind: undefined })).toBe("unread")
    expect(usageArea({ text: "x", proposed: { skip: true } })).toBeNull()
    expect(usageArea({ text: "milk", proposed: { expectedLane: "shopping" } })).toBe("shopping")
  })

  it("orders the labelling queue: told first, then need", () => {
    const map = coverageMap({ lines, drafts, lanes: ["track", "money"] })
    const order = labelOrder(
      [
        { text: "walked", replyKind: "event-log", ts: "1", proposed: { expectedLane: "track" } },
        { text: "spent 5", ts: "2", proposed: { expectedLane: "money" } },
        { text: "undo that", ts: "3", flags: ["undone"] },
      ],
      map,
    )
    expect(order.map((d) => d.text)).toEqual(["undo that", "spent 5", "walked"])
  })
})
