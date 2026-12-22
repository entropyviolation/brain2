import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { bimbyTurnRow, isMiss } from "@/lib/agents/bimby-misses"
import { formatSummary, isoWeek, readRows, summarizeMisses } from "./bimby-misses.mjs"

describe("bimby misses", () => {
  it("builds a row with no words of the line", () => {
    const row = bimbyTurnRow("lists-helper", "chat1", 4, "none", "books", new Date(2026, 11, 21, 9))
    expect(row).toEqual({ bimby: "lists-helper", lineId: "chat1:4", read: "none", focusList: "books", day: "2026-12-21" })
    expect(isMiss(row)).toBe(true)
    expect(isMiss({ read: "add-items" })).toBe(false)
  })

  it("reads ISO weeks across a year end", () => {
    expect(isoWeek("2026-12-21")).toBe("2026-W52")
    expect(isoWeek("2027-01-01")).toBe("2026-W53")
    expect(isoWeek("2027-01-04")).toBe("2027-W01")
  })

  it("counts misses per BIMBY per week, a resent line once", () => {
    const rows = [
      { bimby: "lists-helper", lineId: "a:1", read: "none", soft: "add-items", day: "2026-12-21" },
      { bimby: "lists-helper", lineId: "a:1", read: "none", day: "2026-12-21" },
      { bimby: "lists-helper", lineId: "a:3", read: "add-items", day: "2026-12-22" },
      { bimby: "lists-helper", lineId: "a:5", read: "error", day: "2026-12-23" },
      { bimby: "lists-helper", lineId: "a:7", read: "add-items", day: "2026-12-29" },
      { bimby: "habits", lineId: "h:1", read: "log", day: "2026-12-21" },
    ]
    const sums = summarizeMisses(rows)
    expect(sums.map((s: { week: string; bimby: string; lines: number; misses: number }) => [s.week, s.bimby, s.lines, s.misses])).toEqual([
      ["2026-W52", "habits", 1, 0],
      ["2026-W52", "lists-helper", 3, 2],
      ["2026-W53", "lists-helper", 1, 0],
    ])
    expect(sums.map((s: { soft: number }) => s.soft)).toEqual([0, 1, 0])
    expect(formatSummary(sums)).toContain("67%")
  })

  it("reads only bimby-turn rows from the folder and skips broken lines", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bimby-misses-"))
    fs.writeFileSync(
      path.join(dir, "2026-12-21.jsonl"),
      [
        JSON.stringify({ kind: "bimby-turn", record: { bimby: "lists-helper", lineId: "a:1", read: "none", day: "2026-12-21" } }),
        "{broken",
        JSON.stringify({ kind: "trace", record: {} }),
      ].join("\n"),
    )
    expect(readRows(dir)).toHaveLength(1)
    expect(formatSummary([])).toBe("No BIMBY turns logged yet.")
  })
})
