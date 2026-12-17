import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { starterQuestions } from "./ask"
import { askItemExpert } from "./run"
import { asksAboutTexts, personTextHandles, textFacts, textWindow, type PersonTextSummary } from "./text-tools"

const SAID = "How many times has she texted me in the last year and what do we usually text about?"

const ada = {
  id: "ada",
  title: "Ada Lovelace",
  description: "Ada Lovelace",
  type: "person",
  attributes: { phone: ["+1 (555) 123-0001"] },
  createdAt: new Date("2026-01-01"),
  lists: [],
} as unknown as Task

const summary: PersonTextSummary = {
  days: 365,
  from: "2025-12-16",
  to: "2026-12-16",
  numbers: 1,
  directIn: 4,
  directOut: 2,
  groupIn: 1,
  lastIn: "2026-12-14",
  months: [{ m: "2026-12", in: 4, out: 2 }],
  words: [
    { w: "band", n: 3 },
    { w: "rehearsal", n: 2 },
  ],
  lines: [{ at: "2026-12-01", dir: "in", t: "band rehearsal thursday" }],
  matches: [],
}

describe("text tools", () => {
  it("reads a person's numbers and the window the question names", () => {
    expect(personTextHandles(ada)).toEqual(["+15551230001"])
    expect(personTextHandles({ ...ada, type: "task", personProfile: undefined, attributes: { phone: ["+15551230001"] } })).toEqual([])
    expect(asksAboutTexts(SAID)).toBe(true)
    expect(asksAboutTexts("I texted Ada the designs yesterday and now I need to redo the inserts before Friday.")).toBe(false)
    expect(textWindow(SAID)).toEqual({ days: 365, asked: 365 })
    expect(textWindow("what did we text about last week")).toEqual({ days: 7, asked: 7 })
    expect(textWindow("texts over the last 2 years")).toMatchObject({ days: 400, asked: 730 })
  })

  it("answers the count and the usual subjects from the tools when the model is off", async () => {
    const line = await askItemExpert({ item: ada, thread: [], said: SAID, facts: [], model: { call: null, ladder: [] }, texts: summary })
    expect(line.by).toBe("code")
    expect(line.text).toContain("Ada Lovelace texted you 4 times")
    expect(line.text).toContain("You texted Ada Lovelace 2 times")
    expect(line.text).toContain("band (3)")
    expect(line.text).not.toContain("band rehearsal thursday")
    expect(line.thought).toContain("text_counts")
    expect(line.sources?.some((s) => s.id === "M1" && s.section === "Texts")).toBe(true)
    expect(line.cites).toContain("M1")
  })

  it("lets the model search once, then answer from the matches", async () => {
    const seen: string[] = []
    const line = await askItemExpert({
      item: ada,
      thread: [],
      said: SAID,
      facts: [],
      texts: async ({ query }) => {
        seen.push(query ?? "")
        return query ? { ...summary, matches: [{ at: "2026-11-02", dir: "in", t: "the band set list is locked" }] } : summary
      },
      model: {
        ladder: ["m"],
        call: async ({ user }) => {
          if (!seen.length || seen.at(-1) === "") return { thought: "Need the band lines.", tool: "text_search", query: "band", answer: "", cites: [] }
          expect(user).toContain("Match")
          expect(user).toContain("set list is locked")
          return { thought: "The count is 4 and the words are the band.", answer: "Ada Lovelace texted you 4 times in the last year. You usually text about the band and rehearsal.", cites: ["M1", "M2"] }
        },
      },
    })
    expect(seen).toEqual(["", "band"])
    expect(line.by).toBe("model")
    expect(line.text).toContain("4 times")
    expect(line.text).toContain("band")
    expect(line.thought).toContain("text_search")
    expect(line.sources?.some((s) => s.label.startsWith("Match"))).toBe(true)
  })

  it("says the texts are not connected when the person has no number", async () => {
    let called = false
    const line = await askItemExpert({
      item: { ...ada, attributes: {}, personProfile: undefined },
      thread: [],
      said: SAID,
      facts: [],
      model: { call: null, ladder: [] },
      texts: async () => {
        called = true
        return summary
      },
    })
    expect(called).toBe(false)
    expect(line.text).toContain("No phone number or email is saved")
  })

  it("does not open the text tools for a book", async () => {
    const book = { ...ada, type: "task", title: "Cybernetics", attributes: {} } as unknown as Task
    const line = await askItemExpert({ item: book, thread: [], said: SAID, facts: [], model: { call: null, ladder: [] }, texts: summary })
    expect(line.sources).toBeUndefined()
    expect(line.text).not.toContain("texted you")
  })

  it("offers the text question when a phone number is on the item", () => {
    const facts = textFacts("Ada Lovelace", summary)
    facts.unshift({ id: "A1", section: "Attributes", label: "Phone Number", text: "+1 (555) 123-0001" })
    expect(starterQuestions(facts)).toContain("How many times have they texted me in the last year, and what do we usually text about?")
  })
})
