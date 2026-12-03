import { describe, expect, it } from "vitest"
import { clampInk, groupInkFor, itemSubject, matchesGroupQuery } from "@/lib/graph/color-groups"
import type { ItemRecord } from "@/lib/types"

const ada = {
  id: "a",
  title: "Ada Lovelace",
  description: "Ada Lovelace",
  notes: "analytical engine notes",
  tags: ["#math"],
  stage: "inbox",
  lists: [],
  createdAt: new Date(0),
} as unknown as ItemRecord

describe("graph color groups", () => {
  it("reads title, notes, tags and kind", () => {
    const s = itemSubject(ada, "person")
    expect(matchesGroupQuery("engine", s)).toBe(true)
    expect(matchesGroupQuery("#math", s)).toBe(true)
    expect(matchesGroupQuery("is:person title:ada", s)).toBe(true)
    expect(matchesGroupQuery("is:project", s)).toBe(false)
    expect(matchesGroupQuery("title:engine", s)).toBe(false)
    const atlas = itemSubject(ada, ["item", "person"])
    expect(matchesGroupQuery("is:person", atlas)).toBe(true)
    expect(matchesGroupQuery("is:item", atlas)).toBe(true)
  })

  it("takes the first match, skips blank queries, and keeps the slot in range", () => {
    const s = itemSubject(ada, "person")
    expect(groupInkFor(s, [{ query: " ", ink: 3 }, { query: "is:person", ink: 1 }, { query: "ada", ink: 2 }])).toBe(1)
    expect(groupInkFor(s, [{ query: "nobody", ink: 0 }])).toBeUndefined()
    expect(clampInk(5)).toBe(1)
    expect(clampInk(-1)).toBe(3)
  })
})
