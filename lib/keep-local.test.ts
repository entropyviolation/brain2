import { describe, expect, it } from "vitest"
import { isOnDevice, keptLocalTexts, KEPT_LOCAL_MARK, scrubKeptLocal, shareableItems } from "@/lib/keep-local"
import { buildShapeFile, parseShapeFile, planShapeImport } from "@/lib/shape-export"

const items = [
  { id: "t1", title: "Letters from Carl Jung", keepLocal: true, notes: "Read on the train" },
  { id: "t2", title: "Buy milk" },
  { id: "t3", title: "Diary", secret: true },
  { id: "t4", title: "ok", keepLocal: true },
]

describe("keep-local", () => {
  it("drops kept-local and secret items from shared rows", () => {
    expect(shareableItems(items).map((row) => row.id)).toEqual(["t2"])
  })

  it("scrubs kept-local words, case ignored, and leaves short words alone", () => {
    const texts = keptLocalTexts(items)
    expect(texts).not.toContain("ok")
    const out = scrubKeptLocal("Today: letters from carl jung, read on the train. ok.", texts)
    expect(out).toBe(`Today: ${KEPT_LOCAL_MARK}, ${KEPT_LOCAL_MARK}. ok.`)
    expect(scrubKeptLocal("Buy milk", texts)).toBe("Buy milk")
  })

  it("counts loopback and the hub proxy as this device, and nothing else", () => {
    expect(isOnDevice("http://127.0.0.1:11434")).toBe(true)
    expect(isOnDevice("http://localhost:11434")).toBe(true)
    expect(isOnDevice("/api/ollama")).toBe(true)
    expect(isOnDevice("https://mac.example.ts.net/api/ollama")).toBe(true)
    expect(isOnDevice("http://100.64.1.2:11434")).toBe(false)
    expect(isOnDevice("http://203.0.113.7:40123")).toBe(false)
  })
})

describe("shape export", () => {
  const src = {
    types: [
      { id: "task", builtin: true, name: "Task" },
      { id: "recipe", name: "Recipe", defaultAttributeValues: { list: "list-9" } },
    ],
    relations: [{ id: "cooked-for", label: "cooked for", phrases: { forward: ["$s cooked for $o"] } }],
    relationOverrides: { "same-as": { description: "Same as Letters from Carl Jung" } },
    workflows: [{ id: "w1", name: "File recipes", scope: { listIds: ["list-9"] }, enabled: true, lastRunAt: "2026-12-01" }],
    rules: [{ id: "r1", name: "Ping", on: true, seen: ["abc"], createdAt: "2026-12-01", trigger: { itemId: "t2" } }],
    items,
    lists: [{ id: "list-9", name: "Kitchen" }],
  }

  it("keeps vocabulary and cuts the life", () => {
    const file = buildShapeFile(src, new Date("2026-12-16T00:00:00Z"))
    expect(file.types.map((row) => row.id)).toEqual(["recipe"])
    expect(file.types[0].defaultAttributeValues).toEqual({})
    expect(file.relations[0].phrases).toEqual({ forward: ["$s cooked for $o"] })
    expect(file.relationOverrides["same-as"].description).toBe(`Same as ${KEPT_LOCAL_MARK}`)
    expect(file.workflows[0]).toEqual({ id: "w1", name: "File recipes", scope: { listIds: [] }, enabled: false })
    expect(file.rules[0]).toEqual({ id: "r1", name: "Ping", on: false, seen: [], trigger: {} })
    expect(JSON.stringify(file)).not.toMatch(/Buy milk|Kitchen|t2|list-9/)
    expect(file.cut.references).toBe(3)
  })

  it("parses back and adds only ids not already here, switched off", () => {
    const parsed = parseShapeFile(JSON.stringify(buildShapeFile(src)))
    if ("error" in parsed) throw new Error(parsed.error)
    const plan = planShapeImport(parsed, { typeIds: new Set(["recipe"]), relationIds: new Set(), workflowIds: new Set(), ruleIds: new Set() })
    expect(plan.types).toEqual([])
    expect(plan.skipped).toBe(1)
    expect(plan.relations).toHaveLength(1)
    expect(plan.rules[0].on).toBe(false)
    expect(parseShapeFile("{}")).toEqual({ error: "Not a Brain2 shape file." })
  })
})
