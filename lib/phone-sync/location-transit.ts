/**
 * lib/phone-sync/location-transit.ts — Transit legs from iPhone visits
 *
 * iOS reports a visit when you arrive somewhere and again when you leave. The
 * minutes between leaving one place and arriving at the next are a trip. This
 * file turns that gap into a Location block on a Transit pen, with the note
 * `from A to B`.
 *
 * Every leg goes on the one Transit pen. The mode is not guessed: a car, a
 * bus, a train and a plane can all look alike from two visits. Repaint a leg
 * onto a finer pen by hand. Speed still decides whether it is a leg at all:
 *  - kept: a plane-like leg (both ends airports and 100 km or more, or 150 km
 *    or more at 180 km/h or faster), or 12 to 180 km/h;
 *  - skipped: anything slower. It is a walk, or a stop iOS did not report,
 *    and a block would be a guess.
 *
 * Ids come from the two visits, so a re-read writes nothing new and a
 * deleted leg stays deleted. A leg that overlaps a Location block the person
 * painted is skipped; their block wins.
 */
import { formatLocalDateKey } from "@/lib/date-utils"
import type { TimeEntry } from "@/lib/time-entries"
import { phoneEntryId, phoneStamp } from "./ids"
import type { PhoneSyncSource } from "./types"

export type TransitMode = "car" | "plane"

export const TRANSIT_PEN_ID = "loc-transit"
/** Pens the guess used to write to (until 2026-11-30). Their auto rows move to Transit. */
export const OLD_TRANSIT_MODE_PEN_IDS: readonly string[] = ["loc-transit-car", "loc-transit-plane"]

const MIN_LEG_M = 1000
const CAR_MIN_KMH = 12
const PLANE_MIN_KMH = 180
const PLANE_MIN_KM = 150
const AIRPORT_PAIR_MIN_KM = 100
const MIN_LEG_MIN = 3
const MAX_CAR_MIN = 8 * 60
const MAX_PLANE_MIN = 24 * 60
const DAY_MIN = 1440

export interface TransitStop {
  at: number
  lat: number
  lon: number
}

export interface TransitLeg {
  /** Stable source id: both visits. */
  sourceId: string
  from: TransitStop
  to: TransitStop
  mode: TransitMode
  km: number
}

interface VisitLike {
  type: "point" | "visit"
  arriveAt?: number
  departAt?: number
  lat: number
  lon: number
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

/** Car, plane, or null (too slow, too short, or too long to call). Pure. */
export function transitModeFor(km: number, minutes: number, airports: { from: boolean; to: boolean }): TransitMode | null {
  if (km * 1000 < MIN_LEG_M || minutes < MIN_LEG_MIN) return null
  const kmh = km / (minutes / 60)
  const plane = (airports.from && airports.to && km >= AIRPORT_PAIR_MIN_KM) || (km >= PLANE_MIN_KM && kmh >= PLANE_MIN_KMH)
  if (plane) return minutes <= MAX_PLANE_MIN ? "plane" : null
  if (kmh >= CAR_MIN_KMH && kmh < PLANE_MIN_KMH && minutes <= MAX_CAR_MIN) return "car"
  return null
}

const coordKey = (s: { lat: number; lon: number }) => `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`

/**
 * Each leave followed directly by an arrive, by time. A second leave before
 * any arrive means a visit went missing, so the earlier leave pairs with
 * nothing. Pure.
 */
export function transitLegs(events: readonly VisitLike[], isAirport: (lat: number, lon: number) => boolean): TransitLeg[] {
  const marks: { kind: "leave" | "arrive"; stop: TransitStop }[] = []
  const seen = new Set<string>()
  for (const e of events) {
    if (e.type !== "visit") continue
    const stop = (at: number) => ({ at, lat: e.lat, lon: e.lon })
    // A closed visit repeats its arrival; keep each mark once.
    if (e.arriveAt !== undefined) {
      const k = `a:${e.arriveAt}:${coordKey(e)}`
      if (!seen.has(k)) marks.push({ kind: "arrive", stop: stop(e.arriveAt) }), seen.add(k)
    }
    if (e.departAt !== undefined) {
      const k = `l:${e.departAt}:${coordKey(e)}`
      if (!seen.has(k)) marks.push({ kind: "leave", stop: stop(e.departAt) }), seen.add(k)
    }
  }
  marks.sort((a, b) => a.stop.at - b.stop.at || (a.kind === "leave" ? -1 : 1))
  const legs: TransitLeg[] = []
  for (let i = 0; i + 1 < marks.length; i++) {
    const a = marks[i]
    const b = marks[i + 1]
    if (a.kind !== "leave" || b.kind !== "arrive") continue
    const km = distanceKm(a.stop, b.stop)
    const minutes = (b.stop.at - a.stop.at) / 60000
    const mode = transitModeFor(km, minutes, { from: isAirport(a.stop.lat, a.stop.lon), to: isAirport(b.stop.lat, b.stop.lon) })
    if (!mode) continue
    legs.push({ sourceId: `transit:${a.stop.at}:${coordKey(a.stop)}>${b.stop.at}:${coordKey(b.stop)}`, from: a.stop, to: b.stop, mode, km })
  }
  return legs
}

const AIRPORT_RE = /\bairport\b|\baeropuerto\b|\baéroport\b|\bflughafen\b|\bintl\b|\binternational\b.*\b(air|field)\b/i

/** A place name that reads as an airport. Pure. */
export const isAirportName = (name: string | undefined | null): boolean => !!name && AIRPORT_RE.test(name)

/** One leg as Location rows, split at midnight. Pure. */
export function transitLegEntries(
  leg: TransitLeg,
  opts: { source: PhoneSyncSource; scopeId: string; penId: string; note: string },
): TimeEntry[] {
  const stamp = phoneStamp(opts.source, leg.sourceId)
  const spanId = phoneEntryId(opts.source, leg.sourceId)
  const out: TimeEntry[] = []
  let cursor = leg.from.at
  let part = 0
  while (cursor < leg.to.at && part < 3) {
    const d = new Date(cursor)
    const startMin = d.getHours() * 60 + d.getMinutes()
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
    const sliceEnd = Math.min(leg.to.at, next)
    const e = new Date(sliceEnd)
    let endMin = sliceEnd === next ? DAY_MIN : e.getHours() * 60 + e.getMinutes() + (e.getSeconds() || e.getMilliseconds() ? 1 : 0)
    if (endMin <= startMin) endMin = Math.min(startMin + 1, DAY_MIN)
    out.push({
      id: phoneEntryId(opts.source, leg.sourceId, part),
      date: formatLocalDateKey(d),
      scopeId: opts.scopeId,
      penId: opts.penId,
      startMin: Math.min(startMin, DAY_MIN - 1),
      endMin,
      notes: opts.note,
      spanId,
      generatedBy: stamp,
    })
    cursor = sliceEnd
    part++
  }
  return out
}
