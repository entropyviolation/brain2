import { describe, expect, it } from "vitest"
import { itemGraph } from "@/lib/memory-graph/build"
import { mentionLinks, MENTION_RELATION } from "@/lib/memory-graph/link-it"
import type { ItemRecord } from "@/lib/types"

const item = (id: string, title: string, extra: Partial<ItemRecord> = {}) =>
  ({ id, title, description: title, stage: "inbox", lists: [], createdAt: new Date(0), ...extra }) as unknown as ItemRecord

describe("Link it", () => {
  it("marks an item that names the center, with no link, as unlinked", () => {
    const center = item("c", "Foxtide CDs")
    const mail = item("m", "Mail Foxtide CDs to Carl Jung")
    const graph = itemGraph("c", [center, mail])
    const edge = graph.edges.find((e) => e.b === "m")
    expect(edge?.label).toBe("mentions it")
    expect(edge?.unlinked).toBe(true)
  })

  it("adds one mentioned link, and nothing when it is there or points at itself", () => {
    const from = item("m", "Mail Foxtide CDs")
    const links = mentionLinks(from, "c")
    expect(links).toHaveLength(1)
    expect(links?.[0]).toMatchObject({ relation: MENTION_RELATION, targetId: "c" })
    expect(mentionLinks({ id: "m", links: links! }, "c")).toBeNull()
    expect(mentionLinks(from, "m")).toBeNull()
  })

  it("draws a linked mention as a link, not as an unlinked mention", () => {
    const center = item("c", "Foxtide CDs")
    const mail = item("m", "Mail Foxtide CDs", { links: [{ id: "l1", relation: MENTION_RELATION, targetId: "c" }] })
    const edge = itemGraph("c", [center, mail]).edges.find((e) => e.b === "m")
    expect(edge?.unlinked).toBeUndefined()
    expect(edge?.label).not.toBe("mentions it")
  })
})
