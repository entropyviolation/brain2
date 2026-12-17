import { describe, expect, it } from "vitest"
import { inCoachQuietHours } from "@/lib/coach-bimby/tick"
import { checkInFeeling, checkInPrompt, CHECK_IN_CAP, type CheckInTap } from "./check-in"
import { dayEnd } from "./learn"
import { followRows } from "./rows"
import { emptyLedger, type Action, type Feeling, type Ledger, type Scale, type Step } from "./types"

const DAY = "2026-12-16"
const HOURS = { morning: "09:00", evening: "21:30" }

function at(h: number, min = 0): Date {
  return new Date(2026, 11, 16, h, min)
}

function block(id: string, end: Date, extra: Partial<Action> = {}): Action {
  return {
    id,
    day: DAY,
    at: new Date(end.getTime() - 30 * 60_000).toISOString(),
    end: end.toISOString(),
    what: id,
    kind: "activity",
    said: id,
    source: "tracking",
    asked: [],
    ...extra,
  }
}

function saved(actionId: string, n: number): Feeling {
  const tap: CheckInTap = { energy: (n % 5) as Scale, mood: 1, pull: 2, push: 3 }
  return checkInFeeling(block(actionId, at(12, n)), tap, at(12, n))
}

function ledger(actions: Action[], feelings: Feeling[] = [], steps: Step[] = []): Ledger {
  return {
    ...emptyLedger(),
    actions,
    feelings,
    intentions: steps.length ? [{ id: "i", at: at(9).toISOString(), day: DAY, said: "plan", steps, source: "chat" }] : [],
  }
}

describe("block-end check-in", () => {
  it("a cap of four blocks a fifth ask", () => {
    const feelings = Array.from({ length: CHECK_IN_CAP }, (_, i) => saved(`done-${i}`, i))
    const fifth = block("fifth", at(15, 10))
    const l = ledger([...feelings.map((f, i) => block(`done-${i}`, at(12, i), { asked: ["check-in"] })), fifth], feelings)
    expect(checkInPrompt(l, at(15, 20), false)).toBeNull()
    expect(checkInPrompt(ledger([fifth]), at(15, 20), false)?.id).toBe("fifth")
  })

  it("quiet hours skip, using the person's coach window", () => {
    const walk = block("walk", at(22, 0))
    const l = ledger([walk])
    expect(inCoachQuietHours(at(22, 30), HOURS)).toBe(true)
    expect(inCoachQuietHours(at(8, 59), HOURS)).toBe(true)
    expect(inCoachQuietHours(at(9, 0), HOURS)).toBe(false)
    expect(inCoachQuietHours(at(21, 29), HOURS)).toBe(false)
    expect(checkInPrompt(l, at(22, 30), inCoachQuietHours(at(22, 30), HOURS))).toBeNull()
    expect(checkInPrompt(ledger([block("walk", at(14, 30))]), at(15, 0), inCoachQuietHours(at(15, 0), HOURS))?.id).toBe("walk")
  })

  it("a saved check-in is a feeling row with the four integers", () => {
    const action = block("walk", at(14, 30), { stepId: "s1" })
    const step: Step = { id: "s1", intentionId: "i", order: 0, what: "walk", hedge: "will", verdict: "done", standing: "confirmed", actionId: action.id, repeats: [], asked: [] }
    const feeling = checkInFeeling(action, { energy: 1, mood: 2, pull: 3, push: 0, note: "steady" }, at(14, 40))
    const l = ledger([action], [feeling], [step])
    expect(feeling).toMatchObject({ phase: "after", standing: "confirmed", by: "asked", energy: 1, mood: 2, excitement: 3, resistance: 0, words: "steady", actionId: "walk" })
    expect(followRows(l).some((r) => r.text.includes("check-in energy 1 mood 2 pull 3 push 0"))).toBe(true)
    expect(dayEnd(l, DAY)).toContain("Check-in: energy 1, mood 2, pull 3, push 0 — \"steady\"")
  })

  it("a step dropped on purpose is not a prompt", () => {
    const action = block("plants", at(14, 30), { stepId: "s1" })
    const step: Step = { id: "s1", intentionId: "i", order: 0, what: "water plants", hedge: "maybe", verdict: "dropped", standing: "confirmed", actionId: action.id, repeats: [], asked: [] }
    expect(checkInPrompt(ledger([action], [], [step]), at(15, 0), false)).toBeNull()
  })
})
