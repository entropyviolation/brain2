/**
 * lib/time-tracking-store-parts/migrate.test.ts — Tracking persist migrations, step by step
 *
 * `lib/time-tracking-store.cycle-pref.test.ts` covers the cycle flag. This file
 * covers every other version step and the helpers beside them.
 */
import { describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import {
  ENABLE_CYCLE_TRACKING_INTRODUCED_AT,
  fillEnableCycleTracking,
  LEGACY_SLOT_MINUTES,
  migrate,
  migrateCompanyAndDepth,
  migrateIphoneScreenTime,
  migrateParentLists,
  migrateRecentPens,
  migrateScreenTime,
  migrateSlotsToEntries,
  migrateTags,
  migrateTimeTrackingState,
  restoreOccupiedScope,
  TIME_TRACKING_PERSIST_VERSION,
  withoutLinksTo,
  withoutVariantIds,
  type LegacyState,
} from "./migrate"
import type { TrackPen, TrackScope } from "./types"

const slots = (fill: Record<number, string>, length = 96): (string | null)[] =>
  Array.from({ length }, (_, i) => fill[i] ?? null)
const scope = (id: string, name: string, pens: TrackPen[] = [], over: Partial<TrackScope> = {}): TrackScope => ({ id, name, pens, ...over })
const pen = (id: string, over: Partial<TrackPen> = {}): TrackPen => ({ id, name: id, color: "#000", ...over })
const entry = (over: Partial<TimeEntry>): TimeEntry => ({ id: "e", date: "2026-10-14", scopeId: "activity", penId: "p", startMin: 0, endMin: 60, ...over }) as TimeEntry

describe("constants", () => {
  it("the persist version is past the cycle flag", () => {
    expect(TIME_TRACKING_PERSIST_VERSION).toBe(16)
    expect(ENABLE_CYCLE_TRACKING_INTRODUCED_AT).toBeLessThan(TIME_TRACKING_PERSIST_VERSION)
    expect(LEGACY_SLOT_MINUTES).toBe(15)
  })
})

describe("withoutLinksTo", () => {
  it("returns the same pen when nothing matches", () => {
    const p = pen("a", { links: [{ kind: "habit", id: "h1" }] as never })
    expect(withoutLinksTo(p, () => false)).toBe(p)
    const bare = pen("b")
    expect(withoutLinksTo(bare, () => true)).toBe(bare)
  })

  it("drops matching links and clears an emptied list", () => {
    const p = pen("a", { links: [{ kind: "habit", id: "h1" }, { kind: "habit", id: "h2" }] as never })
    expect(withoutLinksTo(p, (l) => (l as unknown as { id: string }).id === "h1").links).toEqual([{ kind: "habit", id: "h2" }])
    expect(withoutLinksTo(p, () => true).links).toBeUndefined()
  })
})

describe("migrateTags (v3)", () => {
  it("a store with tags is left alone", () => {
    const s: LegacyState = { tags: [] }
    expect(migrateTags(s)).toBe(s)
  })

  it("seeds the tag library and the seeded pens' tags, keeping pens that have tags", () => {
    const out = migrateTags({
      scopes: [scope("activity", "Activity", [pen("act-work"), pen("act-rest", { tags: ["mine"] }), pen("custom")])],
    })
    expect(out.tags?.map((t) => t.id)).toContain("tag-work")
    expect(out.scopes![0]!.pens.map((p) => p.tags)).toEqual([["tag-work"], ["mine"], []])
  })

  it("no scopes is an empty list", () => {
    expect(migrateTags({}).scopes).toEqual([])
  })
})

describe("migrateSlotsToEntries (v4)", () => {
  it("a store with entries is left alone", () => {
    const s: LegacyState = { entries: [] }
    expect(migrateSlotsToEntries(s)).toBe(s)
  })

  it("each run of one pen becomes one entry at 15-minute bounds", () => {
    const out = migrateSlotsToEntries({
      data: { "2026-10-14": { activity: slots({ 0: "a", 1: "a", 2: "b", 4: "a", 95: "c" }) } },
    })
    expect(out.entries!.map((e) => [e.penId, e.startMin, e.endMin])).toEqual([
      ["a", 0, 30],
      ["b", 30, 45],
      ["a", 60, 75],
      ["c", 1425, 1440],
    ])
    expect(out.entries!.every((e) => e.date === "2026-10-14" && e.scopeId === "activity" && e.id)).toBe(true)
    expect("data" in out).toBe(false)
    expect("blockDetails" in out).toBe(false)
    expect(out.gridStep).toBeDefined()
  })

  it("keeps a saved grid step", () => {
    expect(migrateSlotsToEntries({ data: {}, gridStep: 5 as never }).gridStep).toBe(5)
  })

  it("re-attaches block details to the entry they overlap", () => {
    const out = migrateSlotsToEntries({
      data: { "2026-10-14": { activity: slots({ 8: "read", 9: "read", 10: "read" }) } },
      blockDetails: [
        { date: "2026-10-14", scopeId: "activity", penId: "read", startSlot: 9, endSlot: 9, notes: "chapter 3", pages: 20, title: "Red Book" },
        { date: "2026-10-15", scopeId: "activity", penId: "read", startSlot: 9, endSlot: 9, notes: "other day" },
      ],
    })
    expect(out.entries).toHaveLength(1)
    expect(out.entries![0]).toMatchObject({ startMin: 120, endMin: 165, notes: "chapter 3", pages: 20, title: "Red Book" })
  })

  it("skips non-array scope data and empty days", () => {
    const out = migrateSlotsToEntries({
      data: {
        "2026-10-14": { activity: "broken" as never, mood: slots({}) },
        "2026-10-15": { activity: slots({ 95: "x", 96: "x" }, 97) },
        "2026-10-16": null as never,
      },
    })
    expect(out.entries).toEqual([expect.objectContaining({ date: "2026-10-15", startMin: 1425, endMin: 1440 })])
  })

  it("a run starting past the end of the day is not written backwards", () => {
    const out = migrateSlotsToEntries({ data: { "2026-10-15": { activity: slots({ 99: "x" }, 100) } } })
    for (const e of out.entries!) expect(e.startMin).toBeLessThan(e.endMin)
  })

  it("no data at all is no entries", () => {
    expect(migrateSlotsToEntries({}).entries).toEqual([])
  })
})

describe("migrateCompanyAndDepth (v6)", () => {
  it("adds Company once and fills depth labels where missing", () => {
    const out = migrateCompanyAndDepth({ scopes: [scope("activity", "Activity"), scope("x", "X", [], { depthLabels: ["Mine"] })] })
    expect(out.scopes!.map((s) => s.id)).toEqual(["activity", "x", "company"])
    expect(out.scopes![0]!.depthLabels?.length).toBeGreaterThan(0)
    expect(out.scopes![1]!.depthLabels).toEqual(["Mine"])
    expect(migrateCompanyAndDepth(out).scopes).toHaveLength(3)
  })

  it("a view named company counts as Company", () => {
    expect(migrateCompanyAndDepth({ scopes: [scope("c1", "  COMPANY ")] }).scopes).toHaveLength(1)
  })
})

describe("migrateScreenTime (v11) / migrateIphoneScreenTime (v12)", () => {
  it("appends Screen Time once and never moves the active view", () => {
    const out = migrateScreenTime({ scopes: [scope("activity", "Activity")], activeScopeId: "activity" })
    expect(out.scopes!.map((s) => s.id)).toEqual(["activity", "screentime"])
    expect(out.activeScopeId).toBe("activity")
    expect(migrateScreenTime(out).scopes).toHaveLength(2)
  })

  it("a view named Screen Time counts", () => {
    expect(migrateScreenTime({ scopes: [scope("mine", "Screen time")] }).scopes).toHaveLength(1)
  })

  it("appends the three iPhone views when missing, by id or name", () => {
    const out = migrateIphoneScreenTime({ scopes: [scope("t", "iPhone Texts")] })
    expect(out.scopes!.map((s) => s.id)).toEqual(["t", "iphone-screentime", "iphone-calls"])
    expect(migrateIphoneScreenTime({}).scopes!.map((s) => s.id)).toEqual(["iphone-screentime", "iphone-calls", "iphone-texts"])
  })
})

describe("migrateRecentPens (v7)", () => {
  it("stamps lastUsedAt from the latest paint and keeps a stamp already there", () => {
    const out = migrateRecentPens({
      scopes: [scope("activity", "Activity", [pen("a"), pen("b", { lastUsedAt: 5 }), pen("c")])],
      entries: [entry({ penId: "a", date: "2026-10-13", startMin: 60 }), entry({ penId: "a", date: "2026-10-14", startMin: 30 }), entry({ penId: "b" })],
    })
    const [a, b, c] = out.scopes![0]!.pens
    expect(a!.lastUsedAt).toBe(Date.parse("2026-10-14T00:00:00") + 30 * 60_000)
    expect(b!.lastUsedAt).toBe(5)
    expect(c!.lastUsedAt).toBeUndefined()
    expect(out.penSort).toBe("recent")
  })

  it("keeps a chosen sort", () => {
    expect(migrateRecentPens({ penSort: "alpha" as never }).penSort).toBe("alpha")
  })
})

describe("restoreOccupiedScope (v8)", () => {
  const scopes = [scope("events", "Events", [pen("d")]), scope("activity", "Activity", [pen("w"), pen("r")])]

  it("opens the painted view when the saved one is empty", () => {
    const out = restoreOccupiedScope({ scopes, activeScopeId: "events", selectedPenId: "d", entries: [entry({ scopeId: "activity" })] })
    expect(out.activeScopeId).toBe("activity")
    expect(out.selectedPenId).toBe("w")
  })

  it("leaves it when the saved view has paint, there is no paint, or no view holds it", () => {
    const painted: LegacyState = { scopes, activeScopeId: "events", entries: [entry({ scopeId: "events" })] }
    expect(restoreOccupiedScope(painted)).toBe(painted)
    const empty: LegacyState = { scopes, activeScopeId: "events" }
    expect(restoreOccupiedScope(empty)).toBe(empty)
    const orphan: LegacyState = { scopes, activeScopeId: "events", entries: [entry({ scopeId: "gone" })] }
    expect(restoreOccupiedScope(orphan)).toBe(orphan)
  })

  it("a fallback view with no pens keeps the selected pen", () => {
    const out = restoreOccupiedScope({ scopes: [scope("a", "A"), scope("b", "B")], activeScopeId: "a", selectedPenId: "x", entries: [entry({ scopeId: "b" })] })
    expect(out).toMatchObject({ activeScopeId: "b", selectedPenId: "x" })
  })
})

describe("migrateParentLists (v14)", () => {
  it("copies a lone parentId into parentIds and leaves roots", () => {
    const out = migrateParentLists({ scopes: [scope("a", "A", [pen("root"), pen("kid", { parentId: "root" })])] })
    const [root, kid] = out.scopes![0]!.pens
    expect(root).toEqual(pen("root"))
    expect(kid!.parentId).toBe("root")
    expect(kid!.parentIds).toEqual(["root"])
  })

  it("tolerates scopes with no pens", () => {
    expect(migrateParentLists({ scopes: [{ id: "a", name: "A" } as TrackScope] }).scopes![0]!.pens).toEqual([])
  })
})

describe("fillEnableCycleTracking", () => {
  it("fills true only when absent", () => {
    expect(fillEnableCycleTracking({}).enableCycleTracking).toBe(true)
    const off: LegacyState = { enableCycleTracking: false }
    expect(fillEnableCycleTracking(off)).toBe(off)
  })
})

describe("withoutVariantIds", () => {
  it("drops gone variant ids from entries that carry them", () => {
    const keep = entry({ id: "k" })
    const out = withoutVariantIds([entry({ id: "a", variantIds: ["v1", "v2"] }), keep], ["v1"])
    expect(out[0]!.variantIds).toEqual(["v2"])
    expect(out[1]).toBe(keep)
  })

  it("nothing dropped returns the same array", () => {
    const list = [entry({})]
    expect(withoutVariantIds(list, [])).toBe(list)
  })
})

describe("migrate (whole pipeline)", () => {
  it("a v0 blob of slot arrays comes out current", () => {
    const out = migrate(
      {
        scopes: [scope("activity", "Activity", [pen("act-work"), pen("act-rest")])],
        data: { "2026-10-14": { activity: slots({ 36: "act-work", 37: "act-work" }) } },
        activeScopeId: "mood",
        infiniteDay: true,
      },
      0,
    )
    expect(out.entries).toHaveLength(1)
    expect(out.entries![0]).toMatchObject({ penId: "act-work", startMin: 540, endMin: 570 })
    expect(out.tags?.length).toBeGreaterThan(0)
    expect(out.dayNotes).toEqual({})
    expect(out.untrackedNotes).toEqual({})
    expect(out.hiddenPenIds).toEqual({})
    expect(out.confirmedEventIds).toEqual([])
    expect(out.infiniteScroll).toBe(true)
    expect(out.activeScopeId).toBe("activity")
    expect(out.enableCycleTracking).toBe(true)
    const ids = out.scopes!.map((s) => s.id)
    for (const id of ["activity", "company", "screentime", "iphone-screentime", "iphone-calls", "iphone-texts"]) expect(ids).toContain(id)
    expect(out.scopes![0]!.pens[0]!.lastUsedAt).toBeDefined()
  })

  it("null persisted data still migrates", () => {
    const out = migrateTimeTrackingState(null, 0)
    expect(out.entries).toEqual([])
    expect(out.scopes!.length).toBeGreaterThan(0)
  })

  it("at the current version nothing changes", () => {
    const s = { scopes: [scope("a", "A")], entries: [] }
    expect(migrate(s, TIME_TRACKING_PERSIST_VERSION)).toBe(s)
  })

  it("v15 only notes walks and leaves the cycle flag", () => {
    const walk = entry({ notes: "1.2 mi", generatedBy: { kind: "phone-sync", id: "health:walk:1" } as never })
    const out = migrate({ entries: [walk] }, 15)
    expect(out.enableCycleTracking).toBeUndefined()
    expect(out.entries).toHaveLength(1)
  })

  it("running the pipeline twice from v0 adds no second Company or Screen Time", () => {
    const once = migrate({ scopes: [] }, 0)
    const twice = migrate(once, 0)
    expect(twice.scopes!.filter((s) => s.id === "company")).toHaveLength(1)
    expect(twice.scopes!.filter((s) => s.id === "screentime")).toHaveLength(1)
  })
})
