import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { resetGpsPlacesForTests, setGpsPlaceName } from "@/lib/ingest/gps-places"
import {
  MOVING_PEN_ID,
  applyLocationBatch,
  locationEventToEntries,
  locationSourceId,
  parseLocationBatch,
  type LocationEvent,
} from "./location"

beforeEach(() => {
  resetAllStores()
  resetGpsPlacesForTests()
})

// Made-up coordinates (a park in Portland, a cafe 2 km away).
const HOME = { lat: 45.5231, lon: -122.6765 }
const CAFE = { lat: 45.5051, lon: -122.675 }
const at = (h: number, m = 0, day = 21) => new Date(2026, 9, day, h, m).getTime()
const targets = { scopeId: "location", penFor: () => "pen" }

const locationRows = () =>
  useTimeTrackingStore.getState().entries.filter((e) => e.scopeId === "location" && e.generatedBy?.kind === "phone-sync")

describe("parseLocationBatch", () => {
  it("reads the phone's wire shape and drops bad events", () => {
    const batch = parseLocationBatch({
      v: 1,
      kind: "location",
      device: "d1",
      events: [
        { type: "point", at: at(9), lat: HOME.lat, lon: HOME.lon, acc: 65 },
        { type: "visit", arriveAt: at(10), departAt: at(11), lat: CAFE.lat, lon: CAFE.lon, acc: -1 },
        { type: "point", at: at(9), lat: 200, lon: 0 },
        { type: "point", lat: 1, lon: 1 },
        { type: "visit", lat: 1, lon: 1 },
        { type: "visit", arriveAt: at(11), departAt: at(10), lat: 1, lon: 1 },
        { type: "point", at: at(9), lat: 0, lon: 0 },
      ],
    })
    expect(batch?.device).toBe("d1")
    expect(batch?.events).toEqual([
      { type: "point", at: at(9), lat: HOME.lat, lon: HOME.lon, accuracyM: 65 },
      { type: "visit", arriveAt: at(10), departAt: at(11), lat: CAFE.lat, lon: CAFE.lon, accuracyM: undefined },
    ])
  })

  it("is null for anything that is not a location batch", () => {
    expect(parseLocationBatch(null)).toBeNull()
    expect(parseLocationBatch({ kind: "health", events: [] })).toBeNull()
    expect(parseLocationBatch({ kind: "location" })).toBeNull()
  })
})

describe("locationEventToEntries", () => {
  it("makes a move an instant", () => {
    const [row] = locationEventToEntries({ type: "point", at: at(9, 14), ...HOME, accuracyM: 412.4 }, targets)
    expect(row).toMatchObject({ kind: "instant", date: "2026-10-21", startMin: 554, endMin: 554, title: "moved ±412 m" })
    expect(row.generatedBy).toEqual({ kind: "phone-sync", id: expect.stringMatching(/^location:pt:/) })
    expect(row.precision).toBeUndefined()
  })

  it("makes a closed visit a block, sliced at midnight", () => {
    const rows = locationEventToEntries({ type: "visit", arriveAt: at(22, 30), departAt: at(7, 15, 22), ...CAFE }, targets)
    expect(rows.map((r) => [r.date, r.startMin, r.endMin])).toEqual([
      ["2026-10-21", 1350, 1440],
      ["2026-10-22", 0, 435],
    ])
    expect(new Set(rows.map((r) => r.spanId)).size).toBe(1)
    expect(new Set(rows.map((r) => r.id)).size).toBe(2)
  })

  it("ends a visit at the wall clock on a DST change day", () => {
    // US fall-back is Nov 1, 2026: that day has 25 hours (tests run in America/Los_Angeles).
    const rows = locationEventToEntries({ type: "visit", arriveAt: at(22, 30, 31), departAt: new Date(2026, 10, 1, 7, 15).getTime(), ...CAFE }, targets)
    expect(rows.map((r) => [r.date, r.startMin, r.endMin])).toEqual([
      ["2026-10-31", 22 * 60 + 30, 1440],
      ["2026-11-01", 0, 7 * 60 + 15],
    ])
  })

  it("makes a half-known visit an instant", () => {
    const [arrived] = locationEventToEntries({ type: "visit", arriveAt: at(10), ...CAFE }, targets)
    const [left] = locationEventToEntries({ type: "visit", departAt: at(12), ...CAFE }, targets)
    expect(arrived).toMatchObject({ kind: "instant", title: "arrived", startMin: 600 })
    expect(left).toMatchObject({ kind: "instant", title: "left", startMin: 720 })
  })

  it("gives the arrival and the closed visit different ids", () => {
    const open: LocationEvent = { type: "visit", arriveAt: at(10), ...CAFE }
    const closed: LocationEvent = { type: "visit", arriveAt: at(10), departAt: at(11), ...CAFE }
    expect(locationSourceId(open)).not.toBe(locationSourceId(closed))
  })
})

describe("applyLocationBatch", () => {
  const batch = {
    events: [
      { type: "visit", arriveAt: at(8), departAt: at(9), ...HOME },
      { type: "point", at: at(9, 20), lat: 45.514, lon: -122.68, accuracyM: 500 },
      { type: "visit", arriveAt: at(9, 40), departAt: at(11), ...CAFE },
    ] as LocationEvent[],
  }

  it("writes once and is idempotent", () => {
    const first = applyLocationBatch(batch)
    expect(first).toEqual({ read: 3, written: 3, skipped: 0 })
    const again = applyLocationBatch(batch)
    expect(again).toEqual({ read: 3, written: 0, skipped: 3 })
    expect(locationRows()).toHaveLength(3)
  })

  it("puts an unknown move on the one On the move pen, and visits on coordinate pens", () => {
    applyLocationBatch(batch)
    const pens = useTimeTrackingStore.getState().scopes.find((s) => s.id === "location")!.pens
    const rows = locationRows()
    expect(rows.find((r) => r.kind === "instant")?.penId).toBe(MOVING_PEN_ID)
    const visitPens = rows.filter((r) => r.kind !== "instant").map((r) => pens.find((p) => p.id === r.penId)?.name)
    expect(visitPens).toEqual(["45.523,-122.677", "45.505,-122.675"])
  })

  it("reuses a coordinate pen within 150 m instead of making another", () => {
    applyLocationBatch({ events: [{ type: "visit", arriveAt: at(8), departAt: at(9), ...HOME }] })
    applyLocationBatch({ events: [{ type: "visit", arriveAt: at(18), departAt: at(19), lat: HOME.lat + 0.0005, lon: HOME.lon }] })
    const rows = locationRows()
    expect(rows).toHaveLength(2)
    expect(rows[0].penId).toBe(rows[1].penId)
  })

  it("uses a named repeated place", () => {
    setGpsPlaceName(HOME, "Home")
    applyLocationBatch({ events: [{ type: "visit", arriveAt: at(8), departAt: at(9), ...HOME }] })
    const pens = useTimeTrackingStore.getState().scopes.find((s) => s.id === "location")!.pens
    expect(pens.find((p) => p.id === locationRows()[0].penId)?.name).toBe("Home")
  })

  it("does not bring back a row the person deleted", () => {
    applyLocationBatch(batch)
    const victim = locationRows()[0]
    useTimeTrackingStore.getState().removeEntry(victim.id)
    applyLocationBatch(batch)
    expect(locationRows().some((r) => r.id === victim.id)).toBe(false)
  })
})

describe("transit legs", () => {
  // Made-up: Portland home, a cafe 2 km off; PDX and SFO airports.
  const PDX = { lat: 45.5898, lon: -122.5951 }
  const SFO = { lat: 37.6213, lon: -122.379 }
  const transitRows = () => locationRows().filter((e) => e.penId.startsWith("loc-transit"))

  it("paints a drive from one stay to the next on Transit, no mode guessed", () => {
    setGpsPlaceName(HOME, "Home base")
    applyLocationBatch({
      events: [
        { type: "visit", arriveAt: at(8), departAt: at(9), ...HOME },
        { type: "visit", arriveAt: at(9, 8), ...CAFE },
      ],
    })
    const [leg] = transitRows()
    expect(leg).toMatchObject({ penId: "loc-transit", date: "2026-10-21", startMin: 540, endMin: 548 })
    expect(leg.notes).toMatch(/^from .+ to .+$/)
    const pens = useTimeTrackingStore.getState().scopes.find((s) => s.id === "location")!.pens
    expect(pens.some((p) => p.id === "loc-transit-car" || p.name === "Car")).toBe(false)
  })

  it("calls a fast long leg between airports a plane, once", () => {
    setGpsPlaceName(PDX, "Portland International Airport")
    setGpsPlaceName(SFO, "San Francisco International Airport")
    const events: LocationEvent[] = [
      { type: "visit", arriveAt: at(6), departAt: at(7), ...PDX },
      { type: "visit", arriveAt: at(9), ...SFO },
    ]
    applyLocationBatch({ events })
    applyLocationBatch({ events })
    const legs = transitRows()
    expect(legs).toHaveLength(1)
    expect(legs[0]).toMatchObject({ penId: "loc-transit", startMin: 420, endMin: 540 })
    expect(legs[0].notes).toBe("from Portland International Airport to San Francisco International Airport")
  })

  it("skips a slow gap and leaves a hand-painted block alone", () => {
    applyLocationBatch({
      events: [
        { type: "visit", arriveAt: at(8), departAt: at(9), ...HOME },
        { type: "visit", arriveAt: at(12), ...CAFE },
      ],
    })
    expect(transitRows()).toHaveLength(0)
    useTimeTrackingStore.setState((s) => ({
      entries: [...s.entries, { id: "mine", date: "2026-10-22", scopeId: "location", penId: "loc-transit", startMin: 540, endMin: 560 }],
    }))
    applyLocationBatch({
      events: [
        { type: "visit", arriveAt: at(8, 0, 22), departAt: at(9, 0, 22), ...HOME },
        { type: "visit", arriveAt: at(9, 8, 22), ...CAFE },
      ],
    })
    expect(transitRows()).toHaveLength(0)
  })
})

describe("a renamed coordinate pen keeps its spot", () => {
  const visit = (day: number, spot = HOME): LocationEvent => ({ type: "visit", arriveAt: at(9, 0, day), departAt: at(17, 0, day), ...spot })
  const locPens = () => useTimeTrackingStore.getState().scopes.find((s) => s.id === "location")!.pens

  it("lands the next visit there on the new name (rename keeps the coordinates)", () => {
    applyLocationBatch({ events: [visit(21)] })
    const pen = locPens().find((p) => p.name === "45.523,-122.677")!
    useTimeTrackingStore.getState().updatePen("location", { ...pen, name: "Home" })
    const renamed = locPens().find((p) => p.id === pen.id)!
    expect(renamed.place?.coords?.[0]).toMatchObject({ lat: 45.523, lng: -122.677, label: "45.523,-122.677" })

    // Drop the old rows, so only the attached point can match.
    useTimeTrackingStore.setState({ entries: [] })
    applyLocationBatch({ events: [visit(22, { lat: 45.5232, lon: -122.6766 })] })
    expect(locationRows().every((r) => r.penId === pen.id)).toBe(true)
    expect(locPens().filter((p) => /^-?\d+\.\d+,-?\d+\.\d+$/.test(p.name))).toHaveLength(0)
  })

  it("finds a pen renamed before the rename kept coordinates, by its past visits", () => {
    applyLocationBatch({ events: [visit(21)] })
    const pen = locPens().find((p) => p.name === "45.523,-122.677")!
    // An old rename: name only, no place.
    useTimeTrackingStore.setState({
      scopes: useTimeTrackingStore.getState().scopes.map((s) =>
        s.id === "location" ? { ...s, pens: s.pens.map((p) => (p.id === pen.id ? { ...p, name: "Home", place: undefined } : p)) } : s,
      ),
    })
    applyLocationBatch({ events: [visit(22)] })
    expect(locationRows().every((r) => r.penId === pen.id)).toBe(true)
    expect(locPens().filter((p) => /^-?\d+\.\d+,-?\d+\.\d+$/.test(p.name))).toHaveLength(0)
  })
})

describe("labels", () => {
  it("writes no title on a stay block; the pen name is the label", () => {
    applyLocationBatch({ events: [{ type: "visit", arriveAt: at(8), departAt: at(9), ...HOME }] })
    expect(locationRows()[0].title).toBeUndefined()
  })

  it("strips the old automatic title and moves old Car legs to Transit", () => {
    const s = useTimeTrackingStore.getState()
    useTimeTrackingStore.setState({
      scopes: s.scopes.map((sc) => (sc.id === "location" ? { ...sc, pens: [...sc.pens, { id: "loc-transit-car", name: "Car", color: "#000" }] } : sc)),
      entries: [
        ...s.entries,
        { id: "v1", date: "2026-10-21", scopeId: "location", penId: "p", startMin: 1, endMin: 9, title: "visit", generatedBy: { kind: "phone-sync", id: "location:visit:1:2:45.5231,-122.6765" } },
        { id: "v2", date: "2026-10-21", scopeId: "location", penId: "p", startMin: 9, endMin: 19, title: "lunch", generatedBy: { kind: "phone-sync", id: "location:visit:3:4:45.5231,-122.6765" } },
        { id: "t1", date: "2026-10-21", scopeId: "location", penId: "loc-transit-car", startMin: 20, endMin: 30, generatedBy: { kind: "phone-sync", id: "location:transit:5:a>6:b" } },
        { id: "mine", date: "2026-10-21", scopeId: "location", penId: "loc-transit-car", startMin: 40, endMin: 50 },
      ],
    })
    applyLocationBatch({ events: [] })
    const byId = new Map(useTimeTrackingStore.getState().entries.map((e) => [e.id, e]))
    expect(byId.get("v1")!.title).toBeUndefined()
    expect(byId.get("v2")!.title).toBe("lunch")
    expect(byId.get("t1")!.penId).toBe("loc-transit")
    expect(byId.get("mine")!.penId).toBe("loc-transit-car")
  })
})
