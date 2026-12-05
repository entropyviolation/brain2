import { describe, expect, it } from "vitest"
import type { TrackScope } from "./time-tracking-store"
import { scopesChangedBeyondUse } from "./track-scope-change"

const scopes = (): TrackScope[] => [
  { id: "activity", name: "Activity", pens: [{ id: "clean", name: "Cleaning", color: "#888", tags: ["chores"] }, { id: "read", name: "Reading", color: "#555" }] },
  { id: "place", name: "Place", pens: [{ id: "home", name: "Home", color: "#222" }] },
]

describe("scopesChangedBeyondUse", () => {
  it("ignores a pen's last-used stamp, the write every new block makes", () => {
    const before = scopes()
    const after = before.map((s) => (s.id === "activity" ? { ...s, pens: s.pens.map((p) => (p.id === "read" ? { ...p, lastUsedAt: 1 } : p)) } : s))
    expect(scopesChangedBeyondUse(before, after)).toBe(false)
  })

  it("sees a tag added to a pen", () => {
    const before = scopes()
    const after = before.map((s) => ({ ...s, pens: s.pens.map((p) => (p.id === "read" ? { ...p, tags: ["study"], lastUsedAt: 2 } : p)) }))
    expect(scopesChangedBeyondUse(before, after)).toBe(true)
  })

  it("sees a new pen, a renamed view, and a new view", () => {
    const before = scopes()
    expect(scopesChangedBeyondUse(before, before.map((s, i) => (i ? s : { ...s, pens: [...s.pens, { id: "run", name: "Running", color: "#111" }] })))).toBe(true)
    expect(scopesChangedBeyondUse(before, before.map((s, i) => (i ? s : { ...s, displayDepth: 0 as const })))).toBe(true)
    expect(scopesChangedBeyondUse(before, [...before, { id: "mood", name: "Mood", pens: [] }])).toBe(true)
  })

  it("is false for the same array", () => {
    const same = scopes()
    expect(scopesChangedBeyondUse(same, same)).toBe(false)
  })
})
