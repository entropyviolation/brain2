/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest"
import { buildSheet, checkReply, docAskPrompt, docBlocks, docFacts, docSheet, scriptAnswer, type DocAskLine } from "./ask"
import { askKind, stem, terms } from "./find"
import { askDoc, loadDocThread, saveDocThread } from "./run"

const PAGE = [
  "<h1>Engine notes</h1>",
  "<p>Ada Lovelace wrote the first program for the Analytical Engine.</p>",
  "<h2>Open questions</h2>",
  "<ul><li>Could the engine compose music?</li><li><p>Who funds the build?</p></li></ul>",
  "<table><tbody><tr><td>cost</td><td>high</td></tr></tbody></table>",
].join("")

describe("docFacts", () => {
  it("numbers the leaf blocks in page order, with their heading", () => {
    const facts = docFacts(PAGE)
    expect(facts.map((f) => f.id)).toEqual(["P1", "P2", "P3", "P4", "P5", "P6"])
    expect(facts[1]).toMatchObject({ heading: "Engine notes", isHeading: false })
    expect(facts[3]).toMatchObject({ text: "Could the engine compose music?", heading: "Open questions" })
    // A list item that holds a paragraph counts once, as the paragraph.
    expect(facts[4].text).toBe("Who funds the build?")
    expect(facts[5].text).toBe("cost | high")
  })

  it("names the same blocks in the live page", () => {
    const el = document.createElement("div")
    el.innerHTML = PAGE
    expect(docBlocks(el)[3].textContent).toBe("Could the engine compose music?")
  })
})

describe("docSheet", () => {
  it("sends the whole page when it fits", () => {
    expect(docSheet(docFacts(PAGE), 9000, "music")).not.toMatch(/left out/)
  })

  it("keeps headings and the paragraphs that fit the question when it does not", () => {
    const long = `<h1>Head</h1>${Array.from({ length: 60 }, (_, i) => `<p>filler line ${i} about nothing much at all here</p>`).join("")}<p>Carl Jung wrote about the shadow.</p>`
    const sheet = docSheet(docFacts(long), 600, "what about the shadow")
    expect(sheet).toMatch(/\[P1\] \(heading\) Head/)
    expect(sheet).toMatch(/shadow/)
    expect(sheet).toMatch(/paragraphs left out for space/)
  })
})

// A long fiction page: 40 chapters of filler, a few real passages.
const BOOK = Array.from({ length: 40 }, (_, c) =>
  [
    `<h2>Chapter ${c + 1}</h2>`,
    `<p>Chapter ${c + 1} opens on the engine room, where the structure of the day is set.</p>`,
    ...Array.from({ length: 30 }, (_, i) => `<p>Note ${c}-${i}: the structure of the structure is structure again, more structure, structure.</p>`),
    c === 22 ? "<p>Carl Jung held that meaning comes in levels: a symbol holds a hierarchy of meanings, each built on the one below.</p>" : "",
    c === 22 ? "<p>He drew the levels as nested rooms, the lowest one shared by everyone.</p>" : "",
  ].join(""),
).join("")

const said = (text: string): DocAskLine => ({ who: "you", text, at: "2026-12-03T00:00:00Z" })
const answered = (text: string, cites: string[]): DocAskLine => ({ who: "bimby", text, cites, at: "2026-12-03T00:00:01Z" })

describe("finding paragraphs", () => {
  it("stems word families together", () => {
    expect(stem("hierarchical")).toBe(stem("hierarchy"))
    expect(stem("hierarchies")).toBe(stem("hierarchy"))
    expect(stem("structures")).toBe(stem("structure"))
    expect(terms("Explain further, please.")).toEqual([])
  })

  it("tells a sum-up, a follow-up and a question apart", () => {
    const before = [said("meaning in levels"), answered("Meaning is layered.", ["P10"])]
    expect(askKind("Sum this up in a few lines.", [])).toBe("sum")
    expect(askKind("explain further", before)).toBe("more")
    expect(askKind("why?", before)).toBe("more")
    expect(askKind("explain further", [])).toBe("ask")
    expect(askKind("the hierarchical structure of meaning in language.", before)).toBe("ask")
  })

  it("finds a rare passage over long repetitive ones, with its neighbors and heading", () => {
    const facts = docFacts(BOOK)
    const sheet = buildSheet(facts, 3000, "the hierarchical structure of meaning in language.")
    expect(sheet.text).toMatch(/Carl Jung held that meaning comes in levels/)
    expect(sheet.text).toMatch(/nested rooms/)
    expect(sheet.text).toMatch(/\(heading\) Chapter 23/)
    expect(sheet.read).toMatch(/Searched/)
  })

  it("reads around the last answer's paragraphs on a follow-up", () => {
    const facts = docFacts(BOOK)
    const jung = facts.find((f) => f.text.startsWith("Carl Jung"))!
    const thread = [said("hierarchy of meaning"), answered("Meaning is layered.", [jung.id])]
    const p = docAskPrompt("Book", facts, thread, "explain further")
    expect(p.kind).toBe("more")
    expect(p.user).toMatch(/nested rooms/)
    expect(p.user).toMatch(/Go deeper/)
    expect(p.read).toMatch(new RegExp(`read around ${jung.id}`))
  })

  it("skims the whole page for a sum-up, first chapter to last", () => {
    const facts = docFacts(BOOK)
    const sheet = buildSheet(facts, 6000, "Sum this up", { kind: "sum" })
    expect(sheet.text).toMatch(/Chapter 1\b/)
    expect(sheet.text).toMatch(/Chapter 40/)
    expect(sheet.text).toMatch(/Chapter 40 opens on the engine room/)
    expect(sheet.text.length).toBeLessThan(6600)
    expect(sheet.read).toMatch(/Skimmed the whole page/)
  })

  it("code answer on a follow-up searches with the last question", () => {
    const facts = docFacts(BOOK)
    const r = scriptAnswer(facts, "explain further", [said("hierarchy of meaning"), answered("x", [])])
    expect(r.answer).toMatch(/Carl Jung/)
  })
})

describe("replies", () => {
  it("keeps ids out of the answer text", () => {
    const r = checkReply({ answer: "Ada wrote it (P2).", cites: ["P2"], thought: "" }, docFacts(PAGE))
    expect(r.ok && r.value.answer).toBe("Ada wrote it.")
  })

  it("drops cite ids the page does not have", () => {
    const r = checkReply({ answer: "Yes.", cites: ["p2", "P99"], thought: "" }, docFacts(PAGE))
    expect(r.ok && r.value.cites).toEqual(["P2"])
  })

  it("code answer reads back the paragraphs that share words", () => {
    const r = scriptAnswer(docFacts(PAGE), "who wrote the first program?")
    expect(r.cites).toContain("P2")
  })

  it("prompt names the document and carries the question", () => {
    const p = docAskPrompt("Engine notes", docFacts(PAGE), [], "Sum it up")
    expect(p.system).toMatch(/Engine notes/)
    expect(p.user).toMatch(/Person: Sum it up$/)
  })
})

describe("askDoc", () => {
  it("answers from the model with checked cites", async () => {
    const call = vi.fn(async () => ({ answer: "Ada Lovelace wrote it.", cites: ["P2"], thought: "P2 says so." }))
    const line = await askDoc({ title: "Engine notes", html: PAGE, thread: [], said: "Who wrote the program?", model: { call, ladder: ["m"] } })
    expect(line).toMatchObject({ who: "bimby", by: "model", model: "m", cites: ["P2"] })
  })

  it("never shows a secret page to the model", async () => {
    const call = vi.fn()
    const line = await askDoc({ title: "x", html: PAGE, thread: [], said: "music", secret: true, model: { call, ladder: ["m"] } })
    expect(call).not.toHaveBeenCalled()
    expect(line.by).toBe("code")
  })

  it("falls back to code when the model fails", async () => {
    const call = vi.fn(async () => {
      throw new Error("down")
    })
    const line = await askDoc({ title: "x", html: PAGE, thread: [], said: "music", model: { call, ladder: ["m"] } })
    expect(line.by).toBe("code")
    expect(line.thought).toMatch(/m: down/)
  })
})

describe("threads", () => {
  it("keeps a thread per document", () => {
    saveDocThread("doc-1", [{ who: "you", text: "hi", at: "2026-12-03T00:00:00Z" }])
    expect(loadDocThread("doc-1")).toHaveLength(1)
    expect(loadDocThread("doc-2")).toHaveLength(0)
    saveDocThread("doc-1", [])
    expect(loadDocThread("doc-1")).toHaveLength(0)
  })
})
