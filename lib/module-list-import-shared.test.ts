/**
 * lib/module-list-import-shared.test.ts — ids, stamps, merge, and change checks for Module Lists import
 *
 * `lib/module-list-import.test.ts` covers the planners end to end. This file
 * covers the shared helpers on their own.
 */
import { describe, expect, it } from "vitest"
import type { List, Task } from "@/lib/types"
import {
  actualMinutesFromSec,
  importedItemUnchanged,
  importedListUnchanged,
  isModuleImportItemId,
  isModuleImportListId,
  isModuleImportListIdAny,
  mergeImportedItem,
  MODULE_INSTANCE_ATTR,
  MODULE_SOURCE_ATTR,
  MODULE_SOURCE_ID_ATTR,
  MODULE_SOURCE_TIDY,
  MODULE_SOURCE_TRIP,
  moduleImportAreaListId,
  moduleImportNeededItemId,
  moduleImportNeededListId,
  moduleImportRootListId,
  moduleImportTidyItemId,
  moduleImportTripDayListId,
  moduleImportTripEntryId,
  rollupFromItems,
  sourceOf,
  stampSource,
  subtaskProgress,
  TIDY_IMPORTANCE_LABEL,
  TIDY_IMPORTANCE_RANK,
  tidyChoreAttributes,
  withImportCompletion,
} from "./module-list-import-shared"

const task = (id: string, over: Partial<Task> = {}): Task => ({ id, title: id, completed: false, status: "active", ...over }) as Task
const list = (id: string, over: Partial<List> = {}): List => ({ id, name: id, ...over }) as List

describe("ids", () => {
  it("builds every id from the module id", () => {
    expect(moduleImportRootListId("m1", MODULE_SOURCE_TIDY)).toBe("mll-m1-tidy")
    expect(moduleImportRootListId("m1", MODULE_SOURCE_TRIP)).toBe("mll-m1-trip")
    expect(moduleImportAreaListId("m1", "kitchen")).toBe("mll-m1-tidy-a-kitchen")
    expect(moduleImportNeededListId("m1")).toBe("mll-m1-tidy-needed")
    expect(moduleImportTidyItemId("m1", "t9")).toBe("mli-m1-tidy-t9")
    expect(moduleImportNeededItemId("m1", "n2")).toBe("mli-m1-tidy-n-n2")
    expect(moduleImportTripDayListId("m1", "2026-07-10")).toBe("mll-m1-trip-d-2026-07-10")
    expect(moduleImportTripEntryId("m1", "e4")).toBe("mli-m1-trip-e4")
  })

  it("item and list tests match only their own module", () => {
    expect(isModuleImportItemId(moduleImportTidyItemId("m1", "a"), "m1")).toBe(true)
    expect(isModuleImportItemId(moduleImportTidyItemId("m1", "a"), "m2")).toBe(false)
    expect(isModuleImportItemId(moduleImportRootListId("m1", MODULE_SOURCE_TIDY), "m1")).toBe(false)
    expect(isModuleImportListId(moduleImportNeededListId("m1"), "m1")).toBe(true)
    expect(isModuleImportListId(moduleImportNeededListId("m1"), "m2")).toBe(false)
    expect(isModuleImportListId("list-plain", "m1")).toBe(false)
  })

  it("isModuleImportListIdAny matches any mll- id", () => {
    expect(isModuleImportListIdAny("mll-x-trip")).toBe(true)
    expect(isModuleImportListIdAny("mli-x-trip-1")).toBe(false)
    expect(isModuleImportListIdAny("my-list")).toBe(false)
  })

  it("a module id that is a prefix of another does not match the other's ids", () => {
    // "m1" vs "m10": the dash after the id keeps them apart.
    expect(isModuleImportListId(moduleImportNeededListId("m10"), "m1")).toBe(false)
    expect(isModuleImportItemId(moduleImportTripEntryId("m10", "e"), "m1")).toBe(false)
  })
})

describe("importance, actual time, chore attributes", () => {
  it("rank orders crucial highest; every rank has a label", () => {
    expect(TIDY_IMPORTANCE_RANK.crucial).toBeGreaterThan(TIDY_IMPORTANCE_RANK.important)
    expect(TIDY_IMPORTANCE_RANK.optional).toBeGreaterThan(TIDY_IMPORTANCE_RANK.unset)
    expect(Object.keys(TIDY_IMPORTANCE_LABEL).sort()).toEqual(Object.keys(TIDY_IMPORTANCE_RANK).sort())
  })

  it("the Priority options are the labels, crucial first", () => {
    const priority = tidyChoreAttributes().find((a) => a.id === "tidyImportance")!
    expect(priority.options).toEqual(
      Object.entries(TIDY_IMPORTANCE_RANK)
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => TIDY_IMPORTANCE_LABEL[k as keyof typeof TIDY_IMPORTANCE_LABEL]),
    )
    expect(tidyChoreAttributes().map((a) => a.id)).toEqual(["tidyImportance", "estMin", "actualSec"])
  })

  it("actualMinutesFromSec keeps fractions and drops nothing-values", () => {
    expect(actualMinutesFromSec(231)).toBeCloseTo(3.85)
    expect(actualMinutesFromSec(60)).toBe(1)
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(actualMinutesFromSec(bad)).toBeUndefined()
  })
})

describe("stampSource / sourceOf", () => {
  it("adds the three source keys and keeps the rest", () => {
    const out = stampSource({ estMin: 10 }, MODULE_SOURCE_TIDY, "t1", "m1")
    expect(out).toEqual({ estMin: 10, [MODULE_SOURCE_ATTR]: "house-cleaning", [MODULE_SOURCE_ID_ATTR]: "t1", [MODULE_INSTANCE_ATTR]: "m1" })
    expect(sourceOf({ attributes: out })).toBe(MODULE_SOURCE_TIDY)
  })

  it("stamps over stale source keys and works from nothing", () => {
    const out = stampSource({ [MODULE_SOURCE_ATTR]: "old", [MODULE_SOURCE_ID_ATTR]: "x" }, MODULE_SOURCE_TRIP, "e1", "m2")
    expect(out[MODULE_SOURCE_ATTR]).toBe(MODULE_SOURCE_TRIP)
    expect(out[MODULE_SOURCE_ID_ATTR]).toBe("e1")
    expect(stampSource(undefined, MODULE_SOURCE_TRIP, "e", "m")).toHaveProperty(MODULE_INSTANCE_ATTR, "m")
  })

  it("sourceOf is undefined for no attributes or a non-string source", () => {
    expect(sourceOf({})).toBeUndefined()
    expect(sourceOf({ attributes: { [MODULE_SOURCE_ATTR]: 3 } })).toBeUndefined()
  })
})

describe("withImportCompletion", () => {
  it("done sets both flags; undone goes back to active", () => {
    const done = withImportCompletion(task("a"), true)
    expect(done).toMatchObject({ completed: true, status: "done" })
    expect(withImportCompletion(done, false)).toMatchObject({ completed: false, status: "active" })
  })
})

describe("mergeImportedItem", () => {
  it("mapped fields win; the user's notes, body, links, why, deadline stay", () => {
    const existing = task("i", {
      title: "Old",
      notes: "mine",
      body: "body",
      links: [{ id: "l" }] as never,
      why: "because",
      consequences: "mess",
      deadline: "2026-11-01" as never,
      itemAttributeDefinitions: [{ id: "x" }] as never,
    })
    const mapped = task("i", { title: "New", notes: "mapped", body: "mapped", deadline: "2026-12-01" as never, itemAttributeDefinitions: [] })
    const out = mergeImportedItem(existing, mapped)
    expect(out).toMatchObject({ title: "New", notes: "mine", body: "body", why: "because", consequences: "mess", deadline: "2026-11-01" })
    expect(out.links).toEqual([{ id: "l" }])
    expect(out.itemAttributeDefinitions).toEqual([{ id: "x" }])
  })

  it("extra tags stay once, case-blind; mapped tags first", () => {
    const out = mergeImportedItem(task("i", { tags: ["Mine", "kitchen"] }), task("i", { tags: ["Kitchen", "weekly"] }))
    expect(out.tags).toEqual(["Kitchen", "weekly", "Mine"])
  })

  it("keeps the user's own lists but drops stale import lists", () => {
    const out = mergeImportedItem(
      task("i", { lists: ["mll-m1-tidy-a-old", "my-favorites", "mll-m1-tidy-a-new"] }),
      task("i", { lists: ["mll-m1-tidy-a-new"] }),
    )
    expect(out.lists).toEqual(["mll-m1-tidy-a-new", "my-favorites"])
  })

  it("attributes merge with mapped on top", () => {
    const out = mergeImportedItem(task("i", { attributes: { mine: 1, estMin: 5 } }), task("i", { attributes: { estMin: 10 } }))
    expect(out.attributes).toEqual({ mine: 1, estMin: 10 })
  })

  it("a mapped day and time replace the live schedule; missing ones keep it", () => {
    const existing = task("i", { scheduledDate: "2026-10-01" as never, scheduledTime: "08:00" })
    expect(mergeImportedItem(existing, task("i", { scheduledDate: "2026-10-14" as never, scheduledTime: "09:00" }))).toMatchObject({
      scheduledDate: "2026-10-14",
      scheduledTime: "09:00",
    })
    expect(mergeImportedItem(existing, task("i"))).toMatchObject({ scheduledDate: "2026-10-01", scheduledTime: "08:00" })
  })

  it("a day the item already left (placement history) is not put back", () => {
    const existing = task("i", {
      scheduledDate: "2026-10-15" as never,
      scheduledWeek: "2026-W42" as never,
      schedulePlacements: [{ period: "day", value: "2026-10-14" }] as never,
    })
    const out = mergeImportedItem(existing, task("i", { scheduledDate: "2026-10-14" as never, scheduledTime: "09:00" }))
    expect(out.scheduledDate).toBe("2026-10-15")
    expect(out.scheduledTime).toBeUndefined()
    expect(out.scheduledWeek).toBe("2026-W42")
  })

  it("does not mutate either input", () => {
    const existing = task("i", { tags: ["a"], lists: ["x"] })
    const mapped = task("i", { tags: ["b"], lists: ["y"] })
    mergeImportedItem(existing, mapped)
    expect(existing.tags).toEqual(["a"])
    expect(mapped.lists).toEqual(["y"])
  })
})

describe("importedItemUnchanged", () => {
  const base = () =>
    task("i", {
      title: "Dishes",
      lists: ["a", "b"],
      tags: ["t"],
      attributes: { estMin: 10 },
      createdAt: new Date(2026, 9, 14, 8, 0),
      scheduledDate: new Date(2026, 9, 14) as never,
    })

  it("a copy is unchanged", () => {
    expect(importedItemUnchanged(base(), base())).toBe(true)
  })

  it("dates compare by instant, Date or string", () => {
    const b = base()
    const next = { ...b, createdAt: (b.createdAt as Date).toISOString() as never }
    expect(importedItemUnchanged(b, next)).toBe(true)
  })

  it("missing notes equal empty notes", () => {
    expect(importedItemUnchanged({ ...base(), notes: undefined }, { ...base(), notes: "" })).toBe(true)
  })

  it.each([
    ["title", { title: "Pots" }],
    ["completed", { completed: true }],
    ["list order", { lists: ["b", "a"] }],
    ["one more tag", { tags: ["t", "u"] }],
    ["attribute value", { attributes: { estMin: 11 } }],
    ["scheduled time", { scheduledTime: "09:00" }],
    ["scheduled day", { scheduledDate: new Date(2026, 9, 15) as never }],
    ["notes", { notes: "x" }],
    ["parent", { parentTaskId: "p" }],
  ] as const)("a change in %s is a change", (_n, over) => {
    expect(importedItemUnchanged(base(), { ...base(), ...over } as Task)).toBe(false)
  })

  it("the same attributes in another key order are unchanged", () => {
    expect(importedItemUnchanged({ ...base(), attributes: { a: 1, b: 2 } }, { ...base(), attributes: { b: 2, a: 1 } })).toBe(true)
  })
})

describe("importedListUnchanged", () => {
  it("defaults equal their empty values", () => {
    expect(importedListUnchanged(list("l"), list("l", { order: 0, description: "", displayedAttributes: [] }))).toBe(true)
  })

  it("ignores fields outside the signature, like id", () => {
    expect(importedListUnchanged(list("l1", { name: "Kitchen" }), list("l2", { name: "Kitchen" }))).toBe(true)
  })

  it("item attributes compare by id only", () => {
    expect(
      importedListUnchanged(
        list("l", { itemAttributes: [{ id: "estMin", name: "Est" }] as never }),
        list("l", { itemAttributes: [{ id: "estMin", name: "Estimate" }] as never }),
      ),
    ).toBe(true)
  })

  it.each([
    ["name", { name: "Other" }],
    ["parent", { parentListId: "p" }],
    ["order", { order: 2 }],
    ["scheduleable on", { scheduleable: true }],
    ["module owner", { createdByModuleId: "m1" }],
  ] as const)("a change in %s is a change", (_n, over) => {
    expect(importedListUnchanged(list("l"), list("l", over as Partial<List>))).toBe(false)
  })

  it("scheduleable false and missing are the same", () => {
    expect(importedListUnchanged(list("l", { scheduleable: false }), list("l"))).toBe(true)
  })
})

describe("rollupFromItems / subtaskProgress", () => {
  it("counts leaves only; estimates add for open leaves", () => {
    const items = [
      task("parent", { estimatedDuration: 100 }),
      task("k1", { parentTaskId: "parent", estimatedDuration: 10 }),
      task("k2", { parentTaskId: "parent", estimatedDuration: 20, completed: true }),
      task("solo", { estimatedDuration: 5 }),
      task("nothing"),
    ]
    expect(rollupFromItems(items)).toEqual({ open: 3, done: 1, estMin: 15 })
  })

  it("a child whose parent is not in the set still counts; empty is zero", () => {
    expect(rollupFromItems([task("k", { parentTaskId: "away", estimatedDuration: 4 })])).toEqual({ open: 1, done: 0, estMin: 4 })
    expect(rollupFromItems([])).toEqual({ open: 0, done: 0, estMin: 0 })
  })

  it("subtaskProgress counts direct children only", () => {
    const items = [
      task("p"),
      task("a", { parentTaskId: "p", completed: true }),
      task("b", { parentTaskId: "p" }),
      task("grand", { parentTaskId: "a", completed: true }),
    ]
    expect(subtaskProgress(items, "p")).toEqual({ done: 1, total: 2 })
    expect(subtaskProgress(items, "none")).toEqual({ done: 0, total: 0 })
  })
})
