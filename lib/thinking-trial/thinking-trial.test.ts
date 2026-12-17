import { beforeEach, describe, expect, it } from "vitest"
import { emptyLedger, type Feeling, type Ledger, type Step } from "@/lib/follow-through/types"
import { buildTrial, fortnightArms, keepAssignment } from "./assign"
import { armGap } from "./result"
import { dayDoneShare, eveningMark } from "./outcome"
import { startThinkingTrial, useThinkingTrialStore } from "./store"

const START = new Date(2026, 11, 16, 9, 0, 0)
const A = "worry-postponement"
const B = "next-action"

function shares(arm: string, values: number[]) {
  return values.map((share) => ({ arm, share, checkIn: null }))
}

describe("ways of thinking", () => {
  beforeEach(() => {
    useThinkingTrialStore.setState({ trial: null })
  })

  it("keeps a day's assignment when the review is opened again", () => {
    const trial = buildTrial(A, B, START, 11)!
    const day = trial.days[0]!
    const arm = trial.assignment[day]
    expect(keepAssignment(trial, day, arm === A ? B : A, false)).toBe(trial)
    expect(keepAssignment(trial, day, arm === A ? B : A, true)).toBe(trial)
    const bare = { ...trial, assignment: {} }
    expect(keepAssignment(bare, day, A, true).assignment).toEqual({})
    const first = startThinkingTrial(A, B, START, 11)!
    const again = startThinkingTrial("self-compassion", "reframe-should", START, 99)
    expect(again).toBe(first)
    expect(again!.assignment[day]).toBe(first.assignment[day])
  })

  it("uses both strategies across a seeded fortnight", () => {
    const order = fortnightArms(20261216, [A, B])
    expect(order).toHaveLength(14)
    expect(new Set(order)).toEqual(new Set([A, B]))
    const trial = buildTrial(A, B, START, 20261216)!
    expect(new Set(Object.values(trial.assignment))).toEqual(new Set([A, B]))
    expect(buildTrial(A, B, START, 20261216)!.assignment).toEqual(trial.assignment)
  })

  it("hides the interval under a handful of days", () => {
    const gap = armGap([A, B], [...shares(A, [0.9, 0.8, 0.7, 0.9]), ...shares(B, [0.2, 0.1, 0.2, 0.3])])
    expect(gap.interval).toBeNull()
    expect(gap.difference).toBeNull()
    expect(gap.winner).toBeNull()
    expect(gap.text.toLowerCase()).toContain("not enough yet")
  })

  it("reports a difference when the toy gap is clear", () => {
    const gap = armGap(
      [A, B],
      [...shares(A, [0.85, 0.9, 0.95, 0.88, 0.92, 0.9]), ...shares(B, [0.15, 0.2, 0.25, 0.18, 0.22, 0.2])],
    )
    expect(gap.interval).not.toBeNull()
    expect(gap.interval![0]).toBeGreaterThan(0)
    expect(gap.winner).toBe(A)
    expect(gap.text.toLowerCase()).toContain("difference")
    expect(gap.text.toLowerCase()).not.toContain("not enough")
  })

  it("reads the day's done share and a stored evening check-in", () => {
    const step = (verdict: Step["verdict"]): Step => ({
      id: verdict,
      intentionId: "i",
      order: 0,
      what: verdict,
      hedge: "will",
      verdict,
      standing: "confirmed",
      repeats: [],
      asked: [],
    })
    const ledger: Ledger = {
      ...emptyLedger(),
      intentions: [{ id: "i", at: "2026-12-16T09:00:00", day: "2026-12-16", said: "plan", steps: [step("done"), step("dropped"), step("open")], source: "chat" }],
      feelings: [
        {
          id: "f",
          at: "2026-12-16T21:10:00",
          day: "2026-12-16",
          phase: "after",
          energy: 2,
          mood: 3,
          excitement: 1,
          resistance: 0,
          words: "quiet",
          by: "asked",
          standing: "confirmed",
        } satisfies Feeling,
      ],
    }
    expect(dayDoneShare(ledger, "2026-12-16")).toBe(0.5)
    expect(eveningMark(ledger, "2026-12-16")).toMatchObject({ energy: 2, mood: 3, note: "quiet" })
    expect(eveningMark(emptyLedger(), "2026-12-16", "long day")).toEqual({ note: "long day" })
    expect(eveningMark(emptyLedger(), "2026-12-16")).toBeNull()
  })
})
