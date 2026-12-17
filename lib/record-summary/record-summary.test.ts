import { describe, expect, it } from "vitest"
import type { ItemRecord } from "@/lib/types"
import { packRecord } from "./pack"
import { readSummaryAsk, readsAsRecordEdit } from "./read"

const item = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, stage: "inbox", ...extra }) as unknown as ItemRecord

describe("readSummaryAsk", () => {
  it("names the record, including a graph lead, and leaves a list summary alone", () => {
    expect(readSummaryAsk("Summarize Ada Lovelace from the graph.")).toEqual({ name: "Ada Lovelace" })
    expect(readSummaryAsk("tell me everything you know about Life 3.0.")).toEqual({ name: "Life 3.0" })
    expect(readSummaryAsk("summarize my cooking ideas list")).toBeNull()
    expect(readSummaryAsk("pull up Ada Lovelace")).toBeNull()
  })
})

describe("readsAsRecordEdit", () => {
  it("keeps a statement and drops a question, a thanks, and a command", () => {
    expect(readsAsRecordEdit("She lives at 245 Wallaby Way.")).toBe(true)
    expect(readsAsRecordEdit("when did I last see her?")).toBe(false)
    expect(readsAsRecordEdit("thanks")).toBe(false)
    expect(readsAsRecordEdit("log: saw her tuesday")).toBe(false)
  })
})

describe("packRecord", () => {
  it("keeps the note and the link, and says them in sentences", () => {
    const ada = item("a", "Ada Lovelace", {
      type: "person",
      personProfile: { relation: "friend" },
      noteLog: [{ id: "n", date: "2026-12-14", text: "Ada is writing a paper on the analytical engine." }],
    })
    const note = item("b", "Engine paper", { links: [{ targetId: "a", relation: "mentioned" }], notes: "Ada Lovelace sent the draft." })
    const packed = packRecord({ item: ada, items: [ada, note] })
    expect(packed.dossier).toContain("analytical engine")
    expect(packed.dossier.toLowerCase()).toContain("engine paper")
    expect(packed.fallback).toContain("Ada Lovelace")
    expect(packed.fallback).not.toMatch(/^■/)
    expect(packed.fallback).toContain("analytical engine")
  })
})
