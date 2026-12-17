import { describe, expect, it } from "vitest"
import { bumpArm, freshArm, pickArm, scoreOutcome, startedInWindow } from "./bandit"
import {
  DEFAULT_STRATEGY_PREFS,
  SELF_COMPASSION_LINE,
  STRATEGY_PRIOR,
  STRATEGIES,
  lineAfterMiss,
  strategyById,
  strategyEnabled,
  type Strategy,
} from "./strategies"

const NOW = new Date(2026, 5, 1, 15, 0, 0)

function row(id: string): Strategy {
  return { id, name: id, kind: "friction", helps: [], line: "Start the smallest piece." }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const base = {
  prefs: DEFAULT_STRATEGY_PREFS,
  barrier: "dread" as const,
  stepKind: "must",
  now: NOW,
  scores: {},
}

describe("strategy pick", () => {
  it("prefers a clearly better arm after enough pulls", () => {
    let bad = freshArm()
    let good = freshArm()
    for (let i = 0; i < 12; i++) bad = bumpArm(bad, { reward: 0, mute: false })
    for (let i = 0; i < 40; i++) good = bumpArm(good, { reward: 1, mute: false })
    let wins = 0
    for (let i = 0; i < 200; i++) {
      const pick = pickArm({
        ...base,
        catalog: [row("bad"), row("good")],
        scores: { bad, good },
        rng: mulberry32(i + 1),
      })
      if (pick?.strategyId === "good") wins++
    }
    expect(wins).toBeGreaterThan(140)
  })

  it("gives the 20% explore to the least-tried fitting arm", () => {
    const often = { ...freshArm(), a: STRATEGY_PRIOR.a + 5 }
    const mid = { ...freshArm(), a: STRATEGY_PRIOR.a + 2 }
    const pick = pickArm({
      ...base,
      catalog: [row("often"), row("fresh"), row("mid")],
      scores: { often, mid },
      rng: () => 0,
    })
    expect(pick?.mode).toBe("explore")
    expect(pick?.strategyId).toBe("fresh")
    expect(pick?.why).toContain("explore")
    expect(pick?.score).toBeCloseTo(STRATEGY_PRIOR.a / (STRATEGY_PRIOR.a + STRATEGY_PRIOR.b))
  })

  it("leaves blunt and loss-framing off unless turned on", () => {
    expect(strategyEnabled(strategyById("tone-blunt")!, DEFAULT_STRATEGY_PREFS)).toBe(false)
    expect(strategyEnabled(strategyById("loss-framing")!, DEFAULT_STRATEGY_PREFS)).toBe(false)
    const pick = pickArm({ ...base, catalog: STRATEGIES, rng: () => 0 })
    expect(pick?.strategyId).not.toBe("tone-blunt")
    expect(pick?.strategyId).not.toBe("loss-framing")
    const on = {
      ...DEFAULT_STRATEGY_PREFS,
      tones: { ...DEFAULT_STRATEGY_PREFS.tones, blunt: true },
      arms: { ...DEFAULT_STRATEGY_PREFS.arms, "loss-framing": true },
    }
    expect(strategyEnabled(strategyById("tone-blunt")!, on)).toBe(true)
    expect(strategyEnabled(strategyById("loss-framing")!, on)).toBe(true)
  })

  it("does not pick a step that was dropped", () => {
    expect(pickArm({ ...base, catalog: [row("fresh")], dropped: true, rng: () => 0.9 })).toBeNull()
    expect(scoreOutcome({ offeredAt: 0, now: 60 * 60_000, dropped: true }).count).toBe(false)
  })

  it("does not count silence as a miss before the window closes", () => {
    expect(scoreOutcome({ offeredAt: 0, now: 29 * 60_000 }).count).toBe(false)
    expect(scoreOutcome({ offeredAt: 0, now: 30 * 60_000 })).toEqual({ count: true, reward: 0, mute: false })
    expect(scoreOutcome({ offeredAt: 0, now: 10 * 60_000, started: true })).toEqual({ count: true, reward: 0.5, mute: false })
    expect(scoreOutcome({ offeredAt: 0, now: 10 * 60_000, done: true })).toEqual({ count: true, reward: 1, mute: false })
    expect(scoreOutcome({ offeredAt: 0, now: 5 * 60_000, stuck: true }).reward).toBe(0)
  })

  it("turns an arm down after three mutes, and a miss stays kind", () => {
    let arm = freshArm()
    arm = bumpArm(arm, { reward: 0, mute: true })
    arm = bumpArm(arm, { reward: 0, mute: true })
    expect(arm.down).toBe(false)
    arm = bumpArm(arm, { reward: 0, mute: true })
    expect(arm.down).toBe(true)
    expect(pickArm({ ...base, catalog: [row("fresh")], scores: { fresh: arm }, rng: () => 0.9 })).toBeNull()
    expect(lineAfterMiss(DEFAULT_STRATEGY_PREFS)).toBe(SELF_COMPASSION_LINE)
    expect(lineAfterMiss({ ...DEFAULT_STRATEGY_PREFS, selfCompassion: false })).toBeNull()
  })

  it("reads a check-in inside the window as a start", () => {
    const feeling = {
      id: "f",
      at: new Date(10 * 60_000).toISOString(),
      day: "2026-06-01",
      phase: "after" as const,
      stepId: "s",
      energy: 2 as const,
      mood: 2 as const,
      excitement: 2 as const,
      resistance: 1 as const,
      words: "",
      by: "asked" as const,
      standing: "confirmed" as const,
    }
    expect(startedInWindow({ offeredAt: 0, stepId: "s", feelings: [feeling] })).toBe(true)
    expect(startedInWindow({ offeredAt: 0, stepId: "s", feelings: [{ ...feeling, at: new Date(40 * 60_000).toISOString() }] })).toBe(false)
  })
})
