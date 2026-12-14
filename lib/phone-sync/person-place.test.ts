import { afterEach, describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import { capitalizeOwners, looksLikeAddress, personByName, readPersonPlace, readPlaceTell, type PlacePerson } from "./person-place"
import { answerPlaceVisit, clearPlaceWait, nearHome, placeWaiting, PLACE_RADIUS_M, setGeocodeForTests, setPlacePeople, setPlaceSearchForTests } from "./place-ask"

const NOW = new Date(2026, 11, 13, 23, 0)
const MARIE: PlacePerson = { id: "p-marie", title: "Marie Curie", names: ["Marie Curie", "Marie"], address: "12 Elm Drive Springfield" }
const HOUSE = { lat: 32.75, lng: -117.0 }
const entry = (over: Partial<TimeEntry> & Pick<TimeEntry, "date" | "penId">): TimeEntry =>
  ({ id: `${over.date}-${over.penId}-${over.startMin ?? 0}`, scopeId: "location", startMin: 0, endMin: 30, ...over }) as TimeEntry
const visit = (date: string, lat: number, lng: number, startMin: number, endMin: number) =>
  entry({ date, penId: "pen-arrived", startMin, endMin, generatedBy: { kind: "phone-sync", id: `location:visit:x:y:${lat},${lng}` } })

afterEach(() => {
  setPlacePeople(null)
  setGeocodeForTests(null)
  setPlaceSearchForTests(null)
  clearPlaceWait()
})

describe("readPersonPlace", () => {
  it("reads a person's house word", () => {
    expect(readPersonPlace("Marie's house")).toEqual({ who: "Marie", what: "house" })
    expect(readPersonPlace("Carl Jung’s apartment")).toEqual({ who: "Carl Jung", what: "apartment" })
  })
  it("leaves shops and relation words alone", () => {
    expect(readPersonPlace("Sprouts")).toBeNull()
    expect(readPersonPlace("my mom's house")).toBeNull()
  })
})

describe("readPlaceTell", () => {
  it("reads the address and the bracketed relation", () => {
    const t = readPlaceTell("Marie's house is 12 Elm Drive Springfield (marie is irene's mom)")
    expect(t).toMatchObject({ who: "Marie", what: "house", address: "12 Elm Drive Springfield" })
    expect(t!.more).toEqual(["Marie is Irene's mom."])
  })
  it("takes a bare address only while BIM waits on one", () => {
    expect(readPlaceTell("12 Elm Drive")).toBeNull()
    expect(readPlaceTell("it's 12 Elm Drive", { who: "Marie", what: "house" })).toMatchObject({ who: "Marie", address: "12 Elm Drive" })
  })
  it("is not a question or a line with no address", () => {
    expect(readPlaceTell("Marie's house is far?")).toBeNull()
    expect(readPlaceTell("Marie's house is lovely")).toBeNull()
  })
})

describe("helpers", () => {
  it("knows an address", () => {
    expect(looksLikeAddress("221 Baker Street")).toBe(true)
    expect(looksLikeAddress("near the park")).toBe(false)
  })
  it("finds a person by a first name only one person has", () => {
    expect(personByName("marie", [MARIE])?.id).toBe("p-marie")
    expect(personByName("marie", [{ ...MARIE, names: ["Marie Curie"] }, { ...MARIE, id: "p2", title: "Marie Antoinette", names: ["Marie Antoinette"] }])).toBeNull()
  })
  it("capitalizes an owner", () => {
    expect(capitalizeOwners("marie is irene's mom", ["marie"])).toBe("Marie is Irene's mom")
  })
  it("drops map hits far from home", () => {
    const pins = [
      { name: "Marie's House", lat: 43.37, lng: 16.51, radiusM: 200 },
      { name: "Marie's House", lat: 32.76, lng: -117.01, radiusM: 200 },
    ]
    expect(nearHome(pins, HOUSE)).toHaveLength(1)
  })
})

describe("answerPlaceVisit for a person's place", () => {
  it("answers from the address on their page, never the map by name", async () => {
    setPlacePeople(() => [MARIE])
    setGeocodeForTests(async () => ({ name: "12 Elm Drive", ...HOUSE, radiusM: PLACE_RADIUS_M }))
    setPlaceSearchForTests(async () => {
      throw new Error("the map is not searched by name")
    })
    const said = await answerPlaceVisit("when did I last go to Marie's house?", [visit("2026-12-10", HOUSE.lat, HOUSE.lng, 600, 720)], [], NOW)
    expect(said).toMatch(/^Last at Marie Curie's house/)
  })
  it("asks for the address when nobody knows it, and waits", async () => {
    setPlacePeople(() => [])
    const said = await answerPlaceVisit("when did I last go to Marie's house?", [], [], NOW)
    expect(said).toMatch(/I don't know where Marie's house is yet/)
    expect(placeWaiting(NOW)).toMatchObject({ who: "Marie", what: "house" })
  })
  it("answers from an address just told", async () => {
    setPlacePeople(() => [])
    setGeocodeForTests(async () => ({ name: "x", ...HOUSE, radiusM: PLACE_RADIUS_M }))
    const said = await answerPlaceVisit("when did I last go to Marie's house?", [visit("2026-12-12", HOUSE.lat, HOUSE.lng, 600, 700)], [], NOW, { address: "12 Elm Drive" })
    expect(said).toMatch(/^Last at Marie's house \(12 Elm Drive\): yesterday/)
  })
})
