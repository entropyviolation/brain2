import { describe, expect, it } from "vitest"
import { recall, precision, totalRecovery } from "@/lib/bim-scorecard/self-image"
import { emitLife } from "./emit"
import { syntheticSection } from "./harness"
import { PERSONAS } from "./personas"
import { formatSyntheticReport } from "./report"

// Floors are today's numbers (2026-12-13). A reader that loses ground fails CI; raise a floor when a miss is fixed.
const { section, scores } = syntheticSection(PERSONAS)

describe("synthetic lives", () => {
  if (process.env.SELFIMAGE_SYNTHETIC_PRINT) it("prints the report", () => void process.stdout.write(`\n${formatSyntheticReport(section, scores)}\n`))

  it("is seeded: the same persona gives the same rows", () => {
    expect(JSON.stringify(emitLife(PERSONAS[0]!).vault)).toBe(JSON.stringify(emitLife(PERSONAS[0]!).vault))
  })

  it("holds the claim floors", () => {
    expect(recall(totalRecovery(section.claims!))).toBeGreaterThanOrEqual(28 / 32)
    expect(precision(totalRecovery(section.claims!))).toBeGreaterThanOrEqual(42 / 45)
    expect(recall(section.bySource!.told!)).toBe(1)
    expect(recall(section.bySource!.calendar!)).toBe(1)
  })

  it("holds the loop floors", () => {
    expect(recall(totalRecovery(section.loops!))).toBeGreaterThanOrEqual(33 / 35)
    expect(precision(totalRecovery(section.loops!))).toBe(1)
    expect(section.loopFates!.right).toBeGreaterThanOrEqual(32)
    expect(section.forgetting!.found).toBeGreaterThanOrEqual(8)
    expect(section.cues!.cued).toBeGreaterThanOrEqual(8)
  })

  it("closes a life change with until and never tombstones a true claim", () => {
    expect(section.change!.readChanged).toBe(3)
    expect(section.change!.closed).toBeGreaterThanOrEqual(2)
    expect(section.change!.wrongTombstones).toBe(0)
  })

  it("holds the section 23 numbers", () => {
    expect(section.correction.wrong).toBeLessThanOrEqual(3)
    expect(section.answers.right).toBeGreaterThanOrEqual(13)
    expect(section.calibration.brier!).toBeLessThanOrEqual(0.11)
    expect(section.forecasts!.right).toBe(2)
  })
})
