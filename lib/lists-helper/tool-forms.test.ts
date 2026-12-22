import { describe, expect, it } from "vitest"
import { parseIntent } from "./parse"
import { PROBE_NOW, probeWorld } from "./probe-world"
import { TOOLS } from "./tools"
import { formSchema, pickSchema, TOOL_FORMS } from "./tool-forms"

/** Examples are read with the chat working in this list, as in the lab. */
const FOCUS = "books"

describe("tool forms (soft parse plan S2)", () => {
  it("gives every tool a form and examples, and nothing else", () => {
    for (const t of TOOLS) {
      const f = TOOL_FORMS[t.name]
      expect(f, t.name).toBeDefined()
      expect(f.fields.length, t.name).toBeGreaterThan(0)
      expect(f.examples.length, t.name).toBeGreaterThanOrEqual(f.needs ? 1 : 2)
    }
    expect(Object.keys(TOOL_FORMS).sort()).toEqual(TOOLS.map((t) => t.name).sort())
  })

  it("reads every typed example as its own tool", () => {
    const wrong: string[] = []
    for (const [tool, f] of Object.entries(TOOL_FORMS)) {
      if (f.needs) continue
      for (const line of f.examples) {
        const i = parseIntent(probeWorld, line, { listId: FOCUS, now: PROBE_NOW })
        const got = i.kind === "tool" ? i.call.tool : i.kind === "error" ? `error: ${i.text}` : i.kind
        if (got !== tool) wrong.push(`${tool} ← "${line}" read as ${got}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it("names its fields once, and a choice has its choices", () => {
    for (const [tool, f] of Object.entries(TOOL_FORMS)) {
      expect(new Set(f.fields.map((x) => x.name)).size, tool).toBe(f.fields.length)
      for (const x of f.fields) if (x.kind === "choice") expect(x.choices?.length, `${tool}.${x.name}`).toBeGreaterThan(1)
    }
  })

  it("turns a form into a schema of words", () => {
    expect(formSchema("add-items")).toMatchObject({
      required: ["titles"],
      properties: { list: { type: "string" }, titles: { type: "array" }, attributes: { type: "string" } },
    })
    expect(formSchema("lookup-id").properties.kind).toMatchObject({ enum: ["list", "item", "folder", "item type"] })
    expect(pickSchema(["lasts"]).properties.tool).toEqual({ type: "string", enum: ["lasts", "none"] })
  })
})
