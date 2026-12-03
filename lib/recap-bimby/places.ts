/**
 * lib/recap-bimby/places.ts — Where the day went, in plain words
 *
 * The phone's Location rows are noisy: pings ("moved ±1414 m"), an "arrived" instant beside every visit block,
 * and pens named "arrived", "visit" or "32.774,-117.173". `placeStops` reads only the stays and legs, keyed by the
 * spot the phone stamped (150 m is one place, near the Home pen is Home), and merges what runs on at one place.
 * `namePlaces` names each place once from the map (Photon reverse, the directory the address search uses): a
 * shop or a shopping center by its name, else the street, always with the neighborhood. A pen the person named
 * keeps its name. With the map offline, the pen's saved address or the coordinates stand in.
 *
 * Pure aside from `photonPlace`.
 */

import { cached, TTL } from "@/lib/api-cache"
import { haversineMeters } from "@/lib/pen-place"
import type { Evidence } from "@/lib/day-log-bimby/types"
import type { PlaceName, RecapPlaces, RecapStop } from "./types"

type Spot = { lat: number; lng: number }

/** One place: same building or lot, with phone drift. Matches `REUSE_METERS` in apply-gps.ts. */
export const SAME_PLACE_M = 150
/** An "arrived" instant this close to a stay's start at that place is that stay's arrival. */
const ARRIVAL_SLACK_MIN = 5

const NAMED_COORD = /^\s*-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/
/** Pen names the phone made, not the person: they say nothing about where. */
export const junkPen = (name: string | undefined): boolean =>
  !name?.trim() || NAMED_COORD.test(name) || /^(?:arrived|left|visit|moved\b.*|on the move|transit|unknown|location)$/i.test(name.trim())
const isHomePen = (name: string | undefined) => /^home$/i.test(name?.trim() ?? "")

function average(spots: Spot[]): Spot | undefined {
  if (!spots.length) return undefined
  return { lat: spots.reduce((n, s) => n + s.lat, 0) / spots.length, lng: spots.reduce((n, s) => n + s.lng, 0) / spots.length }
}

/** The stays and legs of one day, in order, with the pings set aside. */
export function placeStops(ev: readonly Evidence[]): RecapPlaces {
  const rows = ev.filter((e) => e.source === "place" && e.startMin !== null)
  const home = average(rows.filter((e) => isHomePen(e.pen) && e.spot && !e.leg).map((e) => e.spot!))
  const clusters: { key: string; spot: Spot; pen?: string; address?: string }[] = []

  const keyOf = (spot: Spot | undefined, pen: string | undefined, address?: string): string | null => {
    if (isHomePen(pen)) return "home"
    if (spot && home && haversineMeters(spot, home) <= SAME_PLACE_M) return "home"
    if (spot) {
      const near = clusters.find((c) => haversineMeters(spot, c.spot) <= SAME_PLACE_M)
      if (near) {
        if (!junkPen(pen) && !near.pen) near.pen = pen
        if (address && !near.address) near.address = address
        return near.key
      }
      const key = `p${clusters.length + 1}`
      clusters.push({ key, spot, ...(!junkPen(pen) ? { pen } : {}), ...(address ? { address } : {}) })
      return key
    }
    return junkPen(pen) ? null : `pen:${pen!.trim().toLowerCase()}`
  }

  const pings = rows.filter((e) => e.ping && !e.leg).map((e) => e.n)
  const raw: RecapStop[] = []
  for (const e of rows) {
    if (e.ping && !e.leg) continue
    if (e.leg) {
      const from = e.leg.from ? keyOf(e.leg.from, undefined) : null
      const to = e.leg.to ? keyOf(e.leg.to, undefined) : null
      raw.push({ kind: "leg", refs: [e.n], startMin: e.startMin!, ...(e.endMin !== undefined ? { endMin: e.endMin } : {}), key: "", pen: e.pen ?? "", ...(from ? { from } : {}), ...(to ? { to } : {}), ...(!e.leg.from && !e.leg.to ? { said: e.what } : {}) })
      continue
    }
    const key = keyOf(e.spot, e.pen, e.penAddress)
    if (!key) continue
    raw.push({ kind: "stay", refs: [e.n], startMin: e.startMin!, ...(e.endMin !== undefined && e.endMin > e.startMin! ? { endMin: e.endMin } : {}), key, pen: e.pen ?? "" })
  }
  raw.sort((a, b) => a.startMin - b.startMin || (b.endMin ?? b.startMin) - (a.endMin ?? a.startMin))

  // An "arrived" instant beside a stay at the same place is that stay.
  const stays = raw.filter((s) => s.kind === "stay")
  const kept = raw.filter((s) => {
    if (s.kind !== "stay" || s.endMin !== undefined) return true
    const twin = stays.find((o) => o !== s && o.key === s.key && o.endMin !== undefined && s.startMin >= o.startMin - ARRIVAL_SLACK_MIN && s.startMin <= o.endMin)
    if (twin) twin.refs.push(...s.refs)
    return !twin
  })

  // Runs at one place, with nothing elsewhere between, are one stay: arrived home 16:50, Home rows until 24:00.
  const stops: RecapStop[] = []
  for (const s of kept) {
    const last = stops[stops.length - 1]
    if (last && s.kind === "stay" && last.kind === "stay" && last.key === s.key) {
      last.refs.push(...s.refs)
      last.endMin = Math.max(last.endMin ?? last.startMin, s.endMin ?? s.startMin)
      continue
    }
    stops.push({ ...s, refs: [...s.refs] })
  }
  for (const s of stops) s.refs.sort((a, b) => a - b)

  const places: RecapPlaces["places"] = {}
  if (stops.some((s) => s.key === "home" || s.from === "home" || s.to === "home")) places.home = { name: "Home", home: true, ...(home ? { spot: home } : {}) }
  for (const c of clusters) places[c.key] = { name: c.pen ?? "", spot: c.spot, ...(c.pen ? { penNamed: true } : {}), ...(c.address ? { address: c.address } : {}) }
  for (const s of stops) if (s.key.startsWith("pen:") && !places[s.key]) places[s.key] = { name: s.pen, penNamed: true }
  return { stops, places, pings }
}

// ------------------------------------------------------------------ naming

export type PlaceLookup = (spot: Spot) => Promise<PlaceName | null>

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] }
  properties?: {
    name?: string
    osm_key?: string
    osm_value?: string
    type?: string
    housenumber?: string
    street?: string
    locality?: string
    district?: string
    city?: string
    extent?: [number, number, number, number]
  }
}

const POI_KEYS = new Set(["amenity", "shop", "leisure", "tourism", "natural", "office", "healthcare", "craft", "historic", "aeroway", "railway", "public_transport"])
const CENTER_VALUES = /^(?:retail|commercial|mall|marketplace|park|beach|university|college|school|hospital|stadium)$/
/** A named shop or park this close is where the phone was. */
const POI_M = 80

const inside = (spot: Spot, extent?: [number, number, number, number]) => {
  if (!extent) return false
  const [w, n, e, s] = extent
  return spot.lng >= Math.min(w, e) && spot.lng <= Math.max(w, e) && spot.lat >= Math.min(n, s) && spot.lat <= Math.max(n, s)
}

/** The plain name of a spot from map features near it: a shopping center, else a shop or park, else the street. */
export function pickPlace(spot: Spot, features: readonly PhotonFeature[]): PlaceName | null {
  const near = features
    .map((f) => {
      const c = f.geometry?.coordinates
      return { p: f.properties ?? {}, d: c ? haversineMeters(spot, { lat: c[1], lng: c[0] }) : Infinity }
    })
    .sort((a, b) => a.d - b.d)
  if (!near.length) return null
  const center = near.find(({ p }) => p.name && CENTER_VALUES.test(p.osm_value ?? "") && inside(spot, p.extent))
  const poi = near.find(({ p, d }) => p.name && POI_KEYS.has(p.osm_key ?? "") && d <= POI_M && p !== center?.p)
  const street = near.find(({ p }) => p.osm_key === "highway" && p.name)?.p.name ?? near.find(({ p }) => p.street)?.p.street
  const first = near.find(({ p }) => p.locality || p.district || p.city)?.p ?? {}
  const area = [first.locality, first.district, first.city].filter((x, i, all): x is string => !!x && all.indexOf(x) === i).join(", ")
  const name = center?.p.name ?? poi?.p.name ?? street
  if (!name) return area ? { name: area } : null
  const where = [center && poi ? `by ${poi.p.name}` : "", street && street !== name ? street : "", area].filter(Boolean).join(", ")
  return { name, ...(where ? { where } : {}) }
}

/** Photon reverse, cached per spot (about 11 m). Null when the map does not answer in 5 s. */
export async function photonPlace(spot: Spot): Promise<PlaceName | null> {
  return cached(`recap-place:${spot.lat.toFixed(4)},${spot.lng.toFixed(4)}`, TTL.PLACE, async () => {
    try {
      const url = `https://photon.komoot.io/reverse?lat=${spot.lat}&lon=${spot.lng}&lang=en&limit=8`
      const res = await fetch(url, typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? { signal: AbortSignal.timeout(5000) } : undefined)
      if (!res.ok) return null
      const data = (await res.json()) as { features?: PhotonFeature[] }
      return pickPlace(spot, data.features ?? [])
    } catch {
      return null
    }
  })
}

let lookup: PlaceLookup = photonPlace

/** Tests stub the map. Pass null to restore Photon. */
export function setPlaceLookupForTests(next: PlaceLookup | null): void {
  lookup = next ?? photonPlace
}

/** Name every place once. A pen the person named keeps its name; the map adds where it is. */
export async function namePlaces(p: RecapPlaces, find: PlaceLookup = lookup): Promise<RecapPlaces> {
  const places = { ...p.places }
  await Promise.all(
    Object.entries(places).map(async ([key, place]) => {
      const found = place.spot ? await find(place.spot).catch(() => null) : null
      const saved = place.address?.split(",").map((s) => s.trim()).filter(Boolean) ?? []
      if (place.home) {
        // Home keeps its name; the map only says the street and the neighborhood.
        if (found) places[key] = { ...place, where: [found.name, found.where?.replace(/^by [^,]+,\s*/, "")].filter(Boolean).join(", ") }
        return
      }
      if (place.penNamed && place.name) {
        places[key] = { ...place, ...(found ? { where: [found.name !== place.name ? found.name : "", found.where ?? ""].filter(Boolean).join(", ") } : saved.length ? { where: saved.slice(0, 3).join(", ") } : {}) }
        return
      }
      if (found) places[key] = { ...place, name: found.name, ...(found.where ? { where: found.where } : {}) }
      else if (saved.length) places[key] = { ...place, name: saved[0]!, ...(saved.length > 1 ? { where: saved.slice(1, 4).join(", ") } : {}) }
      else if (place.spot) places[key] = { ...place, name: `near ${place.spot.lat.toFixed(4)}, ${place.spot.lng.toFixed(4)}` }
    }),
  )
  return { ...p, places }
}
