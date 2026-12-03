import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import { resetAllStores } from "@/tests/test-utils"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import {
  AREA_RADIUS_M,
  PLACE_RADIUS_M,
  answerPlaceFollowUp,
  answerPlaceVisit,
  askedPlace,
  placeAnswerSpot,
  homeCoord,
  matchPlace,
  placeSentence,
  placeStays,
  setPlaceSearchForTests,
  setReverseForTests,
  type PlacePin,
  type PlaceStay,
} from "./place-ask"

const NOW = new Date(2026, 11, 1, 8, 47)
const SPROUTS: PlacePin = { name: "Sprouts Farmers Market", lat: 32.7686, lng: -117.16961, radiusM: PLACE_RADIUS_M }
const BEACH: PlacePin = { name: "Ocean Beach", lat: 32.77158, lng: -117.21569, radiusM: AREA_RADIUS_M }

const stay = (over: Partial<PlaceStay> & Pick<PlaceStay, "date" | "penName">): PlaceStay => ({
  startMin: 17 * 60 + 41,
  endMin: 18 * 60 + 24,
  lat: null,
  lng: null,
  penId: over.penName,
  label: over.penName,
  ...over,
})

const entry = (over: Partial<TimeEntry> & Pick<TimeEntry, "date" | "penId">): TimeEntry =>
  ({ id: `${over.date}-${over.penId}-${over.startMin ?? 0}`, scopeId: "location", startMin: 0, endMin: 30, ...over }) as TimeEntry

describe("askedPlace", () => {
  it("reads the place out of a last-visit question, including a request to use coordinates", () => {
    expect(askedPlace("when did i last go to sprouts? use location data including coords.")).toBe("sprouts")
    expect(askedPlace("when was the last time i went to sprouts?")).toBe("sprouts")
    expect(askedPlace("when was the last time i went to the beach?")).toBe("beach")
    expect(askedPlace("when's the last time I was at mission beach")).toBe("mission beach")
    expect(askedPlace("can you tell me when I last went to the beach")).toBe("beach")
    expect(askedPlace("when was i last at target?")).toBe("target")
    expect(askedPlace("when was the last time i was at target")).toBe("target")
  })
  it("leaves other questions alone", () => {
    expect(askedPlace("when did i last shower?")).toBeNull()
    expect(askedPlace("when did i last see carl?")).toBeNull()
    expect(askedPlace("when did i last go to bed?")).toBeNull()
    expect(askedPlace("ive eaten meringues from whenever we went to sprouts")).toBeNull()
  })
})

describe("matchPlace", () => {
  const home = stay({ date: "2026-12-01", penName: "Home", lat: 32.7595, lng: -117.2167, startMin: 0, endMin: 400 })
  const sprouts = stay({ date: "2026-11-25", penName: "arrived", lat: 32.7687, lng: -117.1696, label: "arrived" })
  const strip = stay({ date: "2026-11-30", penName: "arrived", lat: 32.7665, lng: -117.2141, startMin: 15 * 60 + 2, endMin: 16 * 60 + 47, label: "arrived" })
  const named = stay({ date: "2026-09-14", penName: "mission beach", startMin: 16 * 60, endMin: 20 * 60, label: "mission beach" })

  it("finds Sprouts from the visit coordinate, not the pen name", () => {
    const hit = matchPlace("sprouts", [home, sprouts], [SPROUTS], homeCoord([home]))
    expect(hit.map((h) => h.stay.date)).toEqual(["2026-11-25"])
    expect(placeSentence("sprouts", hit, [SPROUTS], NOW)).toBe(
      "Last at Sprouts Farmers Market: Wed, Nov 25 (6 days ago), 5:41 PM–6:24 PM (43 min), at 32.76870, -117.16960.",
    )
  })

  it("finds the beach from a shoreline pin and does not count being home in Ocean Beach", () => {
    const hit = matchPlace("beach", [home, strip, named], [BEACH], homeCoord([home]))
    expect(hit.map((h) => h.stay.date).sort()).toEqual(["2026-09-14", "2026-11-30"])
    expect(placeSentence("beach", hit, [BEACH], NOW)).toMatch(/^Last at Ocean Beach: yesterday \(Mon, Nov 30\)/)
  })

  it("answers from a pen named the place when the map has nothing", () => {
    const hit = matchPlace("mission beach", [named], [], null)
    expect(placeSentence("mission beach", hit, [], NOW)).toMatch(/^Last at mission beach: Mon, Sep 14/)
  })

  it("says which store, by street and neighborhood, when the map gives them", () => {
    const target: PlacePin = { name: "Target", lat: 32.7687, lng: -117.1696, radiusM: PLACE_RADIUS_M, area: "3245 Sports Arena Blvd, Midway District, San Diego" }
    const hit = matchPlace("target", [home, sprouts], [target], homeCoord([home]))
    const said = placeSentence("target", hit, [target], NOW)
    expect(said).toMatch(/^Last at Target \(3245 Sports Arena Blvd, Midway District, San Diego\): Wed, Nov 25/)
    expect(placeAnswerSpot(said)).toEqual({ name: "Target", lat: 32.7687, lng: -117.1696 })
  })

  it("says so when the place is on the map and you have not been there", () => {
    expect(placeSentence("sprouts", [], [SPROUTS], NOW)).toMatch(/^No stop in your location history is near sprouts/)
  })
})

describe("answerPlaceVisit, loose form", () => {
  afterEach(() => setPlaceSearchForTests(null))
  it("lets 'when was I last in a good mood' go when no map place or pen matches", async () => {
    setPlaceSearchForTests(async () => [])
    expect(await answerPlaceVisit("when was i last in a good mood?", [], [], NOW)).toBeNull()
  })
})

describe("answerPlaceFollowUp", () => {
  const last = "Last at Target: Thu, Oct 29 (33 days ago), 4:51 PM–5:30 PM (39 min), at 32.77427, -117.17430."
  beforeEach(() =>
    setReverseForTests(async (lat, lng) => ({
      id: "x",
      name: "x",
      label: "x",
      lat,
      lng,
      source: "photon",
      parts: { house: "3245", street: "Sports Arena Boulevard", neighborhood: "Midway District", city: "San Diego", state: "California" },
    })),
  )
  afterEach(() => setReverseForTests(null))

  it("names the street and neighborhood of the stop just answered", async () => {
    expect(await answerPlaceFollowUp("which target was it? (what neighborhood)", last)).toBe(
      "That Target stop was at 3245 Sports Arena Boulevard, in Midway District, San Diego, California (32.77427, -117.17430).",
    )
    expect(await answerPlaceFollowUp("what neighborhood?", last)).toMatch(/Midway District/)
  })

  it("stays out when the last line was not a place answer, or the line is something else", async () => {
    expect(await answerPlaceFollowUp("which target was it?", "Logged: dishes")).toBeNull()
    expect(await answerPlaceFollowUp("ok thanks", last)).toBeNull()
    expect(await answerPlaceFollowUp("what should i eat tonight", last)).toBeNull()
  })
})

describe("placeStays", () => {
  it("reads the visit stamp and drops moves and transit", () => {
    const pens = [{ id: "h", name: "Home" }, { id: "a", name: "arrived" }, { id: "t", name: "Transit" }]
    const stays = placeStays(
      [
        entry({ date: "2026-11-25", penId: "a", startMin: 1061, endMin: 1104, generatedBy: { kind: "phone-sync", id: "location:visit:1:2:32.7687,-117.1696" } }),
        entry({ date: "2026-11-25", penId: "a", startMin: 1061, endMin: 1061, title: "arrived", generatedBy: { kind: "phone-sync", id: "location:visit:1:-:32.7688,-117.1695" } }),
        entry({ date: "2026-11-25", penId: "h", startMin: 1, endMin: 2, title: "moved ±40 m", generatedBy: { kind: "phone-sync", id: "location:pt:9:32.73,-117.25" } }),
        entry({ date: "2026-11-25", penId: "t", startMin: 1103, endMin: 1116, notes: "from Sprouts to Home", generatedBy: { kind: "phone-sync", id: "location:transit:1" } }),
      ],
      pens,
    )
    expect(stays).toHaveLength(2)
    expect(stays[0]).toMatchObject({ lat: 32.7687, lng: -117.1696, penName: "arrived" })
  })
})

describe("in chat", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    setPlaceSearchForTests(async () => [SPROUTS])
  })
  afterEach(() => setPlaceSearchForTests(null))

  it("answers the Sprouts question from the visit coordinate and does not log it", async () => {
    const state = useTimeTrackingStore.getState()
    useTimeTrackingStore.setState({
      entries: [
        entry({
          date: "2026-11-25",
          penId: "loc-home",
          startMin: 1061,
          endMin: 1104,
          generatedBy: { kind: "phone-sync", id: "location:visit:1:2:32.7687,-117.1696" },
        }),
      ],
      scopes: state.scopes.map((s) => (s.id === "location" ? { ...s, pens: s.pens.map((p) => (p.id === "loc-home" ? { ...p, name: "arrived" } : p)) } : s)),
    })
    const line = await sendToBim("when did i last go to sprouts? use location data including coords.", NOW, { llm: false })
    expect(line.route).toBe("LOCATION · code")
    expect(line.text).toContain("Sprouts Farmers Market")
    expect(line.text).toContain("32.76870, -117.16960")
    expect(line.text).not.toMatch(/^Logged/)
  })

  it("answers 'which one, what neighborhood' right after, from that stop", async () => {
    setReverseForTests(async (lat, lng) => ({ id: "x", name: "x", label: "x", lat, lng, source: "photon", parts: { street: "Midway Drive", neighborhood: "Midway District", city: "San Diego" } }))
    try {
      const last = "Last at Target: Thu, Oct 29 (33 days ago), 4:51 PM–5:30 PM (39 min), at 32.77427, -117.17430."
      const line = await sendToBim("which target was it? (what neighborhood)", NOW, { llm: false, lastBim: last })
      expect(line.route).toBe("LOCATION · follow-up · code")
      expect(line.text).toContain("Midway District")
    } finally {
      setReverseForTests(null)
    }
  })
})
