import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { checkReply, expertPrompt, scriptAnswer, starterQuestions } from "./ask"
import { factSheet, itemFacts } from "./facts"
import { askItemExpert } from "./run"

const book = {
  id: "book-1",
  title: "Cybernetics",
  description: "Cybernetics",
  type: "item",
  stage: "list",
  completed: false,
  createdAt: new Date("2026-11-01T10:00:00Z"),
  lists: ["l1"],
  tags: ["demo"],
  itemAttributeDefinitions: [
    { id: "author", name: "Author", type: "text" },
    { id: "price", name: "Price", type: "number" },
    { id: "lent", name: "Lent out", type: "boolean" },
  ],
  attributes: { author: "Norbert Wiener", price: 18.95, lent: false },
  noteLog: [
    { id: "n1", date: "2026-11-20", text: "Chapter on feedback loops, read twice." },
    { id: "n2", date: "2026-11-28", text: "Ada Lovelace would have liked the notation." },
  ],
  links: [{ id: "k1", relation: "related-to", targetId: "other" }],
} as unknown as Task

const other = { id: "other", title: "Control theory notes", description: "Control theory notes", lists: [], createdAt: new Date() } as unknown as Task

const src = { lists: [{ id: "l1", name: "Attribute Demo" }], types: [], tasks: [book, other], history: ["Nov 28 — Author set"] }

describe("item expert facts", () => {
  it("reads every tab into numbered facts", () => {
    const facts = itemFacts(book, src)
    const byId = Object.fromEntries(facts.map((f) => [f.id, f]))
    expect(byId.I1!.text).toBe("Cybernetics")
    expect(facts.find((f) => f.label === "Author")!.text).toBe("Norbert Wiener")
    expect(facts.find((f) => f.label === "Lent out")!.text).toBe("no")
    expect(facts.find((f) => f.section === "Lists")!.text).toBe("Attribute Demo")
    expect(facts.filter((f) => f.section === "Notes")[0]!.label).toBe("2026-11-28")
    expect(facts.some((f) => f.section === "Links" && f.text.includes("Control theory notes"))).toBe(true)
    expect(facts.some((f) => f.section === "History")).toBe(true)
  })

  it("cuts history before attributes when the sheet is too long", () => {
    const facts = itemFacts(book, { ...src, history: Array.from({ length: 50 }, (_, i) => `line ${i} `.repeat(10)) })
    const sheet = factSheet(facts, 900)
    expect(sheet.length).toBeLessThanOrEqual(900)
    expect(sheet).toContain("Norbert Wiener")
  })
})

describe("item expert answers", () => {
  const facts = itemFacts(book, src)

  it("keeps only cited ids it knows", () => {
    const authorId = facts.find((f) => f.label === "Author")!.id
    const c = checkReply({ thought: "t", answer: "Norbert Wiener.", cites: [authorId.toLowerCase(), "Z9"] }, facts)
    expect(c.ok && c.value.cites).toEqual([authorId])
    expect(checkReply({ answer: "" }, facts).ok).toBe(false)
  })

  it("answers from code by shared words when the model is off", async () => {
    const reply = await askItemExpert({ item: book, thread: [], said: "who is the author?", facts, model: { call: null, ladder: [] } })
    expect(reply.by).toBe("code")
    expect(reply.text).toContain("Norbert Wiener")
    expect(scriptAnswer("Cybernetics", facts, "zzz").answer).toContain("Here is what I have on Cybernetics")
  })

  it("uses the model reply and falls back when it is bad", async () => {
    const good = await askItemExpert({
      item: book,
      thread: [],
      said: "price?",
      facts,
      model: { call: async () => ({ thought: "Price attribute.", answer: "$18.95", cites: ["A2"] }), ladder: ["m"] },
    })
    expect(good).toMatchObject({ by: "model", text: "$18.95", cites: ["A2"], model: "m" })
    const bad = await askItemExpert({ item: book, thread: [], said: "price?", facts, model: { call: async () => ({}), ladder: ["m"] } })
    expect(bad.by).toBe("code")
    expect(bad.thought).toContain("m: empty answer")
  })

  it("puts the facts and the thread in the prompt", () => {
    const p = expertPrompt("Cybernetics", facts, [{ who: "you", text: "hi", at: "" }], "and the notes?")
    expect(p.user).toContain("Norbert Wiener")
    expect(p.user).toContain("Person: hi")
    expect(p.user.endsWith("Person: and the notes?")).toBe(true)
    expect(starterQuestions(facts)).toContain("What have I noted about it?")
  })
})
