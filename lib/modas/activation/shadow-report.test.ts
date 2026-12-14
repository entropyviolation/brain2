/**
 * M5 shadow report: exit criteria, Told agreement by replay, differences listed, mid-line sentences.
 * Demo fiction only: approved example names, classes of line.
 */
import { describe, expect, it } from "vitest"
import type { Moda } from "@/lib/modas/moda-type"
import { listSensors } from "@/lib/modas/sensors/sensor-type"
import { toldSeeds, toldPatternsFrom } from "@/lib/modas/self-image/told-sensors"
import { toldModaReader } from "@/lib/modas/self-image/told-reader"
import { readToldLine } from "@/lib/modas/self-image/told"
import { activate } from "./activate"
import { ACTIVATION_DEFAULTS } from "./settings"
import { shadowLines, shadowReport } from "./shadow-report"
import type { ActivationRow } from "./types"

const SELF: Moda = { id: "m-self", title: "You", kind: "self", status: "active", by: "seeded", machine: false }
const seedItems = toldSeeds("2026-12-14").map((s) => ({ ...s, type: "sensor" }))
const sensors = listSensors(seedItems)
const patterns = toldPatternsFrom(seedItems)!
const settings = { ...ACTIVATION_DEFAULTS, mode: "shadow" as const }

let n = 0
function row(text: string, day = "2026-12-14"): ActivationRow {
  n += 1
  return { address: `message:bim:t${n}`, source: "chat", order: "said", day, at: `${day}T10:00:00.000Z`, text }
}

const FILLER = [
  "Booked the train for Friday",
  "Lunch with Ada Lovelace went long",
  "Need to call the bank",
  "Read two chapters of Carl Jung",
  "Groceries done",
  "Walked to the park",
  "Fixed the shelf",
  "Wrote the notes up",
  "Sent the invoice",
  "Watered the plants",
]

const base = { sensors, modas: [SELF], settings, names: {}, toldReader: toldModaReader(patterns) }

describe("pattern sensors read sentences", () => {
  it("a `^` pattern fires on a told sentence that is not first in the line", () => {
    const line = "Long day at work. Ate late. I always forget lunch on Mondays"
    expect(readToldLine(line, patterns).map((r) => r.kind)).toEqual(["pattern"])
    const r = activate(row(line), { ...base, rates: new Map() })
    expect(r.fired.map((f) => f.sensorId)).toContain("sensor-told-pattern")
    expect(r.woken).toEqual(["m-self"])
  })

  it("reads the plain form: leading filler cut", () => {
    const r = activate(row("so I really love Marilyn Monroe films"), { ...base, rates: new Map() })
    expect(r.fired.map((f) => f.sensorId)).toContain("sensor-told-likes")
  })
})

describe("shadowReport", () => {
  it("passes on rare told lines that activation reads the same; fails without 14 shadow days", () => {
    const rows = [...FILLER.map((t) => row(t)), row("Busy morning. I always forget lunch on Mondays"), row("I love Marilyn Monroe films")]
    const r = shadowReport({ ...base, rows })
    expect(r.toldRows).toBe(2)
    expect(r.toldSame).toBe(2)
    expect(r.diffs).toEqual([])
    const by = Object.fromEntries(r.criteria.map((c) => [c.id, c.pass]))
    expect(by).toEqual({ "notice-share": true, "mean-woken": true, "told-agreement": true, "caps-per-day": true, "shadow-days": false })
    expect(r.ready).toBe(false)
    expect(shadowLines(r).join("\n")).toContain("stay in shadow")
  })

  it("lists a row the old path read and activation did not, without text unless asked", () => {
    // A switched-off sensor still in the old path's patterns: the reader reads, activation never wakes.
    const off = listSensors(seedItems.map((s) => (s.id === "sensor-told-likes" ? { ...s, attributes: { ...s.attributes, sensorStatus: "retired" } } : s)))
    const rows = [...FILLER.map((t) => row(t)), row("I love Marilyn Monroe films")]
    const r = shadowReport({ ...base, sensors: off, rows })
    expect(r.diffs).toHaveLength(1)
    expect(r.diffs[0]).toMatchObject({ old: ["likes"], via: [], woke: false })
    expect(r.diffs[0]!.text).toBeUndefined()
    expect(r.criteria.find((c) => c.id === "told-agreement")!.pass).toBe(false)
    const withText = shadowReport({ ...base, sensors: off, rows, withText: true })
    expect(withText.diffs[0]!.text).toEqual(["I love Marilyn Monroe films"])
  })

  it("fails notice share when most rows wake something", () => {
    const told = [
      "I love Marilyn Monroe films",
      "I hate cold coffee",
      "I want a quieter flat",
      "I value long letters",
      "Long letters really matter to me",
      "What matters most to me is a calm home",
      "I always read Carl Jung on trains",
    ]
    const rows = [...told, ...FILLER.slice(0, 3)].map((t) => row(t))
    const r = shadowReport({ ...base, rows })
    expect(r.passedNotice).toBe(7)
    expect(r.criteria.find((c) => c.id === "notice-share")!.pass).toBe(false)
  })

  it("a sensor that fires on most rows wakes nothing (base rate)", () => {
    const rows = ["I love tea", "I love Ada Lovelace's notes", "I love long walks", "Groceries done"].map((t) => row(t))
    expect(shadowReport({ ...base, rows }).passedNotice).toBe(0)
  })

  it("counts live shadow days from the trace", () => {
    const trace = Array.from({ length: 14 }, (_, i) => ({
      address: `a${i}`, source: "chat", day: `2026-12-${String(i + 1).padStart(2, "0")}`, at: "", mode: "shadow" as const, topModa: "", topScore: 0,
    }))
    const rows = [...FILLER.map((t) => row(t)), row("I love Marilyn Monroe films")]
    const r = shadowReport({ ...base, rows, trace })
    expect(r.shadowDays).toBe(14)
    expect(r.liveCapsPerDay).toBe(0)
    expect(r.ready).toBe(true)
  })
})
