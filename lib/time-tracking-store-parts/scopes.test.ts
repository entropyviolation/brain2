/**
 * lib/time-tracking-store-parts/scopes.test.ts — seeded scopes, palettes, and recovered pens
 */
import { describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import {
  DEFAULT_PEN_TAGS,
  defaultCompanyScope,
  defaultIphoneCallsScope,
  defaultIphoneScreenTimeScope,
  defaultIphoneTextsScope,
  defaultScopes,
  defaultScreenTimeScope,
  defaultTags,
  findIphoneCallsScope,
  findIphoneScreenTimeScope,
  findIphoneTextsScope,
  findScreenTimeScope,
  IPHONE_CALLS_SCOPE_ID,
  IPHONE_SCREENTIME_SCOPE_ID,
  IPHONE_TEXTS_SCOPE_ID,
  isImportedCompanionScope,
  isIphoneCallsScope,
  isIphoneScreenTimeScope,
  isIphoneTextsScope,
  isScreenTimeScope,
  normalizeName,
  PEN_PALETTE,
  SCREENTIME_SCOPE_ID,
  scopesWithRecoveredPens,
  stablePenColor,
  TAG_PALETTE,
} from "./scopes"
import type { TrackScope } from "./types"

const entry = (over: Partial<TimeEntry>): TimeEntry => ({ id: "e", date: "2026-10-14", scopeId: "activity", penId: "p", startMin: 0, endMin: 60, ...over }) as TimeEntry

describe("palettes and stable colors", () => {
  it("palettes are hex colors with no repeats", () => {
    for (const pal of [PEN_PALETTE, TAG_PALETTE]) {
      expect(pal.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true)
      expect(new Set(pal).size).toBe(pal.length)
    }
  })

  it("the same id lands on the same swatch, always from the palette", () => {
    expect(stablePenColor("pen-abc")).toBe(stablePenColor("pen-abc"))
    for (const id of ["", "a", "pen-1", "pen-2", "x".repeat(500), "café"]) expect(PEN_PALETTE).toContain(stablePenColor(id))
  })

  it("an empty id hashes to the first swatch", () => {
    expect(stablePenColor("")).toBe(PEN_PALETTE[0])
  })
})

describe("seeds", () => {
  it("default tags and pen tags agree", () => {
    const tagIds = new Set(defaultTags().map((t) => t.id))
    for (const ids of Object.values(DEFAULT_PEN_TAGS)) for (const id of ids) expect(tagIds.has(id)).toBe(true)
  })

  it("defaultTags returns a fresh array", () => {
    expect(defaultTags()).not.toBe(defaultTags())
  })

  it("default scopes have unique ids and seeded pens carry their tags", () => {
    const scopes = defaultScopes()
    expect(new Set(scopes.map((s) => s.id)).size).toBe(scopes.length)
    const activity = scopes.find((s) => s.id === "activity")!
    for (const p of activity.pens) expect(p.tags).toEqual(DEFAULT_PEN_TAGS[p.id])
    const allPenIds = scopes.flatMap((s) => s.pens.map((p) => p.id))
    expect(new Set(allPenIds).size).toBe(allPenIds.length)
  })

  it("company has a talking pen under together", () => {
    const company = defaultCompanyScope()
    expect(company.pens.find((p) => p.id === "co-talking")?.parentId).toBe("co-together")
  })

  it("companion scopes start with their ids; calls and texts have no pens", () => {
    expect(defaultScreenTimeScope().id).toBe(SCREENTIME_SCOPE_ID)
    expect(defaultIphoneScreenTimeScope().id).toBe(IPHONE_SCREENTIME_SCOPE_ID)
    expect(defaultIphoneCallsScope().id).toBe(IPHONE_CALLS_SCOPE_ID)
    expect(defaultIphoneTextsScope()).toMatchObject({ id: IPHONE_TEXTS_SCOPE_ID, pens: [] })
    expect(defaultScreenTimeScope().pens.length).toBeGreaterThan(0)
  })
})

describe("scope tests by id or name", () => {
  it("normalizeName trims and lowercases", () => {
    expect(normalizeName("  Screen Time ")).toBe("screen time")
  })

  it.each([
    [isScreenTimeScope, findScreenTimeScope, SCREENTIME_SCOPE_ID, " SCREEN time"],
    [isIphoneScreenTimeScope, findIphoneScreenTimeScope, IPHONE_SCREENTIME_SCOPE_ID, "iPhone Screen Time"],
    [isIphoneCallsScope, findIphoneCallsScope, IPHONE_CALLS_SCOPE_ID, "iphone calls "],
    [isIphoneTextsScope, findIphoneTextsScope, IPHONE_TEXTS_SCOPE_ID, "IPHONE TEXTS"],
  ] as const)("matches by id or by name", (is, find, id, name) => {
    expect(is({ id, name: "Whatever" })).toBe(true)
    expect(is({ id: "mine", name })).toBe(true)
    expect(is({ id: "activity", name: "Activity" })).toBe(false)
    const scopes: TrackScope[] = [{ id: "activity", name: "Activity", pens: [] }, { id: "mine", name, pens: [] }]
    expect(find(scopes)?.id).toBe("mine")
    expect(find([])).toBeUndefined()
  })

  it("isImportedCompanionScope covers the four synced views only", () => {
    for (const s of [defaultScreenTimeScope(), defaultIphoneScreenTimeScope(), defaultIphoneCallsScope(), defaultIphoneTextsScope()]) {
      expect(isImportedCompanionScope(s)).toBe(true)
    }
    expect(isImportedCompanionScope(defaultCompanyScope())).toBe(false)
    expect(isImportedCompanionScope({ id: "activity", name: "Activity" })).toBe(false)
  })
})

describe("scopesWithRecoveredPens", () => {
  const scopes = (): TrackScope[] => [
    { id: "activity", name: "Activity", pens: [{ id: "act-work", name: "Work", color: "#000" }] },
    { id: "mood", name: "Mood", pens: [] },
  ]

  it("undefined scopes and no entries come back as given", () => {
    expect(scopesWithRecoveredPens(undefined, [entry({})])).toBeUndefined()
    const s = scopes()
    expect(scopesWithRecoveredPens(s, undefined)).toBe(s)
    expect(scopesWithRecoveredPens(s, [])).toBe(s)
  })

  it("every pen known returns the same array", () => {
    const s = scopes()
    expect(scopesWithRecoveredPens(s, [entry({ penId: "act-work" })])).toBe(s)
  })

  it("puts a missing pen back on its scope, named by the entry title, once", () => {
    const out = scopesWithRecoveredPens(scopes(), [
      entry({ penId: "gone", title: "  Knitting " }),
      entry({ penId: "gone", title: "Other title" }),
      entry({ scopeId: "mood", penId: "gone-mood" }),
    ])!
    expect(out[0]!.pens.map((p) => [p.id, p.name])).toEqual([
      ["act-work", "Work"],
      ["gone", "Knitting"],
    ])
    expect(out[0]!.pens[1]!.color).toBe(stablePenColor("gone"))
    expect(out[1]!.pens).toEqual([{ id: "gone-mood", name: "Recovered pen", color: stablePenColor("gone-mood") }])
  })

  it("recovers secondary pens too, and files an unknown scope on the first", () => {
    const out = scopesWithRecoveredPens(scopes(), [entry({ scopeId: "nowhere", penId: "act-work", secondaryPenIds: ["side"] })])!
    expect(out[0]!.pens.map((p) => p.id)).toEqual(["act-work", "side"])
  })

  it("no scopes at all recovers nothing", () => {
    expect(scopesWithRecoveredPens([], [entry({ penId: "gone" })])).toEqual([])
  })

  it("an entry with an empty pen id is skipped", () => {
    const s = scopes()
    expect(scopesWithRecoveredPens(s, [entry({ penId: "" })])).toBe(s)
  })
})
