import { describe, expect, it } from "vitest"
import { fromTable, parseImportJsonText } from "@/lib/list-import/parse"
import {
  buildImportPlan,
  coerceImportValue,
  guessNamePath,
  inferImportFields,
  matchRows,
  suggestTargets,
} from "@/lib/list-import/plan"
import type { AttributeDefinition } from "@/lib/types"

const LT = JSON.stringify({
  "1": {
    books_id: "1",
    title: "Curious: The Desire to Know and Why Your Future Depends on It",
    sortcharacter: "1",
    primaryauthor: "Leslie, Hugh",
    authors: [{ lf: "Leslie, Hugh", fl: "Ian Leslie", role: "Author" }],
    isbn: { "0": "0465079962", "2": "9780465079964" },
    originalisbn: "0465079962",
    ddc: { code: ["153.8"], wording: ["Psychology", "Philosophy & psychology"] },
    genre: ["Nonfiction", "Science & Nature"],
    entrydate: "2023-08-29",
    height: "9.5 inches",
    pages: "216 ",
    date: "2014",
  },
  "2": {
    books_id: "2",
    title: "The Doors of Perception and Heaven and Hell",
    authors: [{ lf: "Huxley, Aldous", fl: "Aldous Huxley", role: "Author" }],
    originalisbn: "0060595183",
    genre: ["Nonfiction"],
    pages: "187",
    date: "2004",
  },
})

const BOOK_SCHEMA: AttributeDefinition[] = [
  { id: "author", name: "Author", type: "string" },
  { id: "isbn", name: "ISBN", type: "string" },
  { id: "pageCount", name: "Page count", type: "number", allowFloat: false },
  { id: "heightCm", name: "Height", type: "number", allowFloat: true, unit: "cm" },
]

describe("list import", () => {
  it("flattens a LibraryThing object of objects", () => {
    const source = parseImportJsonText(LT, "lt.json")
    expect(source.records).toHaveLength(2)
    expect(source.records[0]["authors.fl"]).toEqual(["Ian Leslie"])
    expect(source.records[0].isbn).toEqual(["0465079962", "9780465079964"])
    expect(source.records[0]["ddc.wording"]).toHaveLength(2)
  })

  it("reads arrays, wrapped arrays, and JSON Lines", () => {
    expect(parseImportJsonText('[{"name":"a"},{"name":"b"}]').records).toHaveLength(2)
    expect(parseImportJsonText('{"items":[{"name":"a"}],"count":1}').records).toHaveLength(1)
    const lines = parseImportJsonText('{"name":"a"}\n{"name":"b"}\n')
    expect(lines.format).toBe("jsonl")
    expect(lines.records).toHaveLength(2)
  })

  it("infers types and maps book fields onto the Book schema", () => {
    const source = parseImportJsonText(LT, "lt.json")
    const fields = inferImportFields(source)
    const type = (p: string) => fields.find((f) => f.path === p)?.type
    expect(type("genre")).toBe("multistring")
    expect(type("entrydate")).toBe("datetime")
    expect(type("originalisbn")).toBe("string")
    expect(type("date")).toBe("number")
    const namePath = guessNamePath(fields)
    expect(namePath).toBe("title")
    const targets = suggestTargets(fields, BOOK_SCHEMA, namePath)
    expect(targets["authors.fl"]).toEqual({ kind: "attr", attrId: "author" })
    expect(targets.originalisbn).toEqual({ kind: "attr", attrId: "isbn" })
    expect(targets.pages).toEqual({ kind: "attr", attrId: "pageCount" })
    expect(targets.height).toEqual({ kind: "attr", attrId: "heightCm" })
    expect(targets.sortcharacter).toEqual({ kind: "skip" })
    expect(targets.genre).toMatchObject({ kind: "new", type: "multistring" })
  })

  it("converts inches to centimeters and pulls numbers out of text", () => {
    expect(coerceImportValue(["9.5 inches"], { type: "number", unit: "cm", allowFloat: true })).toBe(24.1)
    expect(coerceImportValue(["216 "], { type: "number", allowFloat: false })).toBe(216)
    expect(coerceImportValue(["a", "b", "a"], { type: "multistring" })).toEqual(["a", "b"])
  })

  it("matches by ISBN, then title, and merges by filling blanks", () => {
    const source = parseImportJsonText(LT, "lt.json")
    const fields = inferImportFields(source)
    const targets = suggestTargets(fields, BOOK_SCHEMA, "title")
    const existing = [
      { id: "x", description: "The Doors of Perception & Heaven and Hell", attributes: { author: "A. Huxley" } },
      { id: "y", description: "Something else", attributes: { isbn: "978-0465079964" } },
    ]
    const rows = matchRows(source, "title", existing)
    expect(rows[0]).toMatchObject({ action: "merge", matchId: "y", matchedBy: "isbn" })
    expect(rows[1]).toMatchObject({ action: "merge", matchId: "x", matchedBy: "title" })

    const plan = buildImportPlan({ source, targets, rows, schema: BOOK_SCHEMA, existing, policy: "fill" })
    expect(plan.creates).toHaveLength(0)
    const huxley = plan.merges.find((m) => m.id === "x")!
    expect(huxley.attributes.author).toBe("A. Huxley")
    expect(huxley.attributes.pageCount).toBe(187)
    const overwrite = buildImportPlan({ source, targets, rows, schema: BOOK_SCHEMA, existing, policy: "overwrite" })
    expect(overwrite.merges.find((m) => m.id === "x")!.attributes.author).toBe("Aldous Huxley")
    expect(plan.newAttributes.some((a) => a.name === "Genre" && a.type === "multistring")).toBe(true)
  })

  it("creates new items and skips rows marked skip", () => {
    const source = fromTable("t.csv", "csv", ["Name", "Price"], [["Lamp", "$12"], ["Rug", "40"]])
    const fields = inferImportFields(source)
    const targets = suggestTargets(fields, [], guessNamePath(fields))
    const rows = matchRows(source, "Name", [])
    rows[1].action = "skip"
    const plan = buildImportPlan({ source, targets, rows, schema: [], existing: [], policy: "fill" })
    expect(plan.creates).toEqual([{ name: "Lamp", attributes: { attr_price: "$12" } }])
    expect(plan.skipped).toBe(1)
  })
})
