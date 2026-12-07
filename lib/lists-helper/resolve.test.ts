/**
 * lib/lists-helper/resolve.test.ts — words to ids (resolve.ts) and "on this list" (membership.ts)
 */
import { describe, expect, it } from "vitest"
import type { Folder, List, Task } from "@/lib/types"
import {
  allItemsFolder,
  allItemsIdFor,
  allItemsLists,
  isAllItemsId,
  isHomeAllId,
  isOn,
  joinIds,
  listLabel,
  membersOf,
  onFn,
  pickableLists,
} from "./membership"
import {
  closest,
  itemIdsIn,
  listDetail,
  listsNamed,
  resolveFolder,
  resolveItemId,
  resolveList,
  resolveType,
  titleOf,
} from "./resolve"
import type { World } from "./types"

const HOME_ALL = "__all-items__root"
const list = (id: string, name: string, over: Partial<List> = {}): List => ({ id, name, color: "#888", createdAt: new Date(2026, 0, 1), ...over }) as List
const folder = (id: string, name: string, listIds: string[]): Folder => ({ id, name, listIds, createdAt: new Date(2026, 0, 1) }) as Folder
const task = (id: string, title: string, lists: string[], over: Partial<Task> = {}): Task =>
  ({ id, title, description: title, lists, completed: false, type: "task", stage: "clarified", createdAt: new Date(2026, 0, 1), ...over }) as Task

function world(): World {
  return {
    lists: [
      list("l-books", "Books"),
      list("l-kids", "Kids books", { parentListId: "l-books" }),
      list("l-groc", "Grocery list"),
      list("l-groc2", "Grocery list"),
      list("l-read", "Reading list"),
      list("l-follow", "I follow - no follow back (2024)"),
      list("__all-items__f-lib", "All Items"),
      list(HOME_ALL, "All Items"),
      list("__all-items__gone", "All Items"),
      list("__na-smart", "Next actions smart"),
    ],
    folders: [folder("f-lib", "Library", ["l-books", "l-read"]), folder("f-home", "Household", ["l-groc"])],
    types: [
      { id: "book", name: "Book" },
      { id: "movie", name: "Movie" },
      { id: "music", name: "Music album" },
    ] as never,
    tasks: [
      task("1796600000001", "Red Book", ["l-books"]),
      task("1796600000002", "Little Prince", ["l-kids"]),
      task("1796600000003", "Old Atlas", ["l-books"], { completed: true }),
      task("1796600000004", "Loose in library", ["__all-items__f-lib"]),
      task("1796600000005", "Milk", ["l-groc"]),
      task("1796600000006", "", ["l-groc"]),
    ],
  }
}

describe("membership ids and labels", () => {
  it("isAllItemsId / isHomeAllId", () => {
    expect(isAllItemsId("__all-items__f-lib")).toBe(true)
    expect(isAllItemsId(HOME_ALL)).toBe(true)
    expect(isAllItemsId("l-books")).toBe(false)
    expect(isAllItemsId(undefined)).toBe(false)
    expect(isHomeAllId(HOME_ALL)).toBe(true)
    expect(isHomeAllId("__all-items__f-lib")).toBe(false)
  })

  it("allItemsFolder finds the folder of a folder's All Items only", () => {
    const w = world()
    expect(allItemsFolder(w, "__all-items__f-lib")?.name).toBe("Library")
    expect(allItemsFolder(w, HOME_ALL)).toBeUndefined()
    expect(allItemsFolder(w, "l-books")).toBeUndefined()
    expect(allItemsFolder(w, "__all-items__gone")).toBeUndefined()
  })

  it("listLabel tells All Items lists apart", () => {
    const w = world()
    expect(listLabel(w, HOME_ALL)).toBe("Home · All Items")
    expect(listLabel(w, "__all-items__f-lib")).toBe("Library · All Items")
    expect(listLabel(w, "__all-items__gone")).toBe("All Items")
    expect(listLabel(w, "l-books")).toBe("Books")
    expect(listLabel(w, "missing")).toBe("missing")
  })

  it("joinIds: Home's All Items needs none", () => {
    expect(joinIds(HOME_ALL)).toEqual([])
    expect(joinIds("l-books")).toEqual(["l-books"])
  })
})

describe("onTest via isOn / membersOf / onFn", () => {
  it("a plain list holds the items that carry its id, done ones too", () => {
    const w = world()
    expect(membersOf(w, "l-books").map((t) => t.title)).toEqual(["Red Book", "Old Atlas"])
    expect(membersOf(w, "nope")).toEqual([])
  })

  it("a folder's All Items holds nested lists and the pool, not done items", () => {
    const w = world()
    expect(membersOf(w, "__all-items__f-lib").map((t) => t.title).sort()).toEqual(["Little Prince", "Loose in library", "Red Book"])
  })

  it("Home's All Items holds everything not cleared", () => {
    expect(membersOf(world(), HOME_ALL)).toHaveLength(5)
  })

  it("an All Items id for a missing folder holds only its own pool", () => {
    const w = world()
    w.tasks.push(task("x", "orphan", ["__all-items__gone"]))
    expect(membersOf(w, "__all-items__gone").map((t) => t.id)).toEqual(["x"])
  })

  it("isOn and onFn agree; items with no lists are on nothing plain", () => {
    const w = world()
    const on = onFn(w)
    const bare = { id: "b", title: "b" } as unknown as Task
    for (const t of [...w.tasks, bare]) {
      for (const id of ["l-books", "__all-items__f-lib", HOME_ALL]) expect(on(t, id)).toBe(isOn(w, t, id))
    }
    expect(isOn(w, bare, "l-books")).toBe(false)
    expect(isOn(w, bare, HOME_ALL)).toBe(true)
  })

  it("membersOf takes its own rows", () => {
    const w = world()
    expect(membersOf(w, "l-books", w.tasks.slice(0, 1))).toHaveLength(1)
  })
})

describe("allItemsLists / pickableLists", () => {
  it("lists only All Items lists with a real folder, plus Home's", () => {
    expect(allItemsLists(world()).map((l) => l.id).sort()).toEqual(["__all-items__f-lib", HOME_ALL].sort())
  })

  it("leaves smart and orphaned lists out and labels All Items", () => {
    const names = pickableLists(world()).map((l) => l.name)
    expect(names).toContain("Library · All Items")
    expect(names).toContain("Home · All Items")
    expect(names).not.toContain("Next actions smart")
    expect(names).not.toContain("All Items")
  })
})

describe("allItemsIdFor", () => {
  it.each(["all items", "All Item", "the all items list", "everything", "home all items", "Home: all", "home · all", "all items in home"])(
    "%s is Home's",
    (words) => expect(allItemsIdFor(world(), words)).toBe(HOME_ALL),
  )

  it.each(["all items in Library", "all of the library folder", "Library: all", "library all items", "my Library's all", "\"Library all\""])(
    "%s is the folder's",
    (words) => expect(allItemsIdFor(world(), words)).toBe("__all-items__f-lib"),
  )

  it("a unique folder prefix works; an unknown folder or other words do not", () => {
    expect(allItemsIdFor(world(), "all items in lib")).toBe("__all-items__f-lib")
    expect(allItemsIdFor(world(), "all items in Garage")).toBeNull()
    expect(allItemsIdFor(world(), "Books")).toBeNull()
    expect(allItemsIdFor(world(), "")).toBeNull()
  })
})

describe("closest", () => {
  const rows = [
    { id: "1", name: "I follow - no follow back (2024)" },
    { id: "2", name: "Reading list" },
    { id: "3", name: "Read later" },
  ]

  it("finds a name from most of its words, best first", () => {
    expect(closest(rows, "i follow no follow back")[0]!.id).toBe("1")
    // Equal scores keep row order.
    expect(closest(rows, "read").map((r) => r.id)).toEqual(["2", "3"])
  })

  it("empty or punctuation-only words find nothing", () => {
    expect(closest(rows, "")).toEqual([])
    expect(closest(rows, "  !! ")).toEqual([])
  })

  it("respects the limit", () => {
    expect(closest(rows, "read", 1)).toHaveLength(1)
  })

  it("a weak single-word overlap among many words does not count", () => {
    expect(closest(rows, "list of fruit and veg and more")).toEqual([])
  })
})

describe("resolveList", () => {
  it("an exact id wins", () => {
    expect(resolveList(world(), " l-read ")).toEqual({ ok: true, id: "l-read", name: "Reading list" })
  })

  it("All Items words resolve to the All Items id", () => {
    expect(resolveList(world(), "all items in Library")).toEqual({ ok: true, id: "__all-items__f-lib", name: "Library · All Items" })
  })

  it("exact name, plural, quotes and articles", () => {
    expect(resolveList(world(), "the “book”")).toMatchObject({ ok: true, id: "l-books" })
    expect(resolveList(world(), "READING LIST")).toMatchObject({ ok: true, id: "l-read" })
  })

  it("a prefix and then a contains match", () => {
    expect(resolveList(world(), "kids")).toMatchObject({ ok: true, id: "l-kids" })
    expect(resolveList(world(), "no follow")).toMatchObject({ ok: true, id: "l-follow" })
  })

  it("two lists with one name are ambiguous, with choices and details", () => {
    const r = resolveList(world(), "grocery list")
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toBe('"grocery list" fits more than one list: "Grocery list", "Grocery list". Say which.')
    expect(r.noun).toBe("list")
    expect(r.choices?.map((c) => c.id)).toEqual(["l-groc", "l-groc2"])
    expect(r.choices?.[0]?.detail).toBe("Household · 2 items · Milk, Untitled")
    expect(r.choices?.[1]?.detail).toBe("0 items")
  })

  it("no fit offers the closest names, or says it does not know", () => {
    const near = resolveList(world(), "reading lists for summer")
    expect(near.ok).toBe(false)
    if (!near.ok) expect(near.options).toContain("Reading list")
    const none = resolveList(world(), "zzqq")
    expect(none).toEqual({ ok: false, error: 'I don\'t know a list called "zzqq".', noun: "list" })
  })

  it("blank words ask which", () => {
    expect(resolveList(world(), "   ")).toEqual({ ok: false, error: "Which list?" })
  })

  it("two-letter words do not contains-match", () => {
    expect(resolveList(world(), "ok").ok).toBe(false)
  })
})

describe("listDetail", () => {
  it("names the folder, count, and first two titles with an ellipsis past two", () => {
    const w = world()
    w.tasks.push(task("y", "Third", ["l-books"]))
    expect(listDetail(w, "l-books")).toBe("Library · 3 items · Red Book, Old Atlas…")
    expect(listDetail(w, "__all-items__f-lib")).toMatch(/^Library · 4 items · /)
    expect(listDetail(w, "l-follow")).toBe("0 items")
  })

  it("one item reads singular", () => {
    expect(listDetail(world(), "l-kids")).toBe("1 item · Little Prince")
  })
})

describe("listsNamed", () => {
  it("every exact-name list, skipping hidden ids", () => {
    expect(listsNamed(world(), "the grocery list").map((l) => l.id)).toEqual(["l-groc", "l-groc2"])
    expect(listsNamed(world(), "All Items")).toEqual([])
    expect(listsNamed(world(), "")).toEqual([])
  })
})

describe("resolveType / resolveFolder", () => {
  it("resolves a type by name or id", () => {
    expect(resolveType(world(), "books")).toEqual({ ok: true, id: "book", name: "Book" })
    expect(resolveType(world(), "music")).toEqual({ ok: true, id: "music", name: "Music album" })
  })

  it("an unknown type lists the known ones", () => {
    const r = resolveType(world(), "zzqq")
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toBe('I don\'t know a item type called "zzqq". Types I know: Book, Movie, Music album.')
      expect(r.noun).toBe("item type")
    }
  })

  it("an ambiguous type keeps its options and error", () => {
    const r = resolveType(world(), "m")
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.options).toEqual(["Movie", "Music album"])
      expect(r.error).not.toContain("Types I know")
    }
  })

  it("resolves folders, and none when there are no folders", () => {
    expect(resolveFolder(world(), "lib")).toEqual({ ok: true, id: "f-lib", name: "Library" })
    const w = world()
    delete w.folders
    expect(resolveFolder(w, "lib").ok).toBe(false)
  })
})

describe("items", () => {
  it("resolveItemId by exact trimmed id", () => {
    expect(resolveItemId(world(), " 1796600000001 ")?.title).toBe("Red Book")
    expect(resolveItemId(world(), "Red Book")).toBeUndefined()
  })

  it("itemIdsIn finds known ids once and reports long digit-led misses", () => {
    expect(itemIdsIn(world(), "merge 1796600000001, 1796600000002 and 1796600000001 with 1796699999999abc and hello_world")).toEqual({
      known: ["1796600000001", "1796600000002"],
      unknown: ["1796699999999abc"],
    })
    expect(itemIdsIn(world(), "")).toEqual({ known: [], unknown: [] })
  })

  it("titleOf falls back to Untitled", () => {
    expect(titleOf(world().tasks[5]!)).toBe("Untitled")
  })
})
