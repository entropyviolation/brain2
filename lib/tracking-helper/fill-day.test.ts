import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { gatherDay } from "@/lib/day-log-bimby/gather"
import type { DaySources } from "@/lib/day-log-bimby/types"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useReportStore } from "@/lib/report-bimby/store"
import { placeStops, setPlaceLookupForTests } from "@/lib/recap-bimby/places"
import { resetAllStores } from "@/tests/test-utils"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { fillDay, learnedActivity, planFill } from "./fill-day"
import { readFillAsk } from "./fill-ask"
import { tryFillDay } from "./fill-run"
import type { HistoryRow } from "./types"

const DATE = "2026-11-30"
const NOW = new Date(2026, 11, 1, 7, 46)

function day(over: Partial<DaySources> = {}): DaySources {
  return {
    date: DATE,
    scopes: [
      { id: "activity", name: "Activity", pens: [{ id: "act-sleep", name: "Sleep" }, { id: "act-work", name: "Work" }, { id: "act-walk", name: "Walking" }, { id: "act-gym", name: "Gym" }, { id: "act-tube", name: "youtube" }, { id: "act-scroll", name: "scrolling" }, { id: "act-call", name: "Phone call" }] },
      { id: "location", name: "Location", pens: [{ id: "loc-home", name: "Home" }, { id: "loc-gym", name: "Iron Works" }] },
      { id: "screentime", name: "Screen Time", pens: [{ id: "st-cursor", name: "Cursor" }, { id: "st-tube", name: "YouTube" }] },
      { id: "iphone-screentime", name: "iPhone Screen Time", pens: [{ id: "st-ig", name: "Instagram" }] },
      { id: "iphone-calls", name: "Calls", pens: [{ id: "call-ada", name: "Ada Lovelace" }] },
    ],
    entries: [
      { id: "sleep", date: DATE, scopeId: "activity", penId: "act-sleep", startMin: 0, endMin: 8 * 60 },
      { id: "w1", date: DATE, scopeId: "activity", penId: "act-work", startMin: 9 * 60 + 10, endMin: 11 * 60 + 40 },
      { id: "l-home", date: DATE, scopeId: "location", penId: "loc-home", startMin: 0, endMin: 14 * 60, generatedBy: { kind: "phone-sync", id: "location:visit:1:2:32.7,-117.1" } },
      { id: "l-gym", date: DATE, scopeId: "location", penId: "loc-gym", startMin: 14 * 60, endMin: 15 * 60, generatedBy: { kind: "phone-sync", id: "location:visit:3:4:32.75,-117.2" } },
      { id: "l-home2", date: DATE, scopeId: "location", penId: "loc-home", startMin: 15 * 60, endMin: 24 * 60, generatedBy: { kind: "phone-sync", id: "location:visit:5:6:32.7,-117.1" } },
      { id: "cur", date: DATE, scopeId: "screentime", penId: "st-cursor", startMin: 11 * 60 + 50, endMin: 12 * 60 + 50, generatedBy: { kind: "screentime", id: DATE } },
      { id: "tube", date: DATE, scopeId: "screentime", penId: "st-tube", startMin: 16 * 60, endMin: 17 * 60 + 10, generatedBy: { kind: "screentime", id: DATE } },
      { id: "ig", date: DATE, scopeId: "iphone-screentime", penId: "st-ig", startMin: 20 * 60, endMin: 21 * 60, generatedBy: { kind: "phone-sync", id: "ig" } },
      { id: "call", date: DATE, scopeId: "iphone-calls", penId: "call-ada", startMin: 18 * 60, endMin: 18 * 60 + 25, title: "→ call", generatedBy: { kind: "phone-sync", id: "c1" } },
    ],
    bim: [{ at: new Date(2026, 10, 30, 13, 5).toISOString(), who: "you", text: "I was at the gym from 2pm to 3pm" }],
    telegram: [],
    logs: [{ at: new Date(2026, 10, 30, 16, 2).toISOString(), text: "watching youtube from 4 to 5:10" }],
    docs: [],
    done: [],
    events: [],
    plans: [],
    amendments: [],
    ...over,
  }
}

const gymHistory = (): HistoryRow[] =>
  [1, 2, 3].flatMap((d) => [
    { date: `2026-11-0${d}`, scopeId: "location", pen: "Iron Works", startMin: 14 * 60, endMin: 15 * 60 },
    { date: `2026-11-0${d}`, scopeId: "activity", pen: "Gym", startMin: 14 * 60, endMin: 15 * 60 },
  ])

function run(over: Partial<DaySources> = {}, history: HistoryRow[] = gymHistory()) {
  const src = day(over)
  const evidence = gatherDay(src)
  return fillDay({
    date: DATE,
    evidence,
    scopes: src.scopes.map((s) => ({ id: s.id, name: s.name, pens: s.pens.map((p) => ({ id: p.id, name: p.name })) })),
    places: placeStops(evidence),
    files: null,
    history,
    now: NOW,
  })
}

describe("readFillAsk", () => {
  it("takes a fill of yesterday's timeblocks from all sources, and only that", () => {
    expect(readFillAsk("use alll available info including location data, logs, chat logs, etc to fill in tracking timeblocks for yesterday as much as possible", NOW)).toBe(DATE)
    expect(readFillAsk("fill in tracking timeblocks for yesterday", NOW)).toBe(DATE)
    expect(readFillAsk("fill in tracking timeblocks for today", NOW)).toBe("2026-12-01")
    expect(readFillAsk("give me a rundown of ALL the tracking data from yesterday", NOW)).toBeNull()
    expect(readFillAsk("day log yesterday", NOW)).toBeNull()
    expect(readFillAsk("need to buy milk", NOW)).toBeNull()
    expect(readFillAsk("fill yesterday in from location, logs, and the chat", NOW)).toBe(DATE)
  })
})

describe("learnedActivity", () => {
  it("names the activity that usually overlaps a place", () => {
    expect(learnedActivity("Iron Works", gymHistory())).toMatchObject({ name: "Gym", seen: 3 })
  })
})

describe("fillDay", () => {
  it("proposes Activity blocks from Screen Time, own words, location history, Instagram and a call, with notes that cite them", () => {
    const r = run()
    const named = r.blocks.map((b) => `${b.activity} ${b.startMin}-${b.endMin}`)
    expect(named.some((s) => s.startsWith("Work 710-"))).toBe(true)
    expect(r.blocks.some((b) => b.activity === "Gym" && b.startMin === 14 * 60 && b.endMin === 15 * 60)).toBe(true)
    expect(r.blocks.some((b) => b.activity === "youtube" && b.startMin === 16 * 60)).toBe(true)
    expect(r.blocks.some((b) => b.activity === "scrolling" && b.startMin === 20 * 60 && b.endMin === 21 * 60)).toBe(true)
    expect(r.blocks.some((b) => b.activity === "Phone call" && b.startMin === 18 * 60)).toBe(true)
    const gym = r.blocks.find((b) => b.activity === "Gym")!
    expect(gym.notes.join(" ")).toMatch(/gym from 2pm to 3pm/i)
    expect(gym.notes.join(" ")).toMatch(/Iron Works/)
    const work = r.blocks.find((b) => b.activity === "Work" && b.startMin >= 11 * 60 + 40)!
    expect(work.notes.join(" ")).toMatch(/Assumed/)
    expect(work.notes.join(" ")).toMatch(/Cursor/)
    expect(work.notes.join(" ")).toMatch(/Home/)
    const scroll = r.blocks.find((b) => b.activity === "scrolling")!
    expect(scroll.notes.join(" ")).toMatch(/Assumed/)
    expect(scroll.notes.join(" ")).toMatch(/Instagram/)
    expect(r.blocks.every((b) => b.endMin - b.startMin >= 20)).toBe(true)
    const plan = planFill("fill yesterday", r, NOW)
    expect(plan.effects.every((e) => e.kind === "timeblock" && e.status === "pending")).toBe(true)
    expect(plan.effects.find((e) => e.title.includes("Gym"))!.evidence.join(" ")).toMatch(/Iron Works/)
  })

  it("does not name an activity from a text, or fill Home from history", () => {
    const r = run({
      entries: day().entries.filter((e) => e.scopeId !== "screentime" && e.scopeId !== "iphone-screentime" && e.scopeId !== "iphone-calls" && e.id !== "l-gym"),
      bim: [{ at: new Date(2026, 10, 30, 13, 5).toISOString(), who: "you", text: "hi" }],
      logs: [],
    }, [
      ...gymHistory(),
      { date: "2026-11-01", scopeId: "location", pen: "Home", startMin: 0, endMin: 12 * 60 },
      { date: "2026-11-01", scopeId: "activity", pen: "Work", startMin: 0, endMin: 12 * 60 },
      { date: "2026-11-02", scopeId: "location", pen: "Home", startMin: 0, endMin: 12 * 60 },
      { date: "2026-11-02", scopeId: "activity", pen: "Work", startMin: 0, endMin: 12 * 60 },
    ])
    expect(r.blocks.filter((b) => b.activity === "Work" && b.startMin >= 12 * 60)).toHaveLength(0)
  })

  it("reads Photoshop as Foxtide work and leaves an unnamed phone app alone", () => {
    const base = day()
    const r = run({
      scopes: base.scopes.map((s) =>
        s.id === "activity"
          ? { ...s, pens: [...s.pens, { id: "act-fox", name: "Foxtide work" }] }
          : s.id === "screentime"
            ? { ...s, pens: [...s.pens, { id: "st-ps", name: "Adobe Photoshop 2026" }] }
            : s.id === "iphone-screentime"
              ? { ...s, pens: [{ id: "st-weather", name: "Weather" }] }
              : s,
      ),
      entries: [
        ...base.entries.filter((e) => e.id !== "ig"),
        { id: "ps", date: DATE, scopeId: "screentime", penId: "st-ps", startMin: 21 * 60 + 10, endMin: 22 * 60 + 40, generatedBy: { kind: "screentime", id: DATE } },
        { id: "wx", date: DATE, scopeId: "iphone-screentime", penId: "st-weather", startMin: 22 * 60 + 40, endMin: 23 * 60 + 30, generatedBy: { kind: "phone-sync", id: "wx" } },
      ],
    })
    const fox = r.blocks.find((b) => b.activity === "Foxtide work")
    expect(fox?.startMin).toBe(21 * 60 + 10)
    expect(fox?.notes.join(" ")).toMatch(/Assumed/)
    expect(fox?.notes.join(" ")).toMatch(/Photoshop/)
    expect(r.blocks.some((b) => b.activity === "scrolling")).toBe(false)
    expect(r.blocks.some((b) => /Weather/.test(b.notes.join(" ")))).toBe(false)
  })

  it("does not paint over Activity already tracked", () => {
    const r = run()
    expect(r.blocks.every((b) => b.endMin <= 9 * 60 + 10 || b.startMin >= 11 * 60 + 40)).toBe(true)
    expect(r.blocks.every((b) => b.endMin <= 0 || b.startMin >= 8 * 60)).toBe(true)
  })
})

describe("tryFillDay in BIM chat", () => {
  const now = new Date(2026, 11, 1, 7, 46)

  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useReportStore.setState({ plans: {}, order: [] })
    setPlaceLookupForTests(async () => null)
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests")
    })
    const tt = useTimeTrackingStore.getState()
    const y = "2026-11-30"
    useTimeTrackingStore.setState({
      scopes: [
        ...tt.scopes.filter((s) => s.id !== "activity" && s.id !== "screentime"),
        { ...(tt.scopes.find((s) => s.id === "activity") ?? { id: "activity", name: "Activity" }), id: "activity", name: "Activity", pens: [{ id: "act-work", name: "Work", color: "#888" }, { id: "act-sleep", name: "Sleep", color: "#222" }] },
        { id: "screentime", name: "Screen Time", pens: [{ id: "st-cursor", name: "Cursor", color: "#0a0" }] },
      ] as never,
      entries: [
        { id: "sleep", date: y, scopeId: "activity", penId: "act-sleep", startMin: 0, endMin: 8 * 60 },
        { id: "w1", date: y, scopeId: "activity", penId: "act-work", startMin: 9 * 60, endMin: 11 * 60 },
        { id: "cur", date: y, scopeId: "screentime", penId: "st-cursor", startMin: 12 * 60, endMin: 13 * 60 + 30, generatedBy: { kind: "screentime", id: y } },
      ] as never,
    })
  })
  afterEach(() => {
    setPlaceLookupForTests(null)
    vi.unstubAllGlobals()
  })

  it("takes the fill line through sendToBim and proposes Cursor-backed Work", async () => {
    const line = await sendToBim("use all available info including location data, logs, chat logs to fill in tracking timeblocks for yesterday as much as possible", now, { llm: false })
    expect(line.route).toMatch(/^FILL · 2026-11-30 · /)
    expect(line.text).toMatch(/Work/)
    const plan = useReportStore.getState().plans[line.reportId!]
    expect(plan?.effects.some((e) => e.kind === "timeblock" && e.title.includes("Work"))).toBe(true)
  })
})

describe("tryFillDay", () => {
  beforeEach(() => {
    useReportStore.setState({ plans: {}, order: [] })
  })

  it("puts a Report card of the proposals when asked in BIM's words", async () => {
    const src = day()
    const reply = await tryFillDay(
      "use all available info including location data, logs, chat logs, etc to fill in tracking timeblocks for yesterday as much as possible",
      NOW,
      () => ({ day: src, habits: [], todos: [] }),
      { files: null, history: gymHistory(), namePlaces: false },
    )
    expect(reply?.route).toMatch(/^FILL · 2026-11-30 · /)
    expect(reply?.reportId).toBeTruthy()
    const plan = useReportStore.getState().plans[reply!.reportId!]!
    expect(plan.effects.length).toBeGreaterThan(0)
    expect(plan.effects.every((e) => e.kind === "timeblock")).toBe(true)
    expect(reply!.text).toMatch(/Gym/)
  })
})
