/**
 * Medication BIMBY: linking, backfill planning, and the four code answers. The medicine is made up ("Zorvane",
 * said "zorv"), so no real medicine name is in code or tests. People are demo fiction.
 */
import { describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import type { Task } from "@/lib/types"
import { answerMed, readMedQuestion, tryMedication } from "./ask"
import { buildMedContext } from "./context"
import { planMedicationLinks, withMentionLinks, MENTION_RELATION } from "./link"
import { doseCount, doseNameFromTitle, medIn, medicationRefs } from "./match"
import { MEDICATION_TYPE_ID, MED_ATTR, withMedicationType } from "./type"

const NOW = new Date(2026, 11, 18, 15, 0) // Fri Dec 18 2026, 3:00 PM

const dose = (id: string, date: string, startMin: number, title: string, extra: Partial<TimeEntry> = {}): TimeEntry =>
  ({ id, date, startMin, endMin: startMin, kind: "instant", scopeId: "activity", penId: "intake", title, eventKind: "intake.drug", intakeClass: "drug", ...extra }) as TimeEntry

const item = (id: string, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, description: title, title, stage: "list", createdAt: new Date(2026, 11, 10), completed: false, lists: [], ...extra }) as unknown as Task

const med = (names: string[] = ["zorv"]) => item("med-1", "Zorvane", { type: MEDICATION_TYPE_ID, attributes: { [MED_ATTR.names]: names } })

describe("type", () => {
  it("adds Medication once", () => {
    const once = withMedicationType([])
    expect(once.map((t) => t.id)).toEqual([MEDICATION_TYPE_ID])
    expect(withMedicationType(once)).toBe(once)
  })
})

describe("match", () => {
  it("reads a dose title's medicine and count", () => {
    expect(doseNameFromTitle("zorvane 1 tablet from Ada")).toBe("Zorvane")
    expect(doseNameFromTitle("2 zorvane 10 mg")).toBe("Zorvane")
    expect(doseNameFromTitle("1 tablet")).toBeNull()
    expect(doseCount("2 zorvane")).toBe(2)
    expect(doseCount("zorvane 3 tablets")).toBe(3)
    expect(doseCount("zorvane")).toBe(1)
  })

  it("finds a medication by any of its names, as whole words", () => {
    const meds = medicationRefs([med()])
    expect(medIn("took a zorv", meds)?.id).toBe("med-1")
    expect(medIn("Zorvanes are pricey", meds)?.id).toBe("med-1")
    expect(medIn("zorvaneish", meds)).toBeNull()
  })
})

describe("planMedicationLinks", () => {
  it("makes a Medication item from a drug dose and stamps every dose of it (the backfill)", () => {
    const entries = [dose("e1", "2026-12-10", 540, "zorvane 1 tablet"), dose("e2", "2026-12-11", 560, "Zorvane"), dose("e3", "2026-12-11", 600, "toast", { intakeClass: "food", eventKind: "intake.food" })]
    const plan = planMedicationLinks({ tasks: [], entries, now: NOW })
    expect(plan.create.map((t) => [t.title, t.type])).toEqual([["Zorvane", MEDICATION_TYPE_ID]])
    expect(plan.stamp.map((s) => s.entryId)).toEqual(["e1", "e2"])
    expect(new Set(plan.stamp.map((s) => s.medId))).toEqual(new Set([plan.create[0]!.id]))
  })

  it("does nothing twice: stamped doses and linked items are skipped", () => {
    const m = med()
    const claim = item("c1", "I take zorv late when I sleep in", { type: "claim" })
    const first = planMedicationLinks({ tasks: [m, claim], entries: [dose("e1", "2026-12-10", 540, "zorv 1 tablet")], now: NOW })
    expect(first.create).toEqual([])
    expect(first.stamp).toEqual([{ entryId: "e1", medId: "med-1" }])
    expect(first.link.get("med-1")).toEqual(["c1"])
    const linked = withMentionLinks(m, first.link.get("med-1")!, NOW)
    expect(linked.links?.[0]).toMatchObject({ relation: MENTION_RELATION, targetId: "c1" })
    const again = planMedicationLinks({ tasks: [linked, claim], entries: [dose("e1", "2026-12-10", 540, "zorv 1 tablet", { medicationId: "med-1" })], now: NOW })
    expect(again.stamp).toEqual([])
    expect(again.link.size).toBe(0)
  })

  it("never puts back a link the person removed", () => {
    const linked = withMentionLinks(med(), ["c1"], NOW)
    const removed = { ...linked, links: [] }
    const plan = planMedicationLinks({ tasks: [removed, item("c1", "zorv helps me focus", { type: "claim" })], entries: [], now: NOW })
    expect(plan.link.size).toBe(0)
  })

  it("does not make an item from an intake with no class, but stamps it when it names a known medication", () => {
    const loose = dose("e9", "2026-12-12", 500, "zorv", { intakeClass: undefined, eventKind: "intake" })
    expect(planMedicationLinks({ tasks: [], entries: [loose], now: NOW }).create).toEqual([])
    expect(planMedicationLinks({ tasks: [med()], entries: [loose], now: NOW }).stamp).toEqual([{ entryId: "e9", medId: "med-1" }])
  })
})

describe("answers", () => {
  const entries = [
    dose("e1", "2026-12-12", 540, "zorvane 1 tablet", { medicationId: "med-1" }),
    dose("e2", "2026-12-14", 545, "zorvane 1 tablet", { medicationId: "med-1" }),
    dose("e3", "2026-12-16", 530, "zorvane 2 tablets", { medicationId: "med-1" }),
    dose("e4", "2026-12-18", 555, "zorvane 1 tablet", { medicationId: "med-1" }),
    dose("e5", "2026-12-18", 790, "zorv", { precision: "estimated" }),
  ]
  const claim = item("c1", "I take zorv late when I sleep in", { type: "claim", attributes: { statement: "I take zorv late when I sleep in", claimStatus: "accepted" } })
  const m = withMentionLinks(med(), ["c1"], NOW)
  const ctx = buildMedContext({
    tasks: [m, claim],
    entries,
    hunches: [{ id: "h1", lens: "activity", text: "A second zorv on days with long work blocks", refs: [], days: ["2026-12-16", "2026-12-18"], strength: 0.4, status: "open", firstSeen: "2026-12-16", lastSeen: "2026-12-18" }],
    questions: [{ id: "q1", scope: "day", period: "2026-12-17", text: "Do you take Zorvane before noon?", why: "", hunchIds: [], keys: [], claim: { text: "", kind: "pattern", root: "material" }, refs: [], askedAt: "2026-12-18T09:00:00", answer: { text: "mostly, unless I sleep in", effect: "confirms", at: "2026-12-18T09:05:00" } }],
  })

  it("reads the four questions and leaves others alone", () => {
    expect(readMedQuestion("how many times have I taken zorvane this week?", ctx.meds)?.kind).toBe("count")
    expect(readMedQuestion("when was the last time I took zorv", ctx.meds)?.kind).toBe("last")
    expect(readMedQuestion("what time did I take zorvane today?", ctx.meds)?.kind).toBe("times")
    expect(readMedQuestion("what do you know about zorvane?", ctx.meds)?.kind).toBe("know")
    expect(readMedQuestion("took a zorv", ctx.meds)).toBeNull()
    expect(readMedQuestion("how many times have I gone to the gym this week?", ctx.meds)).toBeNull()
  })

  it("counts this week's doses, unstamped ones included", () => {
    const a = tryMedication("how many times have I taken zorvane this week?", ctx, NOW)!
    // Mon Dec 14 to today: e2, e3, e4 and the unstamped e5.
    expect(a.doses).toBe(4)
    expect(a.text).toBe("You logged Zorvane 4 times this week (5 tablets in all), on 3 days: 2026-12-14 1, 2026-12-16 1, today 2. 1 of those clocks is estimated.")
  })

  it("says the last dose and the one before", () => {
    const a = tryMedication("when was the last time I took zorv?", ctx, NOW)!
    expect(a.text).toContain("today at 1:10 PM (estimated)")
    expect(a.text).toContain("today at 9:15 AM")
  })

  it("lists today's dose times", () => {
    const a = tryMedication("what time did I take zorvane today", ctx, NOW)!
    expect(a.text).toBe("Today you took Zorvane at 9:15 AM and 1:10 PM (est): 2 doses.")
    expect(a.evidence).toHaveLength(2)
  })

  it("says what it knows: doses, told claims, review answers and patterns, rows as evidence", () => {
    const q = readMedQuestion("what do you know about zorvane?", ctx.meds)!
    const a = answerMed(ctx, q, "what do you know about zorvane?", NOW)
    expect(a.text).toMatch(/^Zorvane: 5 doses logged on 4 days since 2026-12-12/)
    expect(a.text).toContain("Also called: zorv.")
    expect(a.text).toContain('You told me: "I take zorv late when I sleep in"')
    expect(a.text).toContain("Review answers:")
    expect(a.text).toContain("Patterns the reviewer saw:")
    expect(a.evidence.some((e) => e.includes("claim (accepted)"))).toBe(true)
    expect(a.evidence.some((e) => e.includes("Intake · zorvane 2 tablets"))).toBe(true)
  })

  it("passes when the person has no Medication item", () => {
    expect(tryMedication("how many times have I taken zorvane this week?", buildMedContext({ tasks: [], entries }), NOW)).toBeNull()
  })
})
