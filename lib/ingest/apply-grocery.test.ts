/**
 * lib/ingest/apply-grocery.test.ts — grocery dump, add, and checkout
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const mem = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { useIngestStore } from "./ingest-store"
import {
  applyBought,
  applyBoughtCandidate,
  applyGrocery,
  findGroceryList,
  groceryCardText,
  groceryDumpText,
  groceryScore,
  isGroceryListName,
  matchesOpenGroceryLines,
  openCountOnList,
  otherShoppingListCounts,
  pickGroceryList,
} from "./apply-grocery"

const NOW = new Date(2026, 9, 14, 10, 0, 0)

function list(id: string, name: string): List {
  return { id, name, color: "#888", createdAt: new Date(2026, 0, 1) } as List
}
function item(id: string, title: string, listId: string, completed = false): Task {
  return {
    id,
    title,
    description: title,
    type: "task",
    stage: "clarified",
    createdAt: new Date(2026, 0, 1),
    completed,
    lists: [listId],
  } as Task
}

const tasks = () => useTaskStore.getState().tasks
const byTitle = (t: string) => tasks().find((x) => x.title === t || x.description === t)

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  useIngestStore.setState({ groceryListId: null })
})

describe("groceryScore / isGroceryListName", () => {
  it.each([
    ["Grocery list", 4],
    ["  GROCERY ", 4],
    ["groceries", 4],
    ["Weekly grocery list", 3],
    ["Costco grocery run", 2],
    ["Groceries for the trip", 2],
    ["Shopping", 1],
    ["Holiday shopping list", 1],
    ["Books", 0],
    ["", 0],
    ["groceryish", 0],
  ])("%s scores %i", (name, score) => {
    expect(groceryScore(name)).toBe(score)
  })

  it("a mere shopping list is not a grocery list name", () => {
    expect(isGroceryListName("Shopping")).toBe(false)
    expect(isGroceryListName("Groceries")).toBe(true)
    expect(isGroceryListName("Costco groceries")).toBe(true)
  })
})

describe("pickGroceryList", () => {
  const lists = [list("a", "Shopping"), list("b", "Costco groceries"), list("c", "Grocery list"), list("d", "Books")]

  it("picks the highest score", () => {
    expect(pickGroceryList(lists)?.id).toBe("c")
  })

  it("breaks ties by name", () => {
    expect(pickGroceryList([list("y", "Grocery"), list("x", "Groceries")])?.id).toBe("x")
  })

  it("the Settings pick wins over the name", () => {
    useIngestStore.setState({ groceryListId: "d" })
    expect(pickGroceryList(lists)?.id).toBe("d")
  })

  it("a stale Settings pick falls back to the name", () => {
    useIngestStore.setState({ groceryListId: "gone" })
    expect(pickGroceryList(lists)?.id).toBe("c")
  })

  it("no grocery-ish list is null", () => {
    expect(pickGroceryList([list("d", "Books")])).toBeNull()
    expect(pickGroceryList([])).toBeNull()
  })
})

describe("reads over the task store", () => {
  beforeEach(() => {
    useTaskStore.setState({
      lists: [list("g", "Grocery list"), list("s", "Shopping"), list("h", "Hardware groceries"), list("b", "Books")],
      tasks: [
        item("1", "milk", "g"),
        item("2", "eggs", "g"),
        item("3", "flour", "g", true),
        item("4", "socks", "s"),
        item("5", "nails", "h"),
        item("6", "screws", "h"),
      ],
    } as never)
  })

  it("findGroceryList is the live list", () => {
    expect(findGroceryList()?.id).toBe("g")
  })

  it("openCountOnList counts open lines only", () => {
    expect(openCountOnList("g")).toBe(2)
    expect(openCountOnList("nope")).toBe(0)
  })

  it("otherShoppingListCounts lists the others by name", () => {
    expect(otherShoppingListCounts()).toEqual([
      { name: "Hardware groceries", open: 2 },
      { name: "Shopping", open: 1 },
    ])
  })

  it("groceryDumpText dumps the live list", () => {
    expect(groceryDumpText()).toBe("Grocery list (2 open, 1 done)\n1. eggs\n2. milk\n\nDone:\n• flour")
  })

  it("groceryCardText adds the other counts once", () => {
    const card = groceryCardText()!
    expect(card.startsWith(groceryDumpText()!)).toBe(true)
    expect(card.endsWith("Other open shopping lists: Hardware groceries 2, Shopping 1")).toBe(true)
  })

  it("matchesOpenGroceryLines needs every query to match an open line", () => {
    expect(matchesOpenGroceryLines("milk")).toBe(true)
    expect(matchesOpenGroceryLines("milk, eggs")).toBe(true)
    expect(matchesOpenGroceryLines("milk, cheese")).toBe(false)
    expect(matchesOpenGroceryLines("flour")).toBe(false)
    expect(matchesOpenGroceryLines("  ")).toBe(false)
    expect(matchesOpenGroceryLines(",,")).toBe(false)
  })
})

describe("with no grocery list", () => {
  it("text helpers are null and the matcher is false", () => {
    expect(findGroceryList()).toBeNull()
    expect(groceryDumpText()).toBeNull()
    expect(groceryCardText()).toBeNull()
    expect(matchesOpenGroceryLines("milk")).toBe(false)
    expect(otherShoppingListCounts()).toEqual([])
  })

  it("a bare groc says how to start one", () => {
    expect(applyGrocery("  ", NOW)).toMatchObject({ status: "ok", kind: "grocery", summary: "No grocery list" })
  })

  it("got says there is no list", () => {
    expect(applyBought("milk", NOW)).toMatchObject({ status: "error", kind: "bought" })
  })

  it("matchesOpenGroceryLines is false when the list is empty", () => {
    useTaskStore.setState({ lists: [list("g", "Grocery list")], tasks: [] } as never)
    expect(matchesOpenGroceryLines("milk")).toBe(false)
  })
})

describe("applyGrocery", () => {
  it("creates Grocery list and adds each line, bullets stripped", () => {
    const r = applyGrocery("milk\n- eggs\n• bread\n* jam\n\n", NOW)
    expect(r.status).toBe("ok")
    if (r.status !== "ok") return
    expect(r.kind).toBe("grocery")
    expect(r.reply).toBe("Grocery list: milk, eggs, bread, and jam.")
    expect(r.itemIds).toHaveLength(4)
    expect(r.pinText).toContain("Grocery list (4 open, 0 done)")
    const g = findGroceryList()!
    expect(g.name).toBe("Grocery list")
    expect(openCountOnList(g.id)).toBe(4)
    expect(tasks().every((t) => t.stage !== "inbox")).toBe(true)
  })

  it("adds onto an existing grocery-named list", () => {
    useTaskStore.setState({ lists: [list("g", "Groceries")], tasks: [] } as never)
    const r = applyGrocery("milk", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Groceries: milk.")
    expect(byTitle("milk")?.lists).toContain("g")
  })

  it("a duplicate open line asks instead of adding", () => {
    applyGrocery("milk", NOW)
    const r = applyGrocery("MILK", NOW)
    expect(r.status).toBe("needs_clarify")
    expect(r.kind).toBe("grocery")
    expect(tasks().filter((t) => (t.title ?? t.description).toLowerCase() === "milk")).toHaveLength(1)
  })

  it("a done line is not a duplicate", () => {
    useTaskStore.setState({ lists: [list("g", "Grocery list")], tasks: [item("1", "milk", "g", true)] } as never)
    expect(applyGrocery("milk", NOW).status).toBe("ok")
  })

  it("a bare groc dumps the card with pinText equal to the reply", () => {
    useTaskStore.setState({
      lists: [list("g", "Grocery list"), list("s", "Shopping")],
      tasks: [item("1", "milk", "g"), item("2", "socks", "s")],
    } as never)
    const r = applyGrocery("", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.kind).toBe("grocery")
    expect(r.reply).toBe(r.pinText)
    expect(r.reply).toContain("Other open shopping lists: Shopping 1")
  })
})

describe("applyBought", () => {
  beforeEach(() => {
    useTaskStore.setState({
      lists: [list("g", "Grocery list")],
      tasks: [item("1", "milk", "g"), item("2", "eggs", "g"), item("3", "oat milk", "g"), item("4", "bread", "g")],
    } as never)
  })

  it("empty asks what", () => {
    expect(applyBought("  ", NOW)).toMatchObject({ status: "error", kind: "bought" })
  })

  it("checks off an exact match, comma and newline separated", () => {
    const r = applyBought("eggs,\n- bread", NOW)
    if (r.status !== "ok") throw new Error(`expected ok: ${JSON.stringify(r)}`)
    expect(r.reply).toBe("Got eggs, bread.")
    expect(r.summary).toBe("Bought eggs, bread")
    expect(r.itemIds).toEqual(["2", "4"])
    expect(tasks().find((t) => t.id === "2")?.completed).toBe(true)
    expect(tasks().find((t) => t.id === "4")?.completed).toBe(true)
    expect(r.pinText).toContain("Done:")
  })

  it("an exact name wins over a longer one", () => {
    const r = applyBought("milk", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.itemIds).toEqual(["1"])
  })

  it("reports what is not on the list", () => {
    const r = applyBought("eggs, caviar", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Got eggs. Not on the list: caviar.")
  })

  it("all misses is ok with a Missed summary", () => {
    const r = applyBought("caviar", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Not on the list: caviar.")
    expect(r.summary).toBe("Missed caviar")
    expect(r.itemIds).toEqual([])
  })

  it("a list with nothing open is already empty", () => {
    useTaskStore.setState({ tasks: [item("1", "milk", "g", true)] } as never)
    const r = applyBought("milk", NOW)
    expect(r).toMatchObject({ status: "ok", reply: "Grocery list is already empty." })
  })

  it("an ambiguous query asks which line and stops", () => {
    useTaskStore.setState({
      tasks: [item("a", "red apples", "g"), item("b", "green apples", "g"), item("c", "eggs", "g")],
    } as never)
    const r = applyBought("apples, eggs", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status !== "needs_clarify") return
    expect(r.reply).toMatch(/^Which grocery line for “apples”\?\n1\. /)
    expect(r.pending).toMatchObject({ kind: "bought", query: "apples", createdAt: NOW.toISOString() })
    expect(tasks().find((t) => t.id === "c")?.completed).toBe(false)
  })

  it("the same word twice does not check one line twice", () => {
    const r = applyBought("eggs, eggs", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.itemIds).toEqual(["2"])
    expect(r.reply).toContain("Not on the list: eggs.")
  })
})

describe("applyBoughtCandidate", () => {
  beforeEach(() => {
    useTaskStore.setState({ lists: [list("g", "Grocery list")], tasks: [item("1", "milk", "g"), item("2", "jam", "g", true)] } as never)
  })

  it("checks off the picked line", () => {
    const r = applyBoughtCandidate("1")
    expect(r).toMatchObject({ status: "ok", kind: "bought", reply: "Got milk.", itemIds: ["1"] })
    expect(tasks().find((t) => t.id === "1")?.completed).toBe(true)
  })

  it("a missing or done line is an error", () => {
    expect(applyBoughtCandidate("nope").status).toBe("error")
    expect(applyBoughtCandidate("2").status).toBe("error")
  })
})
