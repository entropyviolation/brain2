import { describe, expect, it } from "vitest"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { contextScope, readInContext, rewriteFault, turnsFor, type ContextTurn } from "./run"

const now = new Date("2026-12-05T12:00:00Z")
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString()
const crew = { route: ["small"], main: "big" }
const answering = (...outs: unknown[]): ModelCall & { models: string[] } => {
  const models: string[] = []
  const call = (async ({ model }: { model?: string }) => {
    models.push(model ?? "")
    return outs.shift()
  }) as unknown as ModelCall & { models: string[] }
  call.models = models
  return call
}

describe("contextScope", () => {
  it("reads a line that points back", () => {
    expect(contextScope("log that")).toBe("near")
    expect(contextScope("add the first one to groceries")).toBe("near")
    expect(contextScope("what about the other one?")).toBe("near")
  })
  it("reaches the whole chat when the line says so", () => {
    expect(contextScope("the book you mentioned, add it to my list")).toBe("wide")
    expect(contextScope("what did I say earlier about sleep?")).toBe("wide")
  })
  it("leaves a whole line alone", () => {
    expect(contextScope("walked 3 miles")).toBeNull()
    expect(contextScope("it's raining")).toBeNull()
    expect(contextScope("x".repeat(200) + " that")).toBeNull()
  })
})

describe("turnsFor", () => {
  const turns: ContextTurn[] = [{ who: "you", text: "old", at: ago(120) }, { who: "bim", text: "fresh", at: ago(5) }]
  it("near keeps the last half hour", () => expect(turnsFor("near", turns, now).map((t) => t.text)).toEqual(["fresh"]))
  it("wide keeps every turn", () => expect(turnsFor("wide", turns, now)).toHaveLength(2))
})

describe("rewriteFault", () => {
  const turns: ContextTurn[] = [{ who: "you", text: "Ada Lovelace recommended the book Flatland" }]
  it("keeps a rewrite made of chat words", () => expect(rewriteFault("add Flatland to my reading list", "add it to my reading list", turns)).toBeNull())
  it("refuses an invented word", () => expect(rewriteFault("add Dune to my reading list", "add it to my reading list", turns)).toMatch(/invented/))
  it("refuses a rewrite that drops the line's words", () => expect(rewriteFault("Flatland", "add it to my reading list", turns)).toMatch(/dropped/))
  it("refuses no change", () => expect(rewriteFault("Add it to my reading list.", "add it to my reading list", turns)).toBe("unchanged"))
})

describe("readInContext", () => {
  const turns: ContextTurn[] = [{ who: "you", text: "Carl Jung suggested the book Flatland", at: ago(3) }, { who: "bim", text: "Nothing saved.", at: ago(3) }]
  it("makes the line whole", async () => {
    const call = answering({ same: false, line: "add Flatland to my reading list" })
    const read = await readInContext("add it to my reading list", turns, now, { call, crew })
    expect(read).toMatchObject({ text: "add Flatland to my reading list", scope: "near", turns: 2 })
  })
  it("climbs to the bigger model when the small one invents", async () => {
    const call = answering({ same: false, line: "add Dune to my reading list" }, { same: false, line: "add Flatland to my reading list" })
    const read = await readInContext("add it to my reading list", turns, now, { call, crew })
    expect(read?.text).toBe("add Flatland to my reading list")
    expect(call.models).toEqual(["small", "big"])
  })
  it("keeps the line when the model says it stands alone", async () => {
    expect(await readInContext("add it to my reading list", turns, now, { call: answering({ same: true, line: "" }), crew })).toBeNull()
  })
  it("asks nothing with no turn in scope", async () => {
    const call = answering()
    expect(await readInContext("log that", [{ who: "you", text: "x", at: ago(90) }], now, { call, crew })).toBeNull()
    expect(call.models).toEqual([])
  })
  it("never throws", async () => {
    const call = (async () => {
      throw new Error("down")
    }) as unknown as ModelCall
    expect(await readInContext("log that", turns, now, { call, crew })).toBeNull()
  })
})
