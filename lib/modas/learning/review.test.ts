/**
 * M6 backtest and review: labels from the seen ledger, a proposed sensor replayed over past rows, promote and retire.
 * Demo fiction only: names from the approved example list, classes of line.
 */
import { describe, expect, it } from "vitest"
import type { Moda } from "@/lib/modas/moda-type"
import { counterKey, EMPTY_COUNTS } from "@/lib/modas/sensors/counters"
import type { Sensor } from "@/lib/modas/sensors/sensor-type"
import { ACTIVATION_DEFAULTS } from "@/lib/modas/activation/settings"
import type { ActivationRow } from "@/lib/modas/activation/types"
import { backtestSensor, labelsFromSeen, type Backtest, type Verdict } from "./backtest"
import { lastFired, reviewHeadline, reviewSensors } from "./review"

const sensor = (over: Partial<Sensor> = {}): Sensor => ({
  id: "s1", title: "S1", kind: "words", spec: "tea", flags: "", family: "", polarity: "excite", layer: "feature", scope: [],
  by: "seed", status: "live", version: 1, createdOn: "2026-12-01", machine: false,
  targets: [{ modaId: "self", weight: 0.9, a: 4, b: 1 }], ...over,
})

const SELF_MODA: Moda = { id: "m-self", title: "You", kind: "self", status: "active", by: "seeded", machine: false }
const ADA: Moda = { id: "m-ada", title: "Ada Lovelace", kind: "person", subject: "item-ada", status: "active", by: "named", machine: false }
const MODAS = [SELF_MODA, ADA]
const SETTINGS = { ...ACTIVATION_DEFAULTS, mode: "shadow" as const }

let k = 0
const row = (text: string, day = "2026-12-10"): ActivationRow => ({ address: `message:bim:r${++k}`, source: "chat", order: "said", day, at: `${day}T10:00:00.000Z`, text })

describe("labelsFromSeen", () => {
  it("reads kept and dropped per address and moda, and a mixed row as dropped", () => {
    const labels = labelsFromSeen({
      "message:bim:a,message:bim:b|m-self|right": true,
      "message:bim:c|m-self|not-a-loop": true,
      "message:bim:a|m-self|wrong": true,
      "message:bim:d|m-ada|keep": true,
      "broken": true,
    })
    expect(labels.get("message:bim:a")?.get("m-self")).toBe("dropped")
    expect(labels.get("message:bim:b")?.get("m-self")).toBe("kept")
    expect(labels.get("message:bim:c")?.get("m-self")).toBe("dropped")
    expect(labels.get("message:bim:d")?.get("m-ada")).toBe("kept")
    expect(labels.size).toBe(4)
  })
})

describe("backtestSensor", () => {
  it("counts fired, changed and precision on judged rows only", () => {
    const rows = [row("tea with Ada"), row("more tea"), row("tea again", "2026-12-11"), row("coffee"), row("nothing")]
    const candidate = sensor({ id: "p1", title: "Tea", status: "proposed", by: "proposed", machine: true, targets: [{ modaId: "self", weight: 0.9, a: 2, b: 2 }] })
    const labels = new Map<string, Map<string, Verdict>>([
      [rows[0]!.address, new Map<string, Verdict>([["m-self", "kept"]])],
      [rows[1]!.address, new Map<string, Verdict>([["m-self", "dropped"]])],
      [rows[3]!.address, new Map<string, Verdict>([["m-self", "kept"]])],
    ])
    const bt = backtestSensor({ candidate, rows, sensors: [], modas: MODAS, settings: SETTINGS, names: {}, labels })
    expect(bt).toMatchObject({ sensorId: "p1", rows: 5, inScope: 5, fired: 3, hits: 1, misses: 1, trials: 2, days: 2 })
    expect(bt.precision).toBe(0.5)
    expect(bt.coverage).toBeCloseTo(0.6, 6)
    // Fires on 60% of rows, over the base-rate cap, so its specificity is 0 and it wakes nothing.
    expect(bt.changed).toBe(0)
    expect(bt.line).toContain("precision 50%")
  })
  it("changes what woke when it is specific enough, and keeps out of rows outside its scope", () => {
    const rows = [row("tea"), ...Array.from({ length: 9 }, (_, i) => row(`line ${i}`)), { ...row("tea"), source: "spend" as const }]
    const candidate = sensor({ id: "p2", kind: "pattern", status: "proposed", by: "proposed", machine: true, scope: ["chat"] })
    const bt = backtestSensor({ candidate, rows, sensors: [], modas: MODAS, settings: SETTINGS, names: {}, labels: new Map() })
    expect(bt).toMatchObject({ inScope: 10, fired: 1, changed: 1, trials: 0, precision: null })
    expect(bt.line).toContain("no judged rows yet")
  })
})

const bt = (over: Partial<Backtest> = {}): Backtest => ({
  sensorId: "p1", version: 1, rows: 100, inScope: 100, fired: 10, coverage: 0.1, changed: 4, hits: 9, misses: 1, trials: 10, precision: 0.9, days: 30, line: "line", golden: [], ...over,
})
const NOW = new Date("2026-12-16T03:00:00.000Z")
const base = { counts: {}, pinned: {}, backtests: new Map<string, Backtest>(), dismissed: new Set<string>(), now: NOW }

describe("reviewSensors", () => {
  it("promotes a proposed sensor past the bar, and not one under it, short of trials, or backtested at another version", () => {
    const p = sensor({ id: "p1", status: "proposed", by: "proposed", machine: true })
    expect(reviewSensors({ ...base, sensors: [p], backtests: new Map([["p1", bt()]]) })).toMatchObject([{ id: "promote:p1:v1", action: "promote" }])
    expect(reviewSensors({ ...base, sensors: [p], backtests: new Map([["p1", bt({ precision: 0.7 })]]) })).toEqual([])
    expect(reviewSensors({ ...base, sensors: [p], backtests: new Map([["p1", bt({ trials: 3, hits: 3, misses: 0, precision: 1 })]]) })).toEqual([])
    expect(reviewSensors({ ...base, sensors: [p], backtests: new Map([["p1", bt({ version: 2 })]]) })).toEqual([])
    expect(reviewSensors({ ...base, sensors: [p] })).toEqual([])
    expect(reviewSensors({ ...base, sensors: [p], backtests: new Map([["p1", bt({ golden: ["I love tea"] })]]) })).toEqual([])
  })
  it("retires a live sensor that went quiet, and not a young one", () => {
    const old = sensor({ id: "s1", createdOn: "2026-06-01" })
    const quiet = { [counterKey("s1", "self", 1)]: { ...EMPTY_COUNTS, fired: 3, firedLast: "2026-08-01T10:00:00.000Z" } }
    const calls = reviewSensors({ ...base, sensors: [old], counts: quiet })
    expect(calls).toMatchObject([{ id: "retire-idle:s1:v1", action: "retire" }])
    expect(calls[0]!.reason).toContain("last 2026-08-01")
    expect(reviewSensors({ ...base, sensors: [old] })[0]!.reason).toContain("never fired")
    expect(reviewSensors({ ...base, sensors: [sensor({ createdOn: "2026-12-01" })] })).toEqual([])
    const recent = { [counterKey("s1", "self", 1)]: { ...EMPTY_COUNTS, fired: 1, firedLast: "2026-12-15T10:00:00.000Z" } }
    expect(reviewSensors({ ...base, sensors: [old], counts: recent })).toEqual([])
  })
  it("retires a weak sensor only when every target is weak, counted, and not pinned", () => {
    const s = sensor({ targets: [{ modaId: "self", weight: 0.4, a: 4, b: 1 }] })
    const weak = { [counterKey("s1", "self", 1)]: { ...EMPTY_COUNTS, fired: 20, firedLast: "2026-12-15T10:00:00.000Z", hits: 0, misses: 20 } }
    expect(reviewSensors({ ...base, sensors: [s], counts: weak })).toMatchObject([{ id: "retire-weak:s1:v1" }])
    expect(reviewSensors({ ...base, sensors: [s], counts: weak, pinned: { "s1|self": true } })).toEqual([])
    const two = sensor({ targets: [{ modaId: "self", weight: 0.4, a: 4, b: 1 }, { modaId: "m-ada", weight: 0.8, a: 4, b: 1 }] })
    expect(reviewSensors({ ...base, sensors: [two], counts: weak })).toEqual([])
  })
  it("skips a dismissed call and a retired sensor, and says the headline", () => {
    const p = sensor({ id: "p1", status: "proposed", by: "proposed", machine: true })
    expect(reviewSensors({ ...base, sensors: [p], backtests: new Map([["p1", bt()]]), dismissed: new Set(["promote:p1:v1"]) })).toEqual([])
    expect(reviewSensors({ ...base, sensors: [sensor({ status: "retired", createdOn: "2026-01-01" })] })).toEqual([])
    const calls = reviewSensors({ ...base, sensors: [p, sensor({ id: "s9", createdOn: "2026-01-01" })], backtests: new Map([["p1", bt()]]) })
    expect(reviewHeadline(calls)).toBe("1 to switch on, 1 to switch off")
  })
  it("finds the last fire across versions", () => {
    const counts = {
      [counterKey("s1", "self", 1)]: { ...EMPTY_COUNTS, firedLast: "2026-11-01T00:00:00.000Z" },
      [counterKey("s1", "self", 2)]: { ...EMPTY_COUNTS, firedLast: "2026-12-01T00:00:00.000Z" },
      [counterKey("s10", "self", 1)]: { ...EMPTY_COUNTS, firedLast: "2026-12-15T00:00:00.000Z" },
    }
    expect(lastFired("s1", counts)).toBe("2026-12-01T00:00:00.000Z")
  })
})
