import { describe, expect, it } from "vitest"
import type { RecallSource } from "./gather"
import { gatherMentions, readMentionAsk } from "./mentions"
import { tryRecall } from "./run"

const NOW = new Date("2026-12-14T20:00:00")
const src = (id: string, text: string, at: string): RecallSource => ({ id, where: "BIM chat", at: new Date(at), text })

describe("readMentionAsk", () => {
  it("reads a topic and a window", () => {
    expect(readMentionAsk("what did I write about the kiln controller this week?", NOW)).toMatchObject({ topic: "kiln controller", words: ["kiln", "controller"], span: "this week", ideas: false })
    expect(readMentionAsk("what have I said about Ada's telescope", NOW)).toMatchObject({ span: null })
  })
  it("reads an ideas-to-try question", () => {
    expect(readMentionAsk("were there any other ideas I was going to try for these cd designs if i had time?", NOW)).toMatchObject({ topic: "cd designs", words: ["cd", "design"], ideas: true })
  })
  it("leaves other lines alone", () => {
    expect(readMentionAsk("what did I write about it?", NOW)).toBeNull()
    expect(readMentionAsk("I wrote about the kiln today", NOW)).toBeNull()
  })
})

describe("gatherMentions", () => {
  const sources = [
    src("1", "Wired the kiln controller to the relay. It holds 900 degrees.", "2026-12-12T10:00:00"),
    src("2", "The kiln controller needs a new thermocouple.", "2026-11-01T10:00:00"),
    src("3", "Maybe try a foil insert for the cd designs if there's extra time. Printed the cd designs.", "2026-12-13T10:00:00"),
  ]
  it("keeps sentences with every topic word, inside the window", () => {
    const ask = readMentionAsk("what did I write about the kiln controller this week?", NOW)!
    const { hits } = gatherMentions(ask, sources)
    expect(hits.map((h) => h.quote)).toEqual(["Wired the kiln controller to the relay."])
  })
  it("puts idea-like sentences first for an ideas question", () => {
    const ask = readMentionAsk("were there any other ideas I was going to try for these cd designs?", NOW)!
    expect(gatherMentions(ask, sources).hits[0]!.quote).toMatch(/^Maybe try a foil insert/)
  })
  it("answers through the recall lane, leaving the question itself out", () => {
    const said = tryRecall("what did I write about the kiln controller?", { tasks: () => [], lists: () => [], chat: () => [{ id: "q", at: NOW.toISOString(), text: "what did I write about the kiln controller?" }, { id: "a", at: "2026-12-12T10:00:00", text: "kiln controller is wired" }] }, NOW)
    expect(said?.route).toMatch(/^RECALL · mentions · 1/)
    expect(said?.text).toContain("kiln controller is wired")
  })
})
