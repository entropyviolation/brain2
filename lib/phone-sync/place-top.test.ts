import { afterEach, describe, expect, it } from "vitest"
import type { PlaceStay } from "./place-ask"
import { answerTopPlaces, askedTopPlaces, rankTopPlaces, setTopReverseForTests } from "./place-top"

const NOW = new Date("2026-12-14T18:00:00")
const stay = (date: string, penName: string, startMin: number, endMin: number, lat: number | null = null, lng: number | null = null, penId = penName): PlaceStay => ({ date, startMin, endMin, lat, lng, penId, penName, label: penName })

describe("askedTopPlaces", () => {
  it("reads the question shapes the loop found", () => {
    expect(askedTopPlaces("where have I been most this week?", NOW)).toMatchObject({ n: 3, from: "2026-12-08", span: "this week" })
    expect(askedTopPlaces("what locations did I visit most this month?", NOW)).toMatchObject({ from: "2026-12-01", span: "this month" })
    expect(askedTopPlaces("give me top 5 locations", NOW)).toMatchObject({ n: 5, span: "the last 30 days" })
    expect(askedTopPlaces("most visited places today", NOW)).toMatchObject({ span: "today" })
  })
  it("leaves a named place and other lines alone", () => {
    expect(askedTopPlaces("when did I last go to Sprouts?", NOW)).toBeNull()
    expect(askedTopPlaces("where is my charger", NOW)).toBeNull()
    expect(askedTopPlaces("I went to the top of the hill", NOW)).toBeNull()
  })
})

describe("rankTopPlaces", () => {
  it("groups by named pen and by spot, ranked by time", () => {
    const ranked = rankTopPlaces(
      [
        stay("2026-12-13", "Home", 0, 600),
        stay("2026-12-12", "arrived", 600, 660, 32.7361, -117.2521, "p1"),
        stay("2026-12-13", "32.7362,-117.2522", 600, 700, 32.7362, -117.2522, "p2"),
        stay("2026-12-10", "Library", 600, 640),
        stay("2026-11-01", "Gym", 0, 900),
      ],
      "2026-12-08",
    )
    expect(ranked.map((r) => r.name)).toEqual(["Home", "32.7361, -117.2521", "Library"])
    expect(ranked[1]).toMatchObject({ minutes: 160, days: 2, unnamed: true })
  })
})

describe("answerTopPlaces", () => {
  afterEach(() => setTopReverseForTests(null))
  it("names a spot from the map, else says the coordinates", async () => {
    setTopReverseForTests(async () => ({ id: "x", name: "Ocean Beach Pier", label: "", lat: 0, lng: 0, parts: { neighborhood: "Ocean Beach" }, source: "photon" }))
    const entries = [
      { id: "a", date: "2026-12-13", scopeId: "location", penId: "home", startMin: 0, endMin: 600 },
      { id: "b", date: "2026-12-13", scopeId: "location", penId: "spot", startMin: 600, endMin: 700, generatedBy: { id: "location:visit:x:y:32.7361,-117.2521" } },
    ]
    const pens = [{ id: "home", name: "Home" }, { id: "spot", name: "arrived" }]
    const said = await answerTopPlaces("where have I been most this week?", entries as never, pens, NOW)
    expect(said).toContain("1. Home · 10 h · 1 day")
    expect(said).toContain("2. Ocean Beach Pier (Ocean Beach)")
  })
  it("says plainly when there are no stays", async () => {
    expect(await answerTopPlaces("top 5 locations", [], [], NOW)).toMatch(/^No location stays/)
  })
})
