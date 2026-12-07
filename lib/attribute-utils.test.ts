/**
 * lib/attribute-utils.test.ts — legacy attribute types and stored-value migration
 */
import { describe, expect, it } from "vitest"
import type { AttributeDefinition, List, Task } from "@/lib/types"
import {
  ATTRIBUTE_TYPE_LABELS,
  isLegacyAttributeType,
  migrateAttributeDefinition,
  migrateAttributeValue,
  migrateCategoryAttributes,
  migratePersistedAttributes,
  migrateTaskAttributes,
  normalizeAttributeType,
  SCHEMA_ATTRIBUTE_TYPES,
} from "./attribute-utils"

const def = (id: string, type: string, over: Partial<AttributeDefinition> = {}): AttributeDefinition =>
  ({ id, name: id, type, ...over }) as AttributeDefinition
const list = (id: string, itemAttributes?: AttributeDefinition[], defaults?: Record<string, unknown>): List =>
  ({ id, name: id, color: "#888", createdAt: new Date(2026, 0, 1), itemAttributes, defaultAttributeValues: defaults }) as List
const task = (id: string, lists: string[], attributes?: Record<string, unknown>): Task =>
  ({ id, title: id, lists, attributes }) as unknown as Task

describe("isLegacyAttributeType / normalizeAttributeType", () => {
  it.each([
    ["text", "string"],
    ["location", "string"],
    ["url", "link"],
    ["date", "datetime"],
    ["currency", "number"],
    ["select", "selection"],
    ["multiselect", "selection"],
  ])("%s maps to %s", (legacy, canonical) => {
    expect(isLegacyAttributeType(legacy)).toBe(true)
    expect(normalizeAttributeType(legacy)).toBe(canonical)
  })

  it("canonical types pass through", () => {
    expect(isLegacyAttributeType("string")).toBe(false)
    expect(normalizeAttributeType("goal")).toBe("goal")
    expect(normalizeAttributeType("whatever")).toBe("whatever")
  })

  it("prototype keys are not legacy types", () => {
    expect(isLegacyAttributeType("constructor")).toBe(false)
    expect(normalizeAttributeType("toString")).toBe("toString")
  })
})

describe("migrateAttributeDefinition", () => {
  it("canonical definitions come back unchanged (same object)", () => {
    const d = def("a", "selection", { options: ["x"] } as never)
    expect(migrateAttributeDefinition(d)).toBe(d)
    const s = def("b", "string")
    expect(migrateAttributeDefinition(s)).toBe(s)
  })

  it("currency becomes a float number in dollars unless set", () => {
    expect(migrateAttributeDefinition(def("c", "currency"))).toMatchObject({ type: "number", unit: "$", allowFloat: true })
    expect(migrateAttributeDefinition(def("c", "currency", { unit: "EUR", allowFloat: false } as never))).toMatchObject({
      unit: "EUR",
      allowFloat: false,
    })
  })

  it("select and multiselect become selection with allowMultiple", () => {
    expect(migrateAttributeDefinition(def("s", "select"))).toMatchObject({ type: "selection", allowMultiple: false, optionSource: "manual" })
    expect(migrateAttributeDefinition(def("m", "multiselect", { optionSource: "list" } as never))).toMatchObject({
      type: "selection",
      allowMultiple: true,
      optionSource: "list",
    })
  })

  it("date becomes a date-mode datetime", () => {
    expect(migrateAttributeDefinition(def("d", "date"))).toMatchObject({ type: "datetime", datetimeMode: "date" })
    expect(migrateAttributeDefinition(def("d", "date", { datetimeMode: "datetime" } as never)).datetimeMode).toBe("datetime")
  })

  it("text, url, location change type only and do not mutate the input", () => {
    const d = def("t", "url")
    const out = migrateAttributeDefinition(d)
    expect(out).toEqual({ id: "t", name: "t", type: "link" })
    expect(d.type).toBe("url")
  })

  it("is idempotent", () => {
    const once = migrateAttributeDefinition(def("c", "currency"))
    expect(migrateAttributeDefinition(once)).toBe(once)
  })
})

describe("migrateAttributeValue", () => {
  it("null and undefined pass through", () => {
    expect(migrateAttributeValue(def("a", "number"), undefined as never)).toBeUndefined()
    expect(migrateAttributeValue(def("a", "number"), null as never)).toBeNull()
  })

  it.each(["multistring", "multiimage", "phone"])("%s wraps a string and keeps arrays", (type) => {
    expect(migrateAttributeValue(def("a", type), "x")).toEqual(["x"])
    expect(migrateAttributeValue(def("a", type), "")).toEqual([])
    expect(migrateAttributeValue(def("a", type), ["x", "y"])).toEqual(["x", "y"])
    expect(migrateAttributeValue(def("a", type), 5 as never)).toEqual([])
  })

  it("multiple selection wraps; single selection takes the first", () => {
    const many = def("a", "selection", { allowMultiple: true } as never)
    expect(migrateAttributeValue(many, "red")).toEqual(["red"])
    expect(migrateAttributeValue(many, "")).toEqual([])
    expect(migrateAttributeValue(many, ["red"])).toEqual(["red"])
    expect(migrateAttributeValue(many, 3 as never)).toEqual([])
    const one = def("a", "selection")
    expect(migrateAttributeValue(one, ["red", "blue"])).toBe("red")
    expect(migrateAttributeValue(one, [])).toBeUndefined()
    expect(migrateAttributeValue(one, "red")).toBe("red")
  })

  it("legacy multiselect is read through its legacy type name", () => {
    // A raw legacy def normalizes to selection; allowMultiple is not set yet, so it is single.
    expect(migrateAttributeValue(def("a", "multiselect"), ["a", "b"])).toBe("a")
  })

  it("numbers strip dollars and commas", () => {
    expect(migrateAttributeValue(def("a", "currency"), "$1,200.50")).toBe(1200.5)
    expect(migrateAttributeValue(def("a", "number"), "-3")).toBe(-3)
    expect(migrateAttributeValue(def("a", "number"), "abc")).toBeUndefined()
    expect(migrateAttributeValue(def("a", "number"), 7)).toBe(7)
  })

  it("a blank number stays empty", () => {
    expect(migrateAttributeValue(def("a", "number"), "")).toBeUndefined()
  })

  it("booleans read true / yes / 1", () => {
    for (const s of ["true", "yes", "1"]) expect(migrateAttributeValue(def("a", "boolean"), s)).toBe(true)
    for (const s of ["false", "no", "0", ""]) expect(migrateAttributeValue(def("a", "boolean"), s)).toBe(false)
    expect(migrateAttributeValue(def("a", "boolean"), 1 as never)).toBe(true)
    expect(migrateAttributeValue(def("a", "boolean"), 0 as never)).toBe(false)
  })

  it("datetimes become ISO strings", () => {
    const d = new Date(Date.UTC(2026, 9, 14, 12))
    expect(migrateAttributeValue(def("a", "date"), d as never)).toBe("2026-10-14T12:00:00.000Z")
    expect(migrateAttributeValue(def("a", "datetime"), "2026-10-14")).toBe("2026-10-14")
    expect(migrateAttributeValue(def("a", "datetime"), 5 as never)).toBe("5")
  })

  it("an invalid Date does not throw", () => {
    expect(() => migrateAttributeValue(def("a", "datetime"), new Date("nope") as never)).not.toThrow()
  })

  it("goals keep an object and default anything else", () => {
    expect(migrateAttributeValue(def("a", "goal"), { current: 2, target: 5 } as never)).toEqual({ current: 2, target: 5 })
    expect(migrateAttributeValue(def("a", "goal"), "x")).toEqual({ current: 0, target: 0 })
    expect(migrateAttributeValue(def("a", "goal"), [1] as never)).toEqual({ current: 0, target: 0 })
  })

  it("other types pass through", () => {
    expect(migrateAttributeValue(def("a", "string"), "hello")).toBe("hello")
    expect(migrateAttributeValue(def("a", "url"), "https://example.com")).toBe("https://example.com")
  })
})

describe("migrateCategoryAttributes", () => {
  it("a list with no attributes comes back as is", () => {
    const l = list("l")
    expect(migrateCategoryAttributes(l)).toBe(l)
    const e = list("e", [])
    expect(migrateCategoryAttributes(e)).toBe(e)
  })

  it("migrates definitions and their default values only", () => {
    const l = list("l", [def("price", "currency"), def("tags", "multiselect")], { price: "$5", tags: "a", other: "keep" })
    const out = migrateCategoryAttributes(l)
    expect(out.itemAttributes!.map((d) => d.type)).toEqual(["number", "selection"])
    expect(out.defaultAttributeValues).toEqual({ price: 5, tags: ["a"], other: "keep" })
  })

  it("no defaults stays undefined", () => {
    expect(migrateCategoryAttributes(list("l", [def("p", "currency")])).defaultAttributeValues).toBeUndefined()
  })
})

describe("migrateTaskAttributes / migratePersistedAttributes", () => {
  it("a task with no attributes comes back as is", () => {
    const t = task("t", ["l"])
    expect(migrateTaskAttributes(t, [])).toBe(t)
    const e = task("e", ["l"], {})
    expect(migrateTaskAttributes(e, [])).toBe(e)
  })

  it("migrates values by the first list that defines them, leaves unknown ones", () => {
    const lists = [list("a", [def("price", "currency")]), list("b", [def("price", "text")])]
    const out = migrateTaskAttributes(task("t", ["a", "b", "gone"], { price: "$1,000", stray: "x" }), lists)
    expect(out.attributes).toEqual({ price: 1000, stray: "x" })
  })

  it("a task with no lists keeps its values", () => {
    const out = migrateTaskAttributes({ id: "t", attributes: { a: "1" } } as unknown as Task, [])
    expect(out.attributes).toEqual({ a: "1" })
  })

  it("migrates a whole persisted state and tolerates missing arrays", () => {
    const state = migratePersistedAttributes({
      lists: [list("l", [def("tags", "multiselect")])],
      tasks: [task("t", ["l"], { tags: "red" })],
    })
    expect(state.lists![0]!.itemAttributes![0]!.type).toBe("selection")
    expect(state.tasks![0]!.attributes).toEqual({ tags: ["red"] })
    expect(migratePersistedAttributes({})).toEqual({ lists: [], tasks: [] })
  })

  it("is idempotent", () => {
    const once = migratePersistedAttributes({
      lists: [list("l", [def("price", "currency"), def("tags", "multiselect")])],
      tasks: [task("t", ["l"], { price: "$3", tags: "red" })],
    })
    expect(migratePersistedAttributes(once)).toEqual(once)
  })
})

describe("labels", () => {
  it("every schema type has a label", () => {
    for (const t of SCHEMA_ATTRIBUTE_TYPES) expect(ATTRIBUTE_TYPE_LABELS[t]).toBeTruthy()
    expect(new Set(SCHEMA_ATTRIBUTE_TYPES).size).toBe(SCHEMA_ATTRIBUTE_TYPES.length)
  })
})
