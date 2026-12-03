import { describe, expect, it } from "vitest"
import { isFiling, openAskBudget, replyAsks } from "./ask-budget"

const log = { text: "Logged: starting dishes", kind: "event-log" }

describe("one question per turn, granted by the switchboard (Architecture 2)", () => {
  it("grants at most one question per turn", () => {
    const b = openAskBudget(log, "starting dishes")
    expect(b.request("follow-through")).toBe(true)
    expect(b.request("check-in")).toBe(false)
    expect(b.holder).toBe("follow-through")
    expect(b.refused).toEqual([{ lane: "check-in", why: "spent" }])
  })

  it("grants none on a filing: a grocery add, a To Do, a card, a chat answer", () => {
    for (const kind of ["quicklists", "todo-today", "tell", "track", undefined]) {
      const b = openAskBudget({ text: "Added sweet potato to grocery.", kind }, "add to grocery list: sweet potato")
      expect(b.request("follow-through")).toBe(false)
      expect(b.refused[0]?.why).toBe("filing")
    }
    expect(isFiling({ kind: "note" })).toBe(false)
  })

  it("grants none when the reply already asks", () => {
    expect(replyAsks({ text: "Which list?", kind: "event-log" })).toBe(true)
    expect(replyAsks({ text: "Logged.", kind: "event-log", status: "needs_clarify" })).toBe(true)
    expect(replyAsks({ text: "Logged.", kind: "event-log", choices: [{}] })).toBe(true)
    expect(replyAsks({ text: "Did it? Yes.\nLogged.", kind: "event-log" })).toBe(false)
    const b = openAskBudget({ text: "Which one: Marilyn Monroe or Marilyn?", kind: "event-log" }, "what did Marilyn say")
    expect(b.holder).toBe("reply")
    expect(b.request("follow-through")).toBe(false)
  })

  it("grants none on an urgent line", () => {
    const b = openAskBudget({ text: "Logged.", kind: "event-log" }, "it's storming so bad i need to go save the cat")
    expect(b.request("follow-through")).toBe(false)
    expect(b.refused[0]?.why).toBe("urgent")
  })
})
