import { describe, expect, it } from "vitest"
import { flagTurns, healthSummary, routeMs, turnsOf } from "./flags.mjs"

const T0 = Date.parse("2026-12-01T10:00:00Z")
const at = (min: number) => new Date(T0 + min * 60_000).toISOString()
let n = 0
const you = (min: number, text: string) => ({ id: `l${++n}`, at: at(min), who: "you", text })
const bim = (min: number, text: string, extra: Record<string, unknown> = {}) => ({ id: `l${++n}`, at: at(min), who: "bim", text, status: "ok", ...extra })
const hubOf = (...lines: Record<string, unknown>[]) => ({
  version: 1,
  seq: 1,
  convos: { c1: { id: "c1", title: "Test chat", origin: "iphone", lines: Object.fromEntries(lines.map((l) => [l.id, l])) } },
})

describe("bim-health flags", () => {
  it("reads the longest stage time from a route chip", () => {
    expect(routeMs("ASK · q2.5 14b · q2.5 3b · 20.3s")).toBe(20300)
    expect(routeMs("CHAT · code")).toBe(0)
  })

  it("a welcome before the first line is not a turn", () => {
    expect(turnsOf(hubOf(bim(0, "Hi. I'm BIM."), you(1, "milk"), bim(1, "Added milk.")))).toHaveLength(1)
  })

  it("leaves a good turn alone", () => {
    expect(flagTurns(hubOf(you(0, "buy oat milk"), bim(0, "Added oat milk to Grocery.", { route: "LIST · code · 0.4s" })))).toEqual([])
  })

  it("flags what BIM did wrong", () => {
    const hub = hubOf(
      you(0, "how much did Ada Lovelace lend me"),
      bim(0, "I don't know from what I can see.", { route: "ASK · q2.5 14b · 25.0s" }),
      you(10, "remind me of the thing"),
      bim(10, "The model did not finish in time.", { status: "error" }),
      you(20, "what did Carl Jung say"),
      bim(20, "I can't reach the local models (Ollama on the Mac), so I can't look that up right now.", { status: "ignored" }),
      you(30, "nope it was tuesday"),
      bim(30, "Logged: nope it was tuesday · 10:30 AM", { route: "CORRECT · q2.5 3b · 3.3s", kind: "event-log" }),
    )
    const byText = Object.fromEntries(flagTurns(hub, { now: T0 + 3600_000 }).map((f) => [f.text, f.reasons]))
    expect(byText["how much did Ada Lovelace lend me"]).toEqual(["dont-know", "slow"])
    expect(byText["remind me of the thing"]).toEqual(["error"])
    expect(byText["what did Carl Jung say"]).toEqual(["no-model", "corrected"])
    expect(byText["nope it was tuesday"]).toEqual(["fell-to-log"])
  })

  it("flags what the person did next: undo, correction, the same line again", () => {
    const hub = hubOf(
      you(0, "ate a bagel at 9"),
      bim(0, "On the Food book: 2 entries."),
      you(1, "undo"),
      bim(1, "Undone: 2 food entries."),
      you(5, "log a walk with Marilyn Monroe"),
      bim(5, "Logged: walk."),
      you(7, "log a walk with Marilyn Monroe"),
      bim(7, "Logged: walk with Marilyn Monroe."),
    )
    const byText = new Map(flagTurns(hub, { now: T0 + 3600_000 }).map((f) => [`${f.text}@${f.at}`, f.reasons]))
    expect(byText.get(`ate a bagel at 9@${at(0)}`)).toEqual(["undone"])
    expect(byText.get(`log a walk with Marilyn Monroe@${at(5)}`)).toEqual(["resent"])
  })

  it("a line with no reply counts after a grace, and not inside a burst", () => {
    const burst = hubOf(you(0, "first half"), you(0.2, "second half"), bim(0.3, "Got both."))
    expect(flagTurns(burst, { now: T0 + 3600_000 })).toEqual([])
    const lost = hubOf(you(0, "anyone there"))
    expect(flagTurns(lost, { now: T0 + 60_000 })).toEqual([])
    expect(flagTurns(lost, { now: T0 + 3600_000 })[0]?.reasons).toEqual(["no-reply"])
  })

  it("pairs a late reply with the line it answers, not the line before it", () => {
    const slow = you(0, "ate a bagel and soup")
    const hub = hubOf(slow, you(1, "feeling good"), bim(1, "Logged: feeling good.", { replyTo: "" }), bim(2, "On the Food book: 2 entries.", { replyTo: slow.id }))
    const turns = turnsOf(hub)
    expect(turns[0]!.replies.map((r) => r.text)).toEqual(["On the Food book: 2 entries."])
    expect(turns[1]!.replies.map((r) => r.text)).toEqual(["Logged: feeling good."])
  })

  it("sums one user's health", () => {
    const hub = hubOf(you(0, "a"), bim(0, "x", { status: "error" }), you(5, "b"), bim(5, "ok"))
    expect(healthSummary(hub, { now: T0 + 3600_000 })).toMatchObject({ chats: 1, turns: 2, flagged: 1, personSignals: 0, byReason: { error: 1 } })
  })
})
