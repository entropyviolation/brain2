import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import type { TimeEntry } from "@/lib/time-entries"
import type { TrackScope } from "@/lib/time-tracking-store"
import { trackedTimeForItems } from "@/lib/tracked-time"
import { nameWords, operationPens, operationRelatedItems, operationTimeContributors, penNamedFor } from "./operation-links"

const op = (title: string, extra: Partial<Task> = {}): Task =>
  ({ id: "op1", title, description: title, type: "operation", stage: "clarified", createdAt: new Date(2026, 9, 1), completed: false, lists: [], links: [], ...extra }) as Task

const scopes: TrackScope[] = [
  {
    id: "activity",
    name: "Activity",
    pens: [
      { id: "p-clock", name: "Ferry Map", color: "#000" },
      { id: "p-design", name: "Ferry Map design", color: "#000", variants: [{ id: "v1", name: "North", color: "#000", penId: "p-north" }] },
      { id: "p-north", name: "North", color: "#000", parentIds: ["p-design"] },
      { id: "p-south", name: "South", color: "#000", parentId: "p-design" },
      { id: "p-maps", name: "Maps", color: "#000" },
      { id: "p-long", name: "i should really be doing the ferry map instead of this", color: "#000" },
    ],
  },
] as TrackScope[]

describe("operation links", () => {
  it("reads a name as its words, plural and year dropped", () => {
    expect(nameWords("Ferry Maps 2026")).toEqual(["ferry", "map"])
    expect(nameWords("Operation Rolly")).toEqual(["rolly"])
  })

  it("names a pen for an operation when it holds every word and adds at most two", () => {
    expect(penNamedFor("Ferry Map design", "Ferry Maps")).toBe(true)
    expect(penNamedFor("Maps", "Ferry Maps")).toBe(false)
    expect(penNamedFor("i should really be doing the ferry map instead of this", "Ferry Maps")).toBe(false)
  })

  it("takes its clock pen, pens named for it, and their variants and child pens", () => {
    const pens = operationPens(op("Ferry Maps", { attributes: { trackingPenId: "p-clock" } }), scopes)
    expect(pens.map((p) => `${p.pen.id}:${p.why}`).sort()).toEqual(["p-clock:linked", "p-design:named", "p-north:under", "p-south:under"])
  })

  it("counts an item clocked on its pens by its own blocks, not by its own pens", () => {
    const cut = { id: "t1", title: "Finish the maps", description: "Finish the maps", type: "task", completed: false, lists: [], createdAt: new Date(), stage: "clarified", penLinks: [{ scopeId: "activity", penId: "p-maps" }] } as Task
    const entries = [
      { id: "a", date: "2026-12-01", scopeId: "activity", penId: "p-north", startMin: 0, endMin: 30 },
      { id: "b", date: "2026-12-01", scopeId: "activity", penId: "p-design", startMin: 60, endMin: 90, taskId: "t1" },
      { id: "c", date: "2026-12-02", scopeId: "activity", penId: "p-maps", startMin: 0, endMin: 30, taskId: "t1" },
      { id: "d", date: "2026-12-03", scopeId: "activity", penId: "p-maps", startMin: 0, endMin: 300 },
    ] as TimeEntry[]
    const read = operationTimeContributors(op("Ferry Maps"), [cut], scopes, entries)
    expect(read.items.map((t) => t.id)).toEqual(["t1"])
    // 30 (variant pen) + 30 (design pen, clocked) + 30 (the item's own block on Maps). Not the 300 on Maps alone.
    expect(trackedTimeForItems(read.contributors, entries).total).toBe(90)
  })
})

describe("operationRelatedItems", () => {
  const item = (id: string, description: string, extra: Partial<Task> = {}): Task =>
    ({ id, title: description, description, type: "task", stage: "inbox", createdAt: new Date(2026, 9, 2), completed: false, lists: [], links: [], ...extra }) as Task

  it("finds items and ideas whose name or notes hold every word of the operation name", () => {
    const all = [
      op("Ferry Maps"),
      item("a", "Print the ferry map poster"),
      item("b", "idea: a fold-out map", { notes: "for the Ferry project" }),
      item("c", "Buy maps"),
      item("d", "Call Ada Lovelace", { type: "person" }),
      item("e", "Ferry map", { type: "operation" }),
      item("f", "thought", { noteLog: [{ id: "n", date: "2026-10-03", text: "ferry maps could be risograph" }] }),
    ]
    expect(operationRelatedItems(all[0], all).map((t) => t.id).sort()).toEqual(["a", "b", "f"])
  })

  it("skips a short one-word name and its own tree", () => {
    expect(operationRelatedItems(op("Art"), [op("Art"), item("a", "art supplies")])).toEqual([])
    const tree = item("p", "Ferry map phase one", { links: [{ id: "l", relation: "phase-of", targetId: "op1" }] })
    const root = op("Ferry Maps", { links: [{ id: "l2", relation: "has-phase", targetId: "p" }] })
    expect(operationRelatedItems(root, [root, tree]).map((t) => t.id)).toEqual([])
  })
})
