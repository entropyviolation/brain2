import { describe, expect, it } from "vitest"
import { itemGraph, namedIn, nameIndex, searchItems } from "./build"
import type { BimLine } from "@/lib/ingest/bim-chat"
import type { ItemRecord } from "@/lib/types"

const item = (id: string, title: string, extra: Partial<ItemRecord> = {}): ItemRecord =>
  ({ id, title, description: title, stage: "list", lists: [], completed: false, createdAt: new Date(2026, 10, 1), ...extra }) as unknown as ItemRecord

const now = new Date(2026, 10, 24, 12)
const project = item("fox", "Foxtide CDs", {
  deadline: new Date(2026, 10, 20),
  subtasks: [{ id: "s1", description: "print sleeves", completed: true }, { id: "s2", description: "ship boxes", completed: false }],
  noteLog: [{ id: "n1", date: "2026-11-22", text: "client wants matte" }],
  links: [{ id: "l1", targetId: "carl", relation: "related" }],
  lists: ["work"],
} as Partial<ItemRecord>)
const carl = item("carl", "Carl Stone", { personProfile: { fullName: "Carl Stone" } } as Partial<ItemRecord>)
const art = item("art", "Cover art", { parentTaskId: "fox", completed: true } as Partial<ItemRecord>)
const all = [project, carl, art]

describe("itemGraph", () => {
  it("draws an item with its parts, steps, link, list, deadline and note", () => {
    const g = itemGraph("fox", all, [{ id: "work", name: "Work" }], now)
    const kinds = Object.fromEntries(g.nodes.map((n) => [n.id, n.kind]))
    expect(kinds.fox).toBe("project")
    expect(kinds.art).toBe("item")
    expect(kinds.carl).toBe("person")
    expect(g.nodes.filter((n) => n.kind === "step")).toHaveLength(2)
    expect(g.nodes.some((n) => n.kind === "list" && n.label === "Work")).toBe(true)
    expect(g.nodes.some((n) => n.kind === "note" && n.label.includes("matte"))).toBe(true)
    const center = g.nodes.find((n) => n.id === "fox")!
    expect(center.facts).toContain("1 of 1 parts done")
    expect(center.facts).toContain("1 of 2 steps done")
    expect(center.facts.some((f) => f.includes("overdue"))).toBe(true)
    expect(g.edges.every((e) => e.a === "fox")).toBe(true)
  })

  it("adds items that mention it and chat turns that named it", () => {
    const mail = item("mail", "Mail the Foxtide CDs")
    const lines: BimLine[] = [{ id: "y9", at: now.toISOString(), who: "you", text: "foxtide cds are extremely overdue" }]
    const g = itemGraph("fox", [...all, mail], [], now, lines)
    expect(g.edges).toEqual(expect.arrayContaining([{ a: "fox", b: "mail", label: "mentions it", line: "mention", unlinked: true }, { a: "fox", b: "turn:y9", label: "said in chat", line: "mention" }]))
  })

  it("your own person suggests no name matches", () => {
    const self = item("person-self", "self", { personProfile: { self: true } } as Partial<ItemRecord>)
    const g = itemGraph("person-self", [self, item("x", "Self care plan")], [], now)
    expect(g.edges.some((e) => e.line === "mention")).toBe(false)
  })

  it("an unknown center is an empty graph", () => {
    expect(itemGraph("nope", all).nodes).toEqual([])
  })
})

describe("names in chat", () => {
  it("finds whole titles and a person's unique first name", () => {
    const index = nameIndex(all)
    expect(namedIn("are the foxtide cds done? ask carl", index)).toEqual(["fox", "carl"])
    expect(namedIn("carls", index)).toEqual([])
  })
})

describe("searchItems", () => {
  it("puts people first", () => {
    expect(searchItems("e", all)).toEqual([])
    expect(searchItems("st", all).map((t) => t.id)[0]).toBe("carl")
  })
})
