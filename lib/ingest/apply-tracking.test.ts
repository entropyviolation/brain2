/**
 * lib/ingest/apply-tracking.test.ts — location, activity, mood, sleep, start / stop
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
import { useSleepStore } from "@/lib/sleep-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import type { Task } from "@/lib/types"
import {
  applyLocation,
  applyMood,
  applyPenById,
  applySleep,
  applyStart,
  applyStop,
  applyTrack,
  createAndApplyPen,
  spokenAtMatches,
} from "./apply-tracking"

const NOW = new Date(2026, 9, 14, 10, 0, 0)
const KEY = "2026-10-14"
const entries = () => useTimeTrackingStore.getState().entries
const scopeEntries = (scopeId: string) => entries().filter((e) => e.scopeId === scopeId && e.kind !== "instant")
const pens = (scopeId: string) => useTimeTrackingStore.getState().scopes.find((s) => s.id === scopeId)!.pens

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
})

describe("applyLocation", () => {
  it("empty asks where", () => {
    expect(applyLocation(" ", NOW)).toMatchObject({ status: "error", kind: "location" })
  })

  it("a known pen paints from now", () => {
    const r = applyLocation("home", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "location", reply: "Location: Home from 10:00 AM", summary: "Location → Home" })
    expect(scopeEntries("location")[0]).toMatchObject({ date: KEY, penId: "loc-home", startMin: 600 })
  })

  it("an unknown place lists pens and offers to create", () => {
    const r = applyLocation("narnia", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status !== "needs_clarify") return
    expect(r.reply).toBe(
      "Which location for “narnia”?\n1. Home\n2. Work\n3. Outside\n4. Transit\nOr reply new to create “narnia”, or skip.",
    )
    expect(r.pending).toMatchObject({ kind: "location", query: "narnia", createName: "narnia", scopeId: "location", remainder: "" })
    expect(r.pending?.candidates.every((c) => c.score === 0)).toBe(true)
    expect(scopeEntries("location")).toHaveLength(0)
  })

  it("lists at most six pens", () => {
    for (let i = 0; i < 5; i++) createAndApplyPen("location", "location", `Place ${i}`, "", NOW)
    const r = applyLocation("zzqq", NOW)
    if (r.status === "needs_clarify") expect(r.pending?.candidates).toHaveLength(6)
  })
})

describe("spokenAtMatches", () => {
  it("is true only when the place before a comma names a pen", () => {
    expect(spokenAtMatches("home, hungry")).toBe(true)
    expect(spokenAtMatches("the show, hungry")).toBe(false)
    expect(spokenAtMatches(", hungry")).toBe(false)
    expect(spokenAtMatches("")).toBe(false)
  })
})

describe("applyMood", () => {
  it("empty asks which", () => {
    expect(applyMood("", NOW)).toMatchObject({ status: "error", kind: "mood" })
  })

  it("a known mood paints from now", () => {
    expect(applyMood("good", NOW)).toMatchObject({ status: "ok", kind: "mood", reply: "Mood: Good from 10:00 AM" })
    expect(scopeEntries("mood")[0]?.penId).toBe(pens("mood").find((p) => p.name === "Good")!.id)
  })

  it("an unknown mood asks", () => {
    expect(applyMood("ecstatic", NOW)).toMatchObject({ status: "needs_clarify", kind: "mood" })
  })
})

describe("applyTrack", () => {
  it("empty asks what", () => {
    expect(applyTrack("   ", NOW)).toMatchObject({ status: "error", kind: "track" })
  })

  it("a pen plus a duration paints the window ending now", () => {
    const r = applyTrack("exercise 30m", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "track", reply: "Activity: Exercise 9:30 AM–10:00 AM", summary: "Tracked Exercise" })
    expect(scopeEntries("activity")[0]).toMatchObject({ penId: "act-exercise", startMin: 570, endMin: 600 })
  })

  it("a pen plus a clock range paints that range", () => {
    expect(applyTrack("work 9-11", NOW)).toMatchObject({ reply: "Activity: Work 9:00 AM–11:00 AM" })
  })

  it("a pen alone switches from now", () => {
    expect(applyTrack("chores", NOW)).toMatchObject({ status: "ok", reply: "Activity: Chores from 10:00 AM" })
  })

  it("a finished spoken line is logged, not painted", () => {
    const r = applyTrack("just took a shower", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "now-capture", reply: "Just did: took a shower" })
    expect(scopeEntries("activity")).toHaveLength(0)
  })

  it("a sentence naming no pen becomes the activity", () => {
    const r = applyTrack("taking a shower", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "currently", reply: "Currently: shower" })
  })

  it("lead fillers are dropped", () => {
    expect(applyTrack("I'm really doing chores", NOW)).toMatchObject({ reply: "Activity: Chores from 10:00 AM" })
  })

  it("one unknown word asks which", () => {
    const r = applyTrack("zzz", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status === "needs_clarify") expect(r.pending).toMatchObject({ kind: "track", createName: "zzz" })
  })

  it("an ambiguous pen name asks among the close ones", () => {
    createAndApplyPen("track", "activity", "Reading fiction", "", NOW)
    createAndApplyPen("track", "activity", "Reading news", "", NOW)
    const r = applyTrack("reading", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status === "needs_clarify") expect(r.pending?.candidates.map((c) => c.name).sort()).toEqual(["Reading fiction", "Reading news"])
  })
})

describe("applySleep", () => {
  it("bad range is an error", () => {
    expect(applySleep("whenever", NOW)).toMatchObject({ status: "error", kind: "sleep" })
    expect(applySleep("", NOW).status).toBe("error")
  })

  it("logs bed and wake on the morning key", () => {
    const r = applySleep("11:30-7:00", NOW)
    expect(r).toMatchObject({ status: "ok", reply: "Sleep 11:30 PM–7:00 AM (2026-10-14)", summary: "Sleep logged for 2026-10-14" })
    const night = useSleepStore.getState().getNight(KEY)
    // Bedtime before midnight is stored as minutes before the morning (negative).
    expect(night).toMatchObject({ sleptMin: -30, wokeMin: 7 * 60 })
  })
})

describe("applyStart / applyStop", () => {
  it("empty start is an error", () => {
    expect(applyStart("", NOW)).toMatchObject({ status: "error", kind: "start" })
  })

  it("starts working on a matching operation", () => {
    useTaskStore.setState({
      tasks: [{ id: "op1", title: "Write paper", description: "Write paper", type: "operation", stage: "clarified", createdAt: NOW, completed: false, lists: [] } as unknown as Task],
    })
    const r = applyStart("write paper", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "start", reply: "Working on Write paper", itemIds: ["op1"] })
    expect(useWorkSessionStore.getState().session).not.toBeNull()
    const stop = applyStop(NOW)
    expect(stop).toMatchObject({ status: "ok", kind: "stop", summary: "Stopped Write paper" })
  })

  it("an activity pen starts when no operation matches", () => {
    expect(applyStart("exercise", NOW)).toMatchObject({ status: "ok", kind: "start", reply: "Activity: Exercise from 10:00 AM" })
  })

  it("an unknown name asks with the activity list", () => {
    expect(applyStart("zzqq", NOW)).toMatchObject({ status: "needs_clarify", kind: "start" })
  })

  it("ambiguous operations ride along as an extra line", () => {
    const op = (id: string, title: string) =>
      ({ id, title, description: title, type: "operation", stage: "clarified", createdAt: NOW, completed: false, lists: [] }) as unknown as Task
    useTaskStore.setState({ tasks: [op("a", "Garden shed"), op("b", "Garden path")] })
    const r = applyStart("garden", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status === "needs_clarify") expect(r.reply).toMatch(/\nOperations: Garden (path|shed), Garden (path|shed)$/)
  })

  it("stop with nothing running", () => {
    expect(applyStop(NOW)).toMatchObject({ status: "ok", reply: "Nothing was running.", summary: "Stop with no live session" })
  })
})

describe("createAndApplyPen / applyPenById", () => {
  it("creates a pen and paints it", () => {
    const r = createAndApplyPen("location", "location", "Library", "", NOW)
    expect(r).toMatchObject({ status: "ok", reply: "Location: Library from 10:00 AM" })
    expect(pens("location").some((p) => p.name === "Library")).toBe(true)
  })

  it("track kind with a remainder window paints the window", () => {
    const r = applyPenById("track", "activity", "act-rest", "30m", NOW)
    expect(r).toMatchObject({ reply: "Activity: Rest 9:30 AM–10:00 AM" })
  })

  it("an unknown pen id still answers with a placeholder name", () => {
    const r = applyPenById("mood", "mood", "nope", "", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "mood" })
    if (r.status === "ok") expect(r.reply.startsWith("Mood: pen from")).toBe(true)
  })
})
