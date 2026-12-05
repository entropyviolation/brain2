/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { buildSheet, docFacts, fitsWhole } from "./ask"
import { digestProgress, digestSheet, digestTree, TOP_NOTES, type DigestNotes } from "./digest"
import { DIGEST_RESUME, loadDigest, runDigest } from "./digest-run"

// A long fiction page: 300 parts of 20 paragraphs, about 60,000 characters each... enough for many digest parts.
const page = (edit = "") =>
  Array.from({ length: 300 }, (_, c) =>
    [
      `<h2>Part ${c + 1}</h2>`,
      ...Array.from({ length: 20 }, (_, i) => `<p>${c === 7 && i === 3 ? edit : ""}Ada Lovelace note ${c}.${i}: the engine turns cards into music, one rule at a time.</p>`),
    ].join(""),
  ).join("")

const fill = (facts: ReturnType<typeof docFacts>): DigestNotes => Object.fromEntries(digestTree(facts).flat().map((n) => [n.key, `Note for ${facts[n.from].id}.`]))

beforeEach(() => localStorage.clear())

describe("digest tree", () => {
  it("cuts a long page into parts and merges them to a short top", () => {
    const facts = docFacts(page())
    expect(fitsWhole(facts)).toBe(false)
    const tree = digestTree(facts)
    expect(tree.length).toBeGreaterThan(1)
    expect(tree[0][0].from).toBe(0)
    expect(tree[0][tree[0].length - 1].to).toBe(facts.length - 1)
    expect(tree[tree.length - 1].length).toBeLessThanOrEqual(TOP_NOTES)
    for (const part of tree[0]) expect(part.text!.length).toBeLessThan(7200)
  })

  it("keeps the notes of the parts an edit did not touch", () => {
    const before = digestTree(docFacts(page())).flat().map((n) => n.key)
    const after = new Set(digestTree(docFacts(page("Carl Jung was here. "))).flat().map((n) => n.key))
    const kept = before.filter((k) => after.has(k)).length
    expect(kept).toBeGreaterThan(before.length - 5)
    expect(kept).toBeLessThan(before.length)
  })

  it("feeds a sum-up once every note is written, skims before", () => {
    const facts = docFacts(page())
    const notes = fill(facts)
    const sheet = digestSheet(facts, notes, 8000)!
    expect(sheet.read).toMatch(/Read the digest/)
    expect(sheet.text).toMatch(/\[P1\] \(P1 to /)
    expect(sheet.text.length).toBeLessThan(8000)
    expect(buildSheet(facts, 8000, "Sum this up", { kind: "sum", digest: notes }).read).toMatch(/Read the digest/)
    const half = Object.fromEntries(Object.entries(notes).slice(0, 5))
    expect(digestSheet(facts, half, 8000)).toBeNull()
    expect(buildSheet(facts, 8000, "Sum this up", { kind: "sum", digest: half }).read).toMatch(/Skimmed.*5 of \d+ notes along/)
  })
})

describe("runDigest", () => {
  it("writes every note, parts first, and keeps them", async () => {
    const facts = docFacts(page())
    const call = vi.fn(async (req: { user: string }) => ({ note: `Sum of ${req.user.slice(0, 20)}` }))
    const r = await runDigest({ docId: "d1", title: "Engine", facts, model: { call, name: "m" } })
    expect(r.end).toBe("ready")
    const total = digestTree(facts).flat().length
    expect(call).toHaveBeenCalledTimes(total)
    expect(digestProgress(digestTree(facts), loadDigest("d1").notes).ready).toBe(true)
    expect(loadDigest("d1").running).toBe(false)
  })

  it("stops on a pause and picks up where it was", async () => {
    const facts = docFacts(page())
    const ctrl = new AbortController()
    let n = 0
    const call = vi.fn(async () => {
      if (++n === 4) ctrl.abort(DIGEST_RESUME)
      return { note: "x" }
    })
    expect((await runDigest({ docId: "d2", title: "E", facts, signal: ctrl.signal, model: { call, name: "m" } })).end).toBe("stopped")
    expect(loadDigest("d2").running).toBe(true)
    const done = Object.keys(loadDigest("d2").notes).length
    expect(done).toBe(4)
    const again = vi.fn(async () => ({ note: "y" }))
    await runDigest({ docId: "d2", title: "E", facts, model: { call: again, name: "m" } })
    expect(again).toHaveBeenCalledTimes(digestTree(facts).flat().length - done)
  })

  it("gives up after three failures in a row, keeping what it wrote", async () => {
    const facts = docFacts(page())
    let n = 0
    const call = vi.fn(async () => {
      if (++n > 2) throw new Error("down")
      return { note: "x" }
    })
    const r = await runDigest({ docId: "d3", title: "E", facts, model: { call, name: "m" } })
    expect(r).toMatchObject({ end: "failed", error: "down" })
    expect(Object.keys(loadDigest("d3").notes)).toHaveLength(2)
  })
})
