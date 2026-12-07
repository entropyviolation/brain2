/**
 * lib/ingest/apply-activity-span.test.ts — currently / stopped / switched to
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const mem = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { applyCurrently, applyStoppedActivity, applySwitchedTo, ensureActivityPen, sharesWord } from "./apply-activity-span"

const at = (h: number, m = 0) => new Date(2026, 9, 14, h, m, 0)
const entries = () => useTimeTrackingStore.getState().entries
const spans = () => entries().filter((e) => e.scopeId === "activity" && e.kind !== "instant")
const activityPens = () => useTimeTrackingStore.getState().scopes.find((s) => s.id === "activity")!.pens

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
})

describe("sharesWord", () => {
  it("matches one 4+ letter word after stemming", () => {
    expect(sharesWord("unfollow spree", "unfollow 50")).toBe(true)
    expect(sharesWord("cooking dinner", "cooked")).toBe(true)
    expect(sharesWord("reads", "reading")).toBe(true)
  })

  it("short words and no overlap do not match", () => {
    expect(sharesWord("go to gym", "gym go")).toBe(false)
    expect(sharesWord("deep work", "cooking")).toBe(false)
    expect(sharesWord("", "")).toBe(false)
  })

  it("splits on non-letters, unicode letters included", () => {
    expect(sharesWord("café-crème", "crème brûlée")).toBe(true)
  })
})

describe("ensureActivityPen", () => {
  it("reuses a pen by name, case and spaces ignored", () => {
    const work = activityPens().find((p) => p.name === "Work")!
    expect(ensureActivityPen("  WORK ")).toBe(work.id)
    expect(activityPens()).toHaveLength(6)
  })

  it("creates a new pen trimmed", () => {
    const id = ensureActivityPen("  deep work ")
    expect(activityPens().find((p) => p.id === id)?.name).toBe("deep work")
  })

  it("creates the Activity scope when missing", () => {
    useTimeTrackingStore.setState({ scopes: useTimeTrackingStore.getState().scopes.filter((s) => s.id !== "activity") })
    const id = ensureActivityPen("deep work")
    expect(id).toBeTruthy()
  })
})

describe("applyCurrently", () => {
  it("empty is an error", () => {
    expect(applyCurrently("  ", at(10))).toMatchObject({ status: "error", kind: "currently" })
  })

  it("opens a span from now to the end of the day, stamped from text", () => {
    const r = applyCurrently("deep work", at(10))
    expect(r).toMatchObject({ status: "ok", kind: "currently", reply: "Currently: deep work", summary: "Currently → deep work" })
    expect(spans()).toHaveLength(1)
    expect(spans()[0]).toMatchObject({ date: "2026-10-14", startMin: 600, endMin: 1440, title: "deep work" })
    expect(spans()[0]!.generatedBy).toEqual({ kind: "text", id: "2026-10-14" })
    expect(spans()[0]!.notes).toContain("from text pipeline")
  })

  it("a midnight start opens at minute 0", () => {
    applyCurrently("reading", at(0))
    expect(spans()[0]).toMatchObject({ startMin: 0, endMin: 1440 })
  })
})

describe("applyStoppedActivity", () => {
  it("nothing open is an error with an example", () => {
    expect(applyStoppedActivity("", at(10))).toMatchObject({
      status: "error",
      reply: "Nothing open to stop. Example: stopped deep work",
    })
  })

  it("a named query with nothing open names it", () => {
    expect(applyStoppedActivity("cooking", at(10))).toMatchObject({ status: "error", reply: "No open “cooking” activity to stop." })
  })

  it("stops the open span at now", () => {
    applyCurrently("deep work", at(10))
    const r = applyStoppedActivity("", at(12))
    expect(r).toMatchObject({ status: "ok", reply: "Stopped: deep work" })
    expect(spans()[0]).toMatchObject({ startMin: 600, endMin: 720 })
  })

  it("stopping again finds nothing", () => {
    applyCurrently("deep work", at(10))
    applyStoppedActivity("", at(12))
    expect(applyStoppedActivity("", at(12, 5)).status).toBe("error")
  })

  it("stopping in the same minute keeps at least one minute", () => {
    applyCurrently("deep work", at(10))
    applyStoppedActivity("", at(10))
    expect(spans()[0]).toMatchObject({ startMin: 600, endMin: 601 })
  })

  it("matches the query by substring and by a shared word", () => {
    applyCurrently("unfollow spree", at(10))
    expect(applyStoppedActivity("unfollowing 50", at(11))).toMatchObject({ status: "ok", reply: "Stopped: unfollow spree" })
  })

  it("a query that matches no open span is an error and stops nothing", () => {
    applyCurrently("deep work", at(10))
    expect(applyStoppedActivity("cooking", at(11)).status).toBe("error")
    expect(spans()[0]!.endMin).toBe(1440)
  })

  it("a span opened another day is not open today", () => {
    applyCurrently("deep work", new Date(2026, 9, 13, 22, 0))
    expect(applyStoppedActivity("", at(1)).status).toBe("error")
  })

  it("does not double the text-pipeline note", () => {
    applyCurrently("deep work", at(10))
    applyStoppedActivity("", at(11))
    const notes = spans()[0]!.notes ?? ""
    expect(notes.match(/from text pipeline/g)).toHaveLength(1)
  })
})

describe("applySwitchedTo", () => {
  it("empty is an error", () => {
    expect(applySwitchedTo("", at(10))).toMatchObject({ status: "error", kind: "switched-to" })
  })

  it("from idle says idle and logs a switch instant", () => {
    const r = applySwitchedTo("cooking", at(10))
    expect(r).toMatchObject({ status: "ok", reply: "Switched: idle → cooking", summary: "Switch → cooking" })
    const instant = entries().find((e) => e.kind === "instant")!
    expect(instant).toMatchObject({ startMin: 600, title: "switch → cooking" })
    expect(instant.generatedBy).toEqual({ kind: "text", id: "2026-10-14" })
    expect(activityPens().some((p) => p.name === "Switch")).toBe(true)
  })

  it("closes the previous span and opens the next", () => {
    applyCurrently("deep work", at(10))
    const r = applySwitchedTo("cooking", at(11))
    expect(r).toMatchObject({ reply: "Switched: deep work → cooking" })
    const byTitle = (t: string) => spans().find((e) => e.title === t)
    expect(byTitle("deep work")).toMatchObject({ startMin: 600, endMin: 660 })
    expect(byTitle("cooking")).toMatchObject({ startMin: 660, endMin: 1440 })
  })

  it("switching twice reuses the Switch pen", () => {
    applySwitchedTo("cooking", at(10))
    applySwitchedTo("reading", at(11))
    expect(activityPens().filter((p) => p.name === "Switch")).toHaveLength(1)
    expect(entries().filter((e) => e.kind === "instant")).toHaveLength(2)
  })
})
