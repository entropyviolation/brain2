import { describe, expect, it } from "vitest"
import { scoreTurn, turnTimes } from "./convo"
import { carryConvoProposals, confirmConvos, convoProblems, convoSection, type LoopConvoDraft } from "./loop"
import { convoDrafts, leanOf } from "./new-lines"
import type { Observed } from "./score"

const obs = (o: Partial<Observed>): Observed => ({ text: "", status: "ok", cards: [], writes: [], ms: 1, ...o })

describe("conversation turns", () => {
  it("times turns from the start, relative or absolute", () => {
    const t = turnTimes({ start: "2026-12-04T20:57:00Z", turns: [{ text: "a" }, { text: "b", at: "+17m" }, { text: "c" }, { text: "d", at: "2026-12-05T00:10:00Z" }] })
    expect(t.map((d) => d.toISOString().slice(11, 16))).toEqual(["20:57", "21:14", "21:15", "00:10"])
  })

  it("checks route, reply words, status and the store change", () => {
    const { checks } = scoreTurn({ route: "!^CORRECT", replyHas: ["⌘J"], replyNot: ["reads as a fix"], status: "ok", writes: ["none"] }, obs({ route: "KEYS · bim", text: "⌘J opens BIM", diff: {} }))
    expect(checks.every((c) => c.ok)).toBe(true)
    const bad = scoreTurn({ route: "^KEYS", replyHas: ["⌘J"] }, obs({ route: "HEARD", text: "I can't reach the phone" }))
    expect(bad.checks.map((c) => c.ok)).toEqual([false, false])
    expect(scoreTurn(undefined, obs({})).checks).toEqual([])
  })
})

describe("conversation drafts from real chats", () => {
  const at = (m: number) => Date.UTC(2026, 11, 4, 21, m)
  const msgs = [
    { chat: "c", i: 1, at: at(0), role: "you" as const, text: "add eggs to the grocery list" },
    { chat: "c", i: 2, at: at(0), role: "bim" as const, text: "Added eggs." },
    { chat: "c", i: 3, at: at(1), role: "you" as const, text: "also butter" },
    { chat: "c", i: 4, at: at(1), role: "bim" as const, text: "Logged: also butter" },
    { chat: "c", i: 5, at: at(2), role: "you" as const, text: "undo" },
    { chat: "c", i: 6, at: at(2), role: "bim" as const, text: "Undid it." },
    { chat: "c", i: 7, at: at(50), role: "you" as const, text: "went for a walk" },
  ]

  it("knows a line that leans on the one before", () => {
    expect(leanOf("also butter")).toBe("follow-on")
    expect(leanOf("2")).toBe("answer-question")
    expect(leanOf("brain2 :")).toBe("prefix-merge")
    expect(leanOf("no that was yesterday")).toBe("correction")
    expect(leanOf("went for a walk")).toBeNull()
  })

  it("cuts one conversation per run of leaning lines, with the turns before and BIM's replies", () => {
    const d = convoDrafts(msgs, { since: 0, source: "s", user: "7" })
    expect(d).toHaveLength(1)
    expect(d[0]!.turns.map((t) => t.text)).toEqual(["add eggs to the grocery list", "also butter", "undo"])
    expect(d[0]!.turns[1]!.was).toBe("Logged: also butter")
    expect(d[0]!.tags).toEqual(["follow-on", "undo"])
    expect(d[0]!.user).toBe("7")
  })

  it("confirms only proposed conversations, and refuses a mismatch", () => {
    const [draft] = carryConvoProposals(convoDrafts(msgs, { since: 0, source: "s" }), []) as LoopConvoDraft[]
    expect(convoProblems(draft!)).toEqual(["No expectations proposed yet."])
    const short = { ...draft!, proposed: { turns: [null] } }
    expect(convoProblems(short)[0]).toContain("1 turn expectations for 3 turns")
    const good = { ...draft!, proposed: { turns: [null, { writes: ["lists +1 grocery 'butter'"] }, { writes: ["lists -1 grocery"] }] } }
    const { convos, refused } = confirmConvos([good, short], "all", "now")
    expect(convos).toHaveLength(1)
    expect(convos[0]!.turns[1]!.expect).toEqual({ writes: ["lists +1 grocery 'butter'"] })
    expect(convos[0]!.turns[0]!.expect).toBeUndefined()
    expect(refused).toHaveLength(1)
    expect(convoSection([good], "drafts/2026-12-05-convos.jsonl", 0)).toContain("--confirm-convos all --drafts 2026-12-05")
  })
})
