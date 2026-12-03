import { describe, expect, it } from "vitest"
import { cleanPaste, goodName, mergeLearned, parseLearnedLine, readLearned, topicOf } from "./read"
import { factsOf, fileLearned } from "./run"
import type { Task } from "@/lib/types"

const PASTE = `AI Overview
A heat pump is a device that moves heat from one place to another using a refrigerant cycle [1].
It can both heat and cool a home.
Key parts:
- **Compressor**: raises the pressure and temperature of the refrigerant.
- Evaporator coil: absorbs heat from the outside air.
- Benefits: lower bills than resistance heat.
Coefficient of performance
The ratio of heat delivered to electricity used, often 3 or more.
AI responses may include mistakes. Learn more
Show more`

describe("topicOf", () => {
  it("turns a question into a title", () => {
    expect(topicOf("what is a heat pump?")).toBe("Heat pump")
    expect(topicOf("how does photosynthesis work")).toBe("Photosynthesis work")
    expect(topicOf("Ada Lovelace analytical engine")).toBe("Ada Lovelace analytical engine")
  })
})

describe("readLearned", () => {
  const read = readLearned(PASTE, "what is a heat pump?")

  it("cuts page chrome and citation marks", () => {
    const lines = cleanPaste(PASTE)
    expect(lines).not.toContain("AI Overview")
    expect(lines).not.toContain("Show more")
    expect(lines.join(" ")).not.toMatch(/\[1\]/)
    expect(lines.some((l) => /mistakes/.test(l))).toBe(false)
  })

  it("finds named concepts with a gist, and skips section words", () => {
    const names = read.concepts.map((c) => c.name)
    expect(names).toContain("Compressor")
    expect(names).toContain("Evaporator coil")
    expect(names).toContain("Coefficient of performance")
    expect(names).not.toContain("Benefits")
    expect(names).not.toContain("Key parts")
    expect(names).not.toContain("Heat pump")
    expect(read.concepts.find((c) => c.name === "Coefficient of performance")?.gist).toMatch(/ratio of heat/)
  })

  it("keeps whole sentences as facts and a short summary", () => {
    expect(read.topic).toBe("Heat pump")
    expect(read.facts[0]).toMatch(/^A heat pump is a device/)
    expect(read.summary).toMatch(/heat pump/)
  })

  it("rejects pronoun and long names", () => {
    expect(goodName("It")).toBe(false)
    expect(goodName("This is a very long phrase that is not a name at all")).toBe(false)
    expect(goodName("Carl Jung")).toBe(true)
  })
})

describe("mergeLearned", () => {
  it("puts the model's concepts first and keeps the code's extra ones", () => {
    const code = readLearned(PASTE, "heat pump")
    const merged = mergeLearned(code, { summary: "Moves heat.", concepts: [{ name: "Refrigerant", gist: "The fluid that carries heat." }, { name: "Compressor", gist: "dup" }], facts: [] })
    expect(merged.summary).toBe("Moves heat.")
    expect(merged.concepts[0]!.name).toBe("Refrigerant")
    expect(merged.concepts.filter((c) => c.name === "Compressor")).toHaveLength(1)
    expect(mergeLearned(code, null)).toBe(code)
  })
})

describe("parseLearnedLine", () => {
  it("reads a typed learned line", () => {
    expect(parseLearnedLine("learned about heat pumps: they move heat instead of making it, so they are efficient")).toEqual({
      query: "heat pumps",
      body: "they move heat instead of making it, so they are efficient",
    })
    expect(parseLearnedLine("learned something")).toBeNull()
  })
})

describe("fileLearned", () => {
  it("makes a topic item linked to each concept, reuses an item by name, and keeps facts", () => {
    const tasks: Task[] = [{ id: "old", title: "Compressor", lists: ["elsewhere"], noteLog: [] } as unknown as Task]
    const added: Task[] = []
    const updated: Task[] = []
    let remembered = 0
    const read = readLearned(PASTE, "what is a heat pump?")
    const reply = fileLearned(read, PASTE, "what is a heat pump?", new Date(2026, 11, 1, 21, 0), {
      tasks: () => [...tasks, ...added],
      add: (t) => added.push(t),
      update: (t) => updated.push(t),
      ensureList: (name) => ({ id: "learned", name }),
      remember: (facts) => {
        remembered = facts.length
        return { undo: () => {}, redo: () => {} }
      },
    })
    const topic = added.find((t) => t.title === "Heat pump")!
    expect(topic.lists).toEqual(["learned"])
    expect(topic.noteLog?.some((n) => n.text.includes("Coefficient of performance"))).toBe(true)
    expect(topic.noteLog?.some((n) => n.text.includes("google.com/search?q=what%20is%20a%20heat%20pump"))).toBe(true)
    expect(topic.links?.map((l) => l.targetId)).toContain("old")
    expect(topic.links?.every((l) => l.relation === "mentioned")).toBe(true)
    expect(updated.find((t) => t.id === "old")?.noteLog?.[0]?.text).toMatch(/^From Heat pump: /)
    expect(added.some((t) => t.title === "Evaporator coil")).toBe(true)
    expect(remembered).toBe(factsOf(read).length)
    expect(reply.text).toMatch(/Kept “Heat pump” on Learned/)
    expect(reply.text).toMatch(/Already items, now with a note from this: Compressor/)
    expect(reply.route).toMatch(/^LEARN · /)
  })
})
