import { describe, expect, it } from "vitest"
import { alsoLinked } from "@/lib/search-also-linked"
import type { ItemRecord } from "@/lib/types"

const item = (id: string, links: [string, string][] = [], extra: Partial<ItemRecord> = {}): ItemRecord =>
  ({ id, title: id, createdAt: "2026-01-01", links: links.map(([relation, targetId], i) => ({ id: `${id}-${i}`, relation, targetId })), ...extra }) as unknown as ItemRecord

describe("alsoLinked", () => {
  const vault = [
    item("engine notes", [["about", "ada"]]),
    item("ada", [], { type: "person" } as Partial<ItemRecord>),
    item("analytical engine", [["about", "ada"], ["related", "babbage"]]),
    item("babbage"),
    item("secret plan", [], { secret: true } as Partial<ItemRecord>),
    item("unrelated"),
  ]

  it("steps one link out from the hits, skipping hits themselves", () => {
    const rows = alsoLinked(["engine notes", "analytical engine"], vault)
    expect(rows.map((r) => r.item.id)).toEqual(["ada", "babbage"])
    expect(rows[0]).toMatchObject({ viaId: "engine notes", relation: "about", hits: 2 })
  })

  it("reads backlinks too", () => {
    const rows = alsoLinked(["ada"], vault)
    expect(rows.map((r) => r.item.id).sort()).toEqual(["analytical engine", "engine notes"])
  })

  it("keeps secrets and skipped items out", () => {
    const withSecret = [...vault, item("diary", [["about", "secret plan"], ["about", "unrelated"]])]
    expect(alsoLinked(["diary"], withSecret).map((r) => r.item.id)).toEqual(["unrelated"])
    expect(alsoLinked(["diary"], withSecret, { includeSecrets: true }).length).toBe(2)
    expect(alsoLinked(["diary"], withSecret, { skip: (i) => i.id === "unrelated" })).toEqual([])
  })

  it("is quiet with no hits", () => {
    expect(alsoLinked([], vault)).toEqual([])
  })
})
