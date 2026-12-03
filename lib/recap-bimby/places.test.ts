/**
 * lib/recap-bimby/places.test.ts — Where the day went, in plain words
 *
 * Coordinates are made up (a public repo); the shapes are the iPhone's real ones from 2026-11-30.
 */
import { describe, expect, it } from "vitest"
import { gatherDay } from "@/lib/day-log-bimby/gather"
import type { DaySources } from "@/lib/day-log-bimby/types"
import { habitScore, readByRules } from "./read"
import { junkPen, namePlaces, pickPlace, placeStops } from "./places"
import { buildRecap, placeLines, recapText } from "./render"
import type { PlaceName } from "./types"

const DATE = "2026-11-30"
const HOME = "40.0000,-75.0000"
const SHOP = "40.0150,-74.9600"
const STOP = "40.0120,-74.9650"
const vis = (n: number, at: string) => ({ kind: "phone-sync", id: `location:visit:${n}:${n + 1}:${at}` })
const arr = (n: number, at: string) => ({ kind: "phone-sync", id: `location:visit:${n}:-:${at}` })
const pt = (n: number, at: string) => ({ kind: "phone-sync", id: `location:pt:${n}:${at}` })

function day(): DaySources {
  return {
    date: DATE,
    scopes: [
      {
        id: "location",
        name: "Location",
        pens: [
          { id: "home", name: "Home" },
          { id: "car", name: "Car" },
          { id: "moved", name: "moved ±1414 m" },
          { id: "arrived", name: "arrived" },
          { id: "coord", name: "40.015,-74.960" },
        ],
      },
      { id: "activity", name: "Activity", pens: [{ id: "walk", name: "Walk" }] },
    ],
    entries: [
      { id: "h1", date: DATE, scopeId: "location", penId: "home", startMin: 0, endMin: 723 },
      { id: "leg1", date: DATE, scopeId: "location", penId: "car", startMin: 722, endMin: 735, notes: `from ${HOME} to ${STOP}`, generatedBy: { kind: "phone-sync", id: `location:transit:1:${HOME}>2:${STOP}` } },
      { id: "p1", date: DATE, scopeId: "location", penId: "moved", kind: "instant", startMin: 723, endMin: 723, title: "moved ±2 m", generatedBy: pt(1, "40.0050,-74.9900") },
      { id: "a1", date: DATE, scopeId: "location", penId: "arrived", kind: "instant", startMin: 734, endMin: 734, title: "arrived", generatedBy: arr(3, STOP) },
      { id: "a2", date: DATE, scopeId: "location", penId: "coord", kind: "instant", startMin: 746, endMin: 746, title: "arrived", generatedBy: arr(4, SHOP) },
      { id: "v2", date: DATE, scopeId: "location", penId: "coord", startMin: 746, endMin: 758, title: "visit", generatedBy: vis(4, SHOP) },
      { id: "p2", date: DATE, scopeId: "location", penId: "coord", kind: "instant", startMin: 747, endMin: 747, title: "moved ±2 m", generatedBy: pt(5, SHOP) },
      { id: "a3", date: DATE, scopeId: "location", penId: "arrived", kind: "instant", startMin: 1010, endMin: 1010, title: "arrived", generatedBy: arr(6, "40.0003,-75.0002") },
      { id: "h2", date: DATE, scopeId: "location", penId: "home", startMin: 1105, endMin: 1110, generatedBy: vis(7, "40.0001,-75.0001") },
      { id: "h3", date: DATE, scopeId: "location", penId: "home", startMin: 1200, endMin: 1440 },
      { id: "w1", date: DATE, scopeId: "activity", penId: "walk", startMin: 740, endMin: 760 },
    ],
    bim: [],
    telegram: [],
    logs: [],
    docs: [],
    done: [],
    events: [],
    plans: [],
    amendments: [],
  }
}

const MAP: Record<string, PlaceName> = {
  [SHOP]: { name: "Riverside Shopping Center", where: "by The Burger Place, Arena Boulevard, Midway, Springfield" },
  [STOP]: { name: "Kenyon Street", where: "Loma, Midway, Springfield" },
  "40.0000,-75.0000": { name: "Elm Avenue", where: "Hillside, Springfield" },
}
const key = (s: { lat: number; lng: number }) => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`
const stubMap = async (s: { lat: number; lng: number }) => MAP[key(s)] ?? MAP[Object.keys(MAP).find((k) => Math.abs(Number(k.split(",")[0]) - s.lat) < 0.001 && Math.abs(Number(k.split(",")[1]) - s.lng) < 0.001) ?? ""] ?? null

describe("placeStops", () => {
  it("keeps stays and legs, merges what runs on at one place, and sets pings aside", () => {
    const p = placeStops(gatherDay(day()))
    const lines = p.stops.map((s) => `${s.kind} ${s.startMin}-${s.endMin ?? ""} ${s.key}${s.kind === "leg" ? ` ${s.from}>${s.to}` : ""}`)
    expect(lines).toEqual(["stay 0-723 home", "leg 722-735  home>p1", "stay 734- p1", "stay 746-758 p2", "stay 1010-1440 home"])
    expect(p.pings).toHaveLength(2)
    // The shop's "arrived" instant is folded into its visit block.
    expect(p.stops[3]!.refs).toHaveLength(2)
  })

  it("never takes a phone-made pen name as a place name", () => {
    for (const n of ["arrived", "visit", "moved ±1414 m", "32.774,-117.173", "On the move", ""]) expect(junkPen(n)).toBe(true)
    expect(junkPen("Sprouts")).toBe(false)
  })
})

describe("pickPlace", () => {
  const spot = { lat: 40.015, lng: -74.96 }
  const f = (name: string | undefined, key: string, value: string, lat: number, lng: number, extra: object = {}) => ({ geometry: { coordinates: [lng, lat] as [number, number] }, properties: { name, osm_key: key, osm_value: value, locality: "Loma", district: "Midway", city: "Springfield", ...extra } })

  it("names a shopping center by its name, with the shop beside you and the street", () => {
    const got = pickPlace(spot, [
      f("The Burger Place", "amenity", "fast_food", 40.0151, -74.9601, { street: "Arena Boulevard" }),
      f("Arena Boulevard", "highway", "secondary", 40.0153, -74.9601),
      f("Riverside Shopping Center", "landuse", "retail", 40.0149, -74.9605, { extent: [-74.97, 40.02, -74.95, 40.01] }),
    ])
    expect(got).toEqual({ name: "Riverside Shopping Center", where: "by The Burger Place, Arena Boulevard, Loma, Midway, Springfield" })
  })

  it("says the street when nothing named is there", () => {
    const got = pickPlace(spot, [f(undefined, "place", "house", 40.0151, -74.9601, { street: "Niagara Avenue", housenumber: "12" }), f("Niagara Avenue", "highway", "residential", 40.0152, -74.96)])
    expect(got).toEqual({ name: "Niagara Avenue", where: "Loma, Midway, Springfield" })
  })
})

describe("the recap's places", () => {
  it("lists each place once in plain words, then the day in order", async () => {
    const r = buildRecap({ day: day(), habits: [], todos: [] })
    r.places = await namePlaces(r.places!, stubMap)
    const { visited, order } = placeLines(r)
    expect(visited[0]).toBe("Home — Elm Avenue, Hillside, Springfield · 00:00–12:03, 16:50–24:00 (19 h 13 min)")
    expect(visited).toContain("Riverside Shopping Center — by The Burger Place, Arena Boulevard, Midway, Springfield · 12:26–12:38 (12 min)")
    expect(visited).toContain("Kenyon Street — Loma, Midway, Springfield · 12:14")
    expect(order.join("\n")).toContain("12:02–12:15 in transit (Car pen): Home → Kenyon Street")
    expect(order.join("\n")).toContain("12:14 Kenyon Street (arrived, no leave time)")
    expect(order.join("\n")).toMatch(/12:26–12:38 Riverside Shopping Center \(during Walk E\d+\)/)
    expect(order.at(-1)).toMatch(/^2 phone pings/)
    const text = recapText(r, new Date(2026, 11, 1, 9))
    expect(text).not.toMatch(/moved ±1414 m|arrived · |40\.015,-74\.960/)
    expect(text).toMatch(/Afternoon: .*at Home, Kenyon Street, Riverside Shopping Center/)
  })

  it("names places from the pen's saved address or the coordinates when the map is offline", async () => {
    const d = day()
    d.scopes[0]!.pens[4] = { id: "coord", name: "40.015,-74.960", place: { lat: 40.015, lng: -74.96, address: "The Burger Place, Arena Boulevard, Midway, Springfield" } }
    const r = buildRecap({ day: d, habits: [], todos: [] })
    const named = await namePlaces(r.places!, async () => null)
    const names = Object.values(named.places).map((p) => p.name)
    expect(names).toContain("The Burger Place")
    expect(names).toContain("near 40.0120, -74.9650")
  })
})

describe("habits named loosely (2026-12-01)", () => {
  const habits = ["Practice language", "Unfollow 50 people on instagram ", "Drink water", "touch the water ", "Read at least 5 pages per day (+1/week)"]
  it("matches a typo and a part of the name, hedges and day words aside", () => {
    expect(habitScore("Practice language", "also definitely did practice langugage yesterday")).toBe(1)
    expect(habitScore("Unfollow 50 people on instagram ", "i think i did unfollow on instagram yesterday")).toBe(1)
    expect(habitScore("Drink water", "need to buy milk")).toBeLessThan(1)
    expect(habitScore("Practice language", "practice piano")).toBeLessThan(1)
  })

  it("reads them as habit changes on the recap", () => {
    const r = buildRecap({ day: day(), habits: habits.map((name, i) => ({ id: `h${i}`, name, kind: "yesno" as const, met: false })), todos: [] })
    const a = readByRules(r, "i think i did unfollow on instagram yesterday")
    expect(a.ops).toEqual([{ op: "habit", ref: "H2", done: true, words: "i think i did unfollow on instagram yesterday" }])
    const b = readByRules(r, "also definitely did practice langugage yesterday")
    expect(b.ops[0]).toMatchObject({ op: "habit", ref: "H1", done: true })
  })

  it("takes two habits said in full in one clause as two changes, and asks only true rivals", () => {
    const r = buildRecap({ day: day(), habits: ["brush teeth", "skincare", "Drink water", "touch the water"].map((name, i) => ({ id: `h${i}`, name, kind: "yesno" as const, met: false })), todos: [] })
    expect(readByRules(r, "I did brush teeth and skincare").ops.map((o) => o.op === "habit" && o.ref)).toEqual(["H1", "H2"])
    const rival = readByRules(r, "i did water")
    expect(rival.ops).toEqual([])
    expect(rival.questions[0]?.text).toMatch(/Which habit/)
  })
})
