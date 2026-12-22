import { describe, expect, it } from "vitest"
import { isSmallTalk } from "@/lib/ingest/greeting"
import { talkMore, withoutEcho } from "./more"
import { talkPrompt, terse, wantsMore } from "./talk"

describe("the TALK dial", () => {
  it("cuts hints on log and keeps facts, lists and questions", () => {
    expect(terse("Added to Groceries: miso. Send undo to take it back.")).toBe("Added to Groceries: miso.")
    expect(terse("Added:\n• miso\n• eggs\n\nYour words are kept as a note on each. Send undo to take them all back.")).toBe("Added:\n• miso\n• eggs")
    expect(terse("Got it. Which store?")).toBe("Which store?")
    expect(terse("Noted.")).toBe("Noted.")
  })
  it("tells the chat model how long to talk", () => {
    expect(talkPrompt("balanced")).toBeUndefined()
    expect(talkPrompt("log")!.say).toContain("ask nothing back")
    expect(talkPrompt("chat")!.room).toBeGreaterThan(0)
  })
  it("talks after something told, not after a command, a question or an answer", () => {
    const filed = { text: "Logged.", kind: "log" }
    expect(wantsMore("had a strange dream about the old house again", filed)).toBe(true)
    expect(wantsMore("groc: milk, eggs, bread, butter, jam, rice", filed)).toBe(false)
    expect(wantsMore("what did i do all day last tuesday?", filed)).toBe(false)
    expect(wantsMore("had a strange dream about the old house again", { ...filed, text: "Logged. Which house?" })).toBe(false)
    expect(wantsMore("had a strange dream about the old house again", { ...filed, status: "error" })).toBe(false)
  })
  it("leaves the reply alone when the model fails", async () => {
    expect(await talkMore("x", [], undefined, { model: "m", call: async () => { throw new Error("down") } })).toBeNull()
    expect(await talkMore("x", [], undefined, { model: "m", call: async () => ({ say: "That sounds vivid. Which room was it?" }) })).toBe("That sounds vivid. Which room was it?")
  })
  it("cuts a recap and keeps the reaction and the question", () => {
    expect(withoutEcho("You finished the mural sketch today. That took weeks. What is next for the mural sketch?", ["I finished the mural sketch today"])).toBe("That took weeks. What is next for the mural sketch?")
  })
  it("knows a hello said to BIM from a question about something", () => {
    for (const t of ["hey, how's it going? i'm kind of bored", "how are you", "Hi BIM, how are things?"]) expect(isSmallTalk(t)).toBe(true)
    for (const t of ["how's it going with my habits?", "how are you so sure about that", "had a talk about how are you"]) expect(isSmallTalk(t)).toBe(false)
  })
})
