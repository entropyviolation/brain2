import { describe, expect, it } from "vitest"
import { isCommonTitle } from "./build"
import { vaultGraph } from "./vault"
import type { ItemRecord } from "@/lib/types"

const item = (id: string, title: string, extra: Partial<ItemRecord> = {}): ItemRecord =>
  ({ id, title, description: title, stage: "list", lists: [], completed: false, createdAt: new Date(2026, 10, 1), ...extra }) as unknown as ItemRecord
const link = (targetId: string, relation = "related") => ({ id: `${relation}-${targetId}`, targetId, relation })
const now = new Date(2026, 11, 13, 12)

const me = item("person-self", "Ada Lovelace", { personProfile: { self: true } } as Partial<ItemRecord>)
const carl = item("carl", "Carl Jung", { personProfile: {}, links: [link("person-self", "friend-of"), link("book")] } as Partial<ItemRecord>)
const book = item("book", "Red Book", { links: [link("idea")] } as Partial<ItemRecord>)
const idea = item("idea", "Shadow work")
const far = item("far", "Far away", { links: [link("idea")] } as Partial<ItemRecord>)

describe("vaultGraph", () => {
  it("centers on you by default and walks two hops of real links", () => {
    const g = vaultGraph({ centerId: null, items: [me, carl, book, idea], now })
    expect(g.centeredOn).toBe("you")
    expect(g.centerId).toBe("person-self")
    const hop = Object.fromEntries(g.nodes.map((n) => [n.id, n.hop]))
    expect(hop).toMatchObject({ "person-self": 0, carl: 1, book: 2 })
    expect(hop.idea).toBeUndefined()
  })

  it("draws how neighbors relate to each other, not only to the center", () => {
    const g = vaultGraph({ centerId: "book", items: [me, carl, book, idea, far], now })
    const pairs = g.edges.map((e) => [e.a, e.b].sort().join("~"))
    expect(pairs).toContain("far~idea")
  })

  it("never uses a lane or a chat route", () => {
    const g = vaultGraph({ centerId: null, items: [me, carl], now, lines: [{ id: "y1", at: now.toISOString(), who: "you", text: "Carl Jung said hi" }] })
    expect(g.nodes.some((n) => n.kind === "lane" || n.kind === "hub")).toBe(false)
  })

  it("folds recorded same-as into one node and flags same names that are not joined", () => {
    const a = item("a1", "Coffee", { links: [link("a2", "same-as")] } as Partial<ItemRecord>)
    const b = item("a2", "Coffee")
    const c = item("a3", "Coffee")
    const hub = item("hub", "Cafe", { links: [link("a1"), link("a2"), link("a3")] } as Partial<ItemRecord>)
    const g = vaultGraph({ centerId: "hub", items: [a, b, c, hub], now })
    const coffees = g.nodes.filter((n) => n.label === "Coffee")
    expect(coffees.map((n) => n.id).sort()).toEqual(["a1", "a3"])
    expect(coffees.find((n) => n.id === "a1")?.records).toBe(2)
    expect(g.edges.some((e) => e.line === "maybe" && [e.a, e.b].sort().join() === "a1,a3")).toBe(true)
  })

  it("falls back to the most linked item with no self, and is empty for an empty vault", () => {
    expect(vaultGraph({ centerId: null, items: [carl, book, idea], now }).centerId).toBe("book")
    expect(vaultGraph({ centerId: null, items: [], now }).centeredOn).toBe("none")
  })
})

describe("beliefs and pages", () => {
  const statement = "statement"
  const selfModa = item("m-self", "You", { type: "moda", attributes: { modaKind: "self", modaBy: "seeded" } } as Partial<ItemRecord>)
  const carlModa = item("m-carl", "Carl", { type: "moda", attributes: { modaKind: "person", modaSubject: "carl" } } as Partial<ItemRecord>)
  const sensor = item("s1", "I always", { type: "sensor", links: [link("person-self")] } as Partial<ItemRecord>)
  const claim = (id: string, text: string, attrs: Record<string, unknown> = {}) =>
    item(id, text, { type: "claim", attributes: { [statement]: text, claimKind: "pattern", claimStatus: "held", ...attrs } } as Partial<ItemRecord>)
  const walks = claim("c1", "Walks most mornings")
  const gone = claim("c2", "Old belief", { claimStatus: "rejected" })
  const aboutCarl = claim("c3", "Talks with Carl about dreams", { modaId: "m-carl", standsOn: ["c1"] })
  const vault = [me, carl, book, selfModa, carlModa, sensor, walks, gone, aboutCarl]

  it("draws claims that hold around what they are about, and never moda or sensor items", () => {
    const g = vaultGraph({ centerId: null, items: vault, now })
    const ids = g.nodes.map((n) => n.id)
    expect(ids).toContain("c1")
    expect(ids).not.toContain("c2")
    expect(ids).not.toContain("m-self")
    expect(ids).not.toContain("s1")
    expect(g.nodes.find((n) => n.id === "c1")).toMatchObject({ kind: "claim", hop: 1 })
    expect(g.edges.some((e) => e.a === "c1" && e.b === "person-self" && e.line === "about")).toBe(true)
  })

  it("marks a subject Brain2 keeps a page on, and links a claim to the claims it stands on", () => {
    const g = vaultGraph({ centerId: "carl", items: vault, now })
    expect(g.nodes.find((n) => n.id === "carl")?.page).toEqual({ modaId: "m-carl", claims: 1 })
    expect(g.nodes.find((n) => n.id === "person-self")?.page?.modaId).toBe("m-self")
    expect(g.edges.some((e) => e.a === "c3" && e.b === "c1" && e.label === "stands on")).toBe(true)
  })
})

describe("isCommonTitle", () => {
  it("is a frequency rule, not a word list", () => {
    const done = Array.from({ length: 10 }, (_, i) => item(`t${i}`, `Task ${i}`, { notes: "Done today" } as Partial<ItemRecord>))
    expect(isCommonTitle("Done", [item("d", "Done"), ...done])).toBe(true)
    expect(isCommonTitle("Red Book", [book, ...done])).toBe(false)
  })
})
