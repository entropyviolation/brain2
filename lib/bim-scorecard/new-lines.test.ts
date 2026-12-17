import { describe, expect, it } from "vitest"
import { fromSyncedChats } from "@/lib/verdict-replay/transcript"
import { flaggedFirst, newLines, pairReplies, type DraftLine } from "./new-lines"

const d = (text: string, ts: string, flags?: string[]): DraftLine => ({ text, ts, source: "t", chat: "c", reply: "", expectedLane: "", expectedAction: "", labelConfidence: 0, ...(flags ? { flags } : {}) })

describe("flaggedFirst", () => {
  it("puts what the person told us first, then other flags, then the rest, each by time", () => {
    const out = flaggedFirst([d("plain", "2026-12-01T09:00:00Z"), d("slow one", "2026-12-01T08:00:00Z", ["slow"]), d("undone later", "2026-12-01T11:00:00Z", ["undone"]), d("resent", "2026-12-01T10:00:00Z", ["resent", "slow"])])
    expect(out.map((x) => x.text)).toEqual(["resent", "undone later", "slow one", "plain"])
  })
})

describe("replies follow replyTo", () => {
  const sync = {
    convos: {
      c1: {
        id: "c1",
        title: "Test",
        lines: {
          a: { id: "a", at: "2026-12-10T10:00:00Z", who: "you", text: "what time is it" },
          b: { id: "b", at: "2026-12-10T10:00:05Z", who: "you", text: "add oat milk to the grocery list" },
          c: { id: "c", at: "2026-12-10T10:00:06Z", who: "bim", text: "Added oat milk.", replyTo: "b" },
          d: { id: "d", at: "2026-12-10T10:00:40Z", who: "bim", text: "It's 10:00.", replyTo: "a" },
          e: { id: "e", at: "2026-12-10T10:01:00Z", who: "bim", text: "Check-in: how is it going?" },
        },
      },
    },
  }
  const msgs = fromSyncedChats(sync)

  it("carries the line id and replyTo from the synced chats", () => {
    expect(msgs.find((m) => m.text === "It's 10:00.")).toMatchObject({ id: "d", replyTo: "a" })
  })

  it("gives a late reply to the line it names, and a reply that names none to the line before", () => {
    const paired = pairReplies(msgs)
    const of = (t: string) => paired.get(msgs.find((m) => m.text === t)!)!.map((r) => r.text)
    expect(of("what time is it")).toEqual(["It's 10:00."])
    expect(of("add oat milk to the grocery list")).toEqual(["Added oat milk.", "Check-in: how is it going?"])
  })

  it("puts the paired reply on each draft", () => {
    const drafts = newLines(msgs, { since: 0, known: [], source: "test" })
    expect(drafts.find((d) => d.text === "what time is it")?.reply).toBe("It's 10:00.")
    expect(drafts.find((d) => d.text === "add oat milk to the grocery list")?.context?.map((c) => c.text)).toEqual(["what time is it"])
  })

  it("keeps the old order rule for a transcript with no ids", () => {
    const plain = msgs.map(({ id: _id, replyTo: _r, ...m }) => m)
    const drafts = newLines(plain, { since: 0, known: [], source: "test" })
    expect(drafts.find((d) => d.text === "what time is it")?.reply).toBe("(no reply)")
  })
})
