import { describe, expect, it } from "vitest"
import { laneAllowed, LANE_KINDS } from "@/lib/bim-gate/lane-kinds"
import { CHAT_LANES } from "./bim-lanes"
import { isCoreLane, LANE_TIERS, lanesByTier } from "./bim-lane-tiers"

describe("lane tiers (L3)", () => {
  it("names a tier for every lane and no lane that is not one", () => {
    const ids = CHAT_LANES.map((l) => l.id).sort()
    expect(Object.keys(LANE_TIERS).sort()).toEqual(ids)
  })

  it("keeps the shared-language lanes core", () => {
    for (const id of ["timer", "clock", "duration", "remind", "rename", "list-add-shown", "ask-back", "short", "grammar", "hello"]) {
      expect(isCoreLane(id), id).toBe(true)
    }
    expect(isCoreLane("kitchen")).toBe(false)
    expect(isCoreLane("not-a-lane")).toBe(false)
  })

  it("never lets the gate's kind filter hide a core lane", () => {
    const kinds = new Set<string>(["todo", "ask", "shopping", "log", "chat", "meta", "track", "money", "nonsense-kind"])
    for (const lane of CHAT_LANES) {
      if (LANE_TIERS[lane.id] !== "core") continue
      for (const kind of kinds) expect(laneAllowed(lane.id, kind), `${lane.id} under ${kind}`).toBe(true)
    }
  })

  it("still lets the filter narrow personal lanes", () => {
    const personal = lanesByTier(CHAT_LANES.map((l) => l.id)).personal
    expect(personal.length).toBeGreaterThan(0)
    const narrowed = personal.filter((id) => LANE_KINDS[id as keyof typeof LANE_KINDS] !== "any" && !laneAllowed(id as keyof typeof LANE_KINDS, "nonsense-kind"))
    expect(narrowed.length).toBeGreaterThan(0)
  })

  it("counts the tiers in lane order", () => {
    const t = lanesByTier(CHAT_LANES.map((l) => l.id))
    expect(t.core.length + t.mixed.length + t.personal.length).toBe(CHAT_LANES.length)
    expect(t.core[0]).toBe("hello")
  })
})
