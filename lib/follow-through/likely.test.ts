import { describe, expect, it } from "vitest"
import { baseRates } from "./predict"
import { emptyLedger, type Action, type Hedge, type Intention, type Ledger, type Step, type Verdict } from "./types"
import { isLikelyMoveLine, likelyDay, readLikelyChoice, usualHour, usualHours, withLikelyMoves, type LikelyItem } from "./likely"

const item = (id: string, hedge: Hedge, minutes?: number, startMin?: number): LikelyItem => ({
  id,
  title: id,
  hedge,
  push: "unknown",
  ...(minutes !== undefined ? { minutes } : {}),
  ...(startMin !== undefined ? { startMin } : {}),
})

describe("likely day", () => {
  it("is null for a single step, and a plan that matches its base rate names no slips", () => {
    const rates = baseRates(emptyLedger())
    expect(likelyDay([item("one", "must")], rates)).toBeNull()
    const full = likelyDay([item("a", "must"), item("b", "must")], { ...rates, pDone: () => 0.9 })
    expect(full).toMatchObject({ n: 2, about: 2, slips: [] })
    expect(full!.text).toMatch(/already looks like a day you finish/)
    expect(full!.choices).toEqual([])
    expect(full!.text).not.toMatch(/\d%/)
  })

  it("sums pDone and names the softer steps, with the move and no probability", () => {
    const rates = baseRates(emptyLedger())
    const day = likelyDay(
      [item("paint", "must", 90), item("sand", "will", 20), item("water", "maybe", 15), item("outfits", "maybe", 15)],
      rates,
    )!
    expect(day.n).toBe(4)
    expect(day.expected).toBeCloseTo(2)
    expect(day.about).toBe(2)
    expect(day.slips.map((s) => s.title)).toEqual(["outfits", "water"])
    expect(day.slips.every((s) => s.move === "drop")).toBe(true)
    expect(day.text.startsWith("Likely day: about 2 of 4.")).toBe(true)
    expect(day.text).toContain('Drop "outfits" now on purpose')
    expect(day.text).not.toMatch(/0\.\d/)
    expect(day.choices.map((c) => c.label)).toEqual(["Keep as is", "Use the likely day", "Change"])
  })

  it("sums a chance already held on the step", () => {
    const rates = { n: 4, base: 0.5, pDone: () => 0.9 }
    const day = likelyDay(
      [item("a", "must"), item("b", "must"), item("c", "must")].map((it) => ({ ...it, p: 0.2 })),
      rates,
    )!
    expect(day.expected).toBeCloseTo(0.6)
    expect(day.about).toBe(1)
    expect(day.slips).toHaveLength(2)
  })

  it("shrinks a long step and moves one to the hour it usually gets done", () => {
    const rates = { n: 4, base: 0.5, pDone: () => 0.4 }
    const usual = [
      { what: "sand the frame", hour: 16 },
      { what: "sand frame again", hour: 16 },
    ]
    const day = likelyDay(
      [
        { id: "call", title: "call Hedy", hedge: "must", push: "unknown", minutes: 15, startMin: 9 * 60 },
        { id: "sand", title: "sand the frame", hedge: "must", push: "unknown", minutes: 20, startMin: 10 * 60 },
        { id: "paint", title: "paint shelf", hedge: "must", push: "unknown", minutes: 90, startMin: 11 * 60 },
      ],
      rates,
      usual,
    )!
    expect(day.slips.map((s) => [s.title, s.move])).toEqual([
      ["paint shelf", "shrink"],
      ["sand the frame", "move"],
    ])
    expect(day.slips[1]!.hour).toBe(16)
    const parked = likelyDay(
      [item("call Hedy", "must", 15, 15 * 60), { id: "sand", title: "sand the frame", hedge: "must", push: "unknown", minutes: 20, startMin: 16 * 60 + 30 }],
      rates,
      usual,
    )!
    expect(parked.slips[0]!.move).not.toBe("move")
  })

  it("reads the three keys, and bare numbers only when the reply numbered them", () => {
    expect(readLikelyChoice("keep the plan as is")).toBe("keep")
    expect(readLikelyChoice("Use the likely day.")).toBe("use")
    expect(readLikelyChoice("change")).toBe("change")
    expect(readLikelyChoice("1")).toBeNull()
    expect(readLikelyChoice("2", { numbers: true })).toBe("use")
    expect(readLikelyChoice("so it is fresh for the trip")).toBeNull()
    expect(readLikelyChoice("use the guess")).toBeNull()
  })

  it("appends the move lines once", () => {
    const day = likelyDay([item("a", "maybe"), item("b", "maybe")], baseRates(emptyLedger()))!
    const once = withLikelyMoves("a, b", day)
    expect(once).toContain(day.slips[0]!.line)
    expect(withLikelyMoves(once, day)).toBe(once)
    expect(once.split("\n").filter((line) => isLikelyMoveLine(line))).toHaveLength(day.slips.length)
  })

  it("takes a usual hour from two confirmed done steps, and ignores one", () => {
    const step = (id: string, what: string, verdict: Verdict): Step => ({ id, intentionId: "i", order: 0, what, hedge: "must", verdict, standing: "confirmed", actionId: `a_${id}`, repeats: [], asked: [] })
    const action = (id: string, hour: number): Action => ({ id: `a_${id}`, day: "2026-12-01", at: new Date(2026, 11, 1, hour, 0).toISOString(), what: id, kind: "activity", said: id, source: "chat", asked: [] })
    const l: Ledger = {
      intentions: [{ id: "i", at: "", day: "2026-12-01", said: "", steps: [step("1", "sand the frame", "done")], source: "chat" } satisfies Intention],
      actions: [action("1", 16)],
      feelings: [],
    }
    expect(usualHours(l)).toEqual([{ what: "sand the frame", hour: 16 }])
    expect(usualHour("sand the frame", usualHours(l))).toBeUndefined()
    l.intentions[0]!.steps.push(step("2", "sand frame", "late"))
    l.actions.push(action("2", 18))
    expect(usualHour("sand the frame", usualHours(l))).toBe(16)
  })
})
