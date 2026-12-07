/**
 * lib/ingest/apply-now.test.ts — `now doing | just did | about to do` capture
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
import { ACTIVITY_SCOPE_ID } from "@/lib/operation-work-session"
import { usePlannedActionStore } from "@/lib/planned-action-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { applyNowCapture, splitNowCapture } from "./apply-now"

const NOW = new Date(2026, 9, 14, 10, 0, 0)
const entries = () => useTimeTrackingStore.getState().entries
const actions = () => usePlannedActionStore.getState().actions

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
})

describe("splitNowCapture", () => {
  it("one segment is doing-now, prose kept", () => {
    expect(splitNowCapture("putting laundry away, then a call")).toEqual({
      doing: "putting laundry away, then a call",
      did: "",
      next: "",
    })
  })

  it("three segments, trimmed", () => {
    expect(splitNowCapture("  a | b |  c ")).toEqual({ doing: "a", did: "b", next: "c" })
  })

  it("empty segments do not shift the others", () => {
    expect(splitNowCapture(" | walked | ")).toEqual({ doing: "", did: "walked", next: "" })
    expect(splitNowCapture("||plan")).toEqual({ doing: "", did: "", next: "plan" })
  })

  it("extra bars after the third join into next, empty ones dropped", () => {
    expect(splitNowCapture("a|b|c||d")).toEqual({ doing: "a", did: "b", next: "c | d" })
  })

  it("empty input is all blank", () => {
    expect(splitNowCapture("")).toEqual({ doing: "", did: "", next: "" })
  })
})

describe("applyNowCapture", () => {
  it("writes all three lanes", () => {
    const r = applyNowCapture("putting laundry away | walked | outfit store", NOW)
    expect(r.status).toBe("ok")
    if (r.status !== "ok") return
    expect(r.kind).toBe("now-capture")
    expect(r.reply).toBe("Now: putting laundry away\nJust did: walked\nAbout to: outfit store (30m)")
    expect(r.summary).toBe("Now: putting laundry away")
    expect(r.itemIds).toHaveLength(2)

    const painted = entries().find((e) => e.scopeId === ACTIVITY_SCOPE_ID && e.kind !== "instant")
    expect(painted).toMatchObject({ date: "2026-10-14", startMin: 600 })
    const pen = useTimeTrackingStore
      .getState()
      .scopes.find((s) => s.id === ACTIVITY_SCOPE_ID)
      ?.pens.find((p) => p.id === painted?.penId)
    expect(pen?.name).toBe("putting laundry away")

    const instant = entries().find((e) => e.kind === "instant")
    expect(instant).toMatchObject({ title: "walked", startMin: 600, date: "2026-10-14" })
    expect(r.itemIds).toContain(instant!.id)

    expect(actions()).toHaveLength(1)
    expect(actions()[0]).toMatchObject({ date: "2026-10-14", startTime: "10:00", endTime: "10:30", title: "outfit store" })
    const planTask = useTaskStore.getState().tasks.find((t) => t.title === "outfit store")
    expect(r.itemIds).toContain(planTask!.id)
  })

  it("doing only: one reply line, no item ids", () => {
    const r = applyNowCapture("reading", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Now: reading")
    expect(r.itemIds).toBeUndefined()
    expect(actions()).toHaveLength(0)
    expect(entries().some((e) => e.kind === "instant")).toBe(false)
  })

  it("just-did only leads the summary", () => {
    const r = applyNowCapture(" | stretched", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Just did: stretched")
    expect(r.summary).toBe("Just did: stretched")
    expect(r.itemIds).toHaveLength(1)
  })

  it("about-to only plans 30 minutes from now", () => {
    const r = applyNowCapture("||call Ada Lovelace", new Date(2026, 9, 14, 23, 45))
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("About to: call Ada Lovelace (30m)")
    expect(actions()[0]).toMatchObject({ startTime: "23:45", title: "call Ada Lovelace" })
  })

  it("a pen name matching an existing pen reuses it", () => {
    const before = useTimeTrackingStore.getState().scopes.find((s) => s.id === ACTIVITY_SCOPE_ID)!.pens
    const existing = before[0]!
    applyNowCapture(existing.name.toUpperCase(), NOW)
    const after = useTimeTrackingStore.getState().scopes.find((s) => s.id === ACTIVITY_SCOPE_ID)!.pens
    expect(after).toHaveLength(before.length)
    expect(entries().find((e) => e.kind !== "instant")?.penId).toBe(existing.id)
  })

  it("says (not painted) when there is no Activity scope", () => {
    useTimeTrackingStore.setState({
      scopes: useTimeTrackingStore.getState().scopes.filter((s) => s.id !== ACTIVITY_SCOPE_ID),
    })
    const r = applyNowCapture("reading", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Now (not painted): reading")
  })

  it("empty, whitespace, and bare bars reply with the template", () => {
    for (const raw of ["", "   ", "| |", "||||"]) {
      const r = applyNowCapture(raw, NOW)
      if (r.status !== "ok") throw new Error("expected ok")
      expect(r.summary).toBe("Now capture template")
      expect(r.reply.split("\n")[0]).toBe("Now capture: doing | just did | about to do")
    }
    expect(entries().filter((e) => e.kind === "instant")).toHaveLength(0)
  })

  it("template with nothing logged shows dashes", () => {
    const r = applyNowCapture("", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toContain("Doing: —")
    expect(r.reply).toContain("Last: —")
    expect(r.reply).toContain("Next: —")
  })

  it("template reads back doing, last instant, and next plan", () => {
    applyNowCapture("reading | walked | outfit store", NOW)
    const r = applyNowCapture("", NOW)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toContain("Doing: reading")
    expect(r.reply).toContain("Last: walked")
    expect(r.reply).toContain("Next: outfit store")
  })

  it("template Last is the latest instant by date then minute", () => {
    applyNowCapture(" | early", new Date(2026, 9, 14, 8, 0))
    applyNowCapture(" | late", new Date(2026, 9, 14, 21, 0))
    applyNowCapture(" | day before", new Date(2026, 9, 13, 23, 59))
    const r = applyNowCapture("", NOW)
    if (r.status === "ok") expect(r.reply).toContain("Last: late")
  })

  it("template Next falls back to the first plan of the day when all are past", () => {
    applyNowCapture("||morning plan", new Date(2026, 9, 14, 7, 0))
    const r = applyNowCapture("", new Date(2026, 9, 14, 20, 0))
    if (r.status === "ok") expect(r.reply).toContain("Next: morning plan")
  })

  it("template Next ignores another day's plans", () => {
    applyNowCapture("||tomorrow thing", new Date(2026, 9, 15, 9, 0))
    const r = applyNowCapture("", NOW)
    if (r.status === "ok") expect(r.reply).toContain("Next: —")
  })
})
