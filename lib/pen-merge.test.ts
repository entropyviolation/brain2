import { describe, expect, it } from "vitest"
import { mergePenState, type PenMergeInput } from "@/lib/pen-merge"
import type { TimeEntry } from "@/lib/time-entries"
import type { TrackScope } from "@/lib/time-tracking-store"

const entry = (id: string, penId: string, extra: Partial<TimeEntry> = {}): TimeEntry =>
  ({ id, date: "2026-11-30", scopeId: "act", penId, startMin: 0, endMin: 60, ...extra }) as TimeEntry

function input(): PenMergeInput {
  const scopes: TrackScope[] = [
    {
      id: "act",
      name: "Activity",
      pens: [
        { id: "walk", name: "Walk", color: "#111111", tags: ["t1"], lastUsedAt: 5 },
        { id: "walking", name: "Walking", color: "#222222", tags: ["t2"], image: "pic.png", lastUsedAt: 9 },
        { id: "dog", name: "Dog walk", color: "#333333", parentId: "walking", parentIds: ["walking"] },
        { id: "social", name: "Social", color: "#444444", links: [{ scopeId: "act", penId: "walking" }] },
      ],
    },
    {
      id: "loc",
      name: "Location",
      pens: [{ id: "park", name: "Park", color: "#555555", links: [{ scopeId: "act", penId: "walking" }] }],
    },
  ]
  return {
    scopes,
    entries: [
      entry("e1", "walk"),
      entry("e2", "walking", { secondaryPenIds: ["walk", "social"] }),
      entry("e3", "social", { secondaryPenIds: ["walking"] }),
      entry("e4", "park", { scopeId: "loc" }),
    ],
    hiddenPenIds: { act: ["walking"] },
    selectedPenId: "walking",
    selectedVariantIds: [],
  }
}

describe("mergePenState", () => {
  it("turns two pens into one and moves their blocks", () => {
    const out = mergePenState(input(), "act", "walk", "walking", { name: "Walking", image: "pic.png" }, 100)
    const act = out.scopes.find((s) => s.id === "act")!
    expect(act.pens.map((p) => p.id)).toEqual(["walk", "dog", "social"])
    const kept = act.pens.find((p) => p.id === "walk")!
    expect(kept).toMatchObject({ name: "Walking", color: "#111111", image: "pic.png", tags: ["t1", "t2"], lastUsedAt: 9 })
    expect(out.entries.map((e) => e.penId)).toEqual(["walk", "walk", "social", "park"])
    // The kept primary is never also a secondary.
    expect(out.entries[1]!.secondaryPenIds).toEqual(["social"])
    expect(out.entries[2]!.secondaryPenIds).toEqual(["walk"])
    expect(out.movedEntries).toBe(2)
  })

  it("moves children, links, hidden and selection to the kept pen", () => {
    const out = mergePenState(input(), "act", "walk", "walking")
    const act = out.scopes.find((s) => s.id === "act")!
    expect(act.pens.find((p) => p.id === "dog")!.parentIds).toEqual(["walk"])
    expect(act.pens.find((p) => p.id === "social")!.links).toEqual([{ scopeId: "act", penId: "walk" }])
    expect(out.scopes.find((s) => s.id === "loc")!.pens[0]!.links).toEqual([{ scopeId: "act", penId: "walk" }])
    expect(out.hiddenPenIds.act).toEqual([])
    expect(out.selectedPenId).toBe("walk")
  })

  it("does not make the kept pen its own ancestor", () => {
    const base = input()
    base.scopes[0]!.pens[0] = { ...base.scopes[0]!.pens[0]!, parentId: "dog", parentIds: ["dog"] }
    const out = mergePenState(base, "act", "walking", "walk")
    const kept = out.scopes[0]!.pens.find((p) => p.id === "walking")!
    expect(kept.parentIds).toBeUndefined()
  })

  it("leaves state alone for an unknown pen or the same pen twice", () => {
    const base = input()
    expect(mergePenState(base, "act", "walk", "walk").scopes).toBe(base.scopes)
    expect(mergePenState(base, "act", "walk", "nope").entries).toBe(base.entries)
  })
})
