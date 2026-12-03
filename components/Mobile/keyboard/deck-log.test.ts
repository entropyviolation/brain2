// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { DECK_CRASH_LOG_KEY, crumb, deckState, guarded, installDeckLog, leftover, macBody, recentCrumbs } from "@/components/Mobile/keyboard/deck-log"

afterEach(() => localStorage.clear())

const flush = () => new Promise((r) => setTimeout(r, 0))
const crashes = () => JSON.parse(localStorage.getItem(DECK_CRASH_LOG_KEY) || "[]") as Array<Record<string, unknown>>

describe("deck log", () => {
  it("reports a page that ended without unloading, with its crumbs, and never one that unloaded", async () => {
    let stop = installDeckLog()
    deckState(true, "Message BIM")
    crumb("key letter")
    crumb("key letter")
    crumb("key return")
    // The web view dies: no pagehide. The mark is still there for the next start.
    deckState(true, "Message BIM")
    const mark = leftover(localStorage.getItem("m-kb-alive"))
    expect(mark?.deck).toBe(true)
    expect(mark?.crumbs.map((c) => c.what)).toContain("key letter")
    expect(mark?.crumbs.find((c) => c.what === "key letter")?.n).toBe(2)
    const saved = localStorage.getItem("m-kb-alive")
    stop()
    localStorage.setItem("m-kb-alive", saved!)
    stop = installDeckLog()
    await flush()
    const [exit] = crashes()
    expect(exit.kind).toBe("exit")
    expect(exit.deckOpen).toBe(true)
    expect(exit.field).toBe("Message BIM")
    expect((exit.crumbs as string[]).some((c) => c.includes("key letter ×2"))).toBe(true)
    // A clean end leaves no mark.
    window.dispatchEvent(new Event("pagehide"))
    expect(localStorage.getItem("m-kb-alive")).toBeNull()
    stop()
  })

  it("keeps a throwing key from breaking the deck, and notes it", () => {
    const stop = installDeckLog()
    expect(
      guarded("key letter", () => {
        throw new Error("boom")
      }),
    ).toBeUndefined()
    expect(crashes().at(-1)).toMatchObject({ kind: "deck-error", where: "key letter", message: "Error: boom" })
    stop()
  })

  it("hands a close note its last crumbs, folded, and native iOS events land in them", () => {
    const stop = installDeckLog()
    deckState(true, "Message BIM")
    crumb("key letter")
    crumb("key letter")
    window.dispatchEvent(new Event("brain2AppResign"))
    const recent = recentCrumbs(3)
    expect(recent).toHaveLength(3)
    expect(recent[1]).toMatch(/key letter ×2$/)
    expect(recent[2]).toMatch(/app left active$/)
    stop()
  })

  it("fits a long entry under the Mac's cap by dropping old crumbs first", () => {
    const crumbs = Array.from({ length: 40 }, (_, i) => `12:00:00.000 key letter ${"x".repeat(120)} ${i}`)
    const body = macBody({ reason: "left the field", crumbs })
    expect(body.length).toBeLessThan(4000)
    expect(JSON.parse(body).crumbs).toHaveLength(10)
  })
})
