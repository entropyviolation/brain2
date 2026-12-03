import { beforeEach, describe, expect, it } from "vitest"
import type { List, Task } from "@/lib/types"
import { noteItem, tryItemAttrs, type ItemAttrsDeps } from "./attrs"

const list = {
  id: "l1",
  name: "Reading",
  itemAttributes: [
    { id: "author", name: "Author", type: "string" },
    { id: "year", name: "Year", type: "number" },
    { id: "rating", name: "Rating", type: "number" },
  ],
} as unknown as List

const item = (id: string, title: string, attributes: Task["attributes"]) =>
  ({ id, title, lists: ["l1"], attributes }) as unknown as Task

const tasks = [
  item("a", "Analytical Engine notes", { author: "Ada Lovelace", year: 1843, rating: 5 }),
  item("b", "Red Book", { author: "Carl Jung" }),
  item("c", "Brain2", {}),
]
const deps: ItemAttrsDeps = { tasks: () => tasks, lists: () => [list], types: () => [] }

describe("item-attrs lane", () => {
  beforeEach(() => noteItem(null))

  it("counts filled attributes, in code", () => {
    const r = tryItemAttrs("which of my items has the most attributes?", undefined, deps)!
    expect(r.text).toContain("“Analytical Engine notes” has the most: 3 filled attributes")
    expect(r.text).toContain("Red Book (1)")
  })

  it("answers “its” with the item it just named", () => {
    tryItemAttrs("which of my items has the most attributes?", undefined, deps)
    const r = tryItemAttrs("what are its attributes?", undefined, deps)!
    expect(r.text).toContain("Analytical Engine notes has 3 filled attributes")
    expect(r.text).toContain("· Author: Ada Lovelace")
    expect(r.text).not.toContain("Brain2")
  })

  it("falls back to the quoted title in the last BIM line", () => {
    const r = tryItemAttrs("what are its attributes?", "“Red Book” has the most: 1 filled attribute.", deps)!
    expect(r.text).toContain("· Author: Carl Jung")
    expect(r.text).toContain("Empty: Year, Rating.")
  })

  it("reads a named item, and leaves other lines alone", () => {
    expect(tryItemAttrs("what attributes does Red Book have?", undefined, deps)!.text).toContain("Red Book has 1 filled")
    noteItem(null)
    expect(tryItemAttrs("what are its attributes?", undefined, deps)).toBeNull()
    expect(tryItemAttrs("which item should I do first?", undefined, deps)).toBeNull()
  })
})
