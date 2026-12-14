/**
 * lib/phone-sync/place-ask.ts — "When did I last go to Sprouts?" from iPhone coordinates
 *
 * Location rows keep the spot in the phone-sync stamp (`location:visit:…:lat,lon`)
 * and, when a pen was filed, on `TrackPen.place`. Pen names are often "arrived"
 * or a coordinate, so a word search never sees Sprouts. This looks the place up
 * near home (Photon, the same directory the address search uses) and matches
 * visit coordinates. A pen whose own name is the place matches too. A stay at
 * the Home pen is home, so living in Ocean Beach is not "went to the beach."
 *
 * Pure aside from `searchPlacePins`. The chat lane is `place-visit`.
 */
import { cached, TTL } from "@/lib/api-cache"
import { reverseGeocode } from "@/lib/geo-address"
import { coordFromPenName, haversineMeters, isFiniteCoord, type PenPlace } from "@/lib/pen-place"
import type { TimeEntry } from "@/lib/time-entries"
import { searchAddresses } from "@/lib/geo-address"
import { personByName, readPersonPlace, type PersonPlace, type PlacePerson } from "./person-place"

/** A shop door, with phone GPS drift. */
export const PLACE_RADIUS_M = 200
/** A beach is a shore, not a door. */
export const AREA_RADIUS_M = 700
/** Stops shorter than this are a pass, used only when nothing longer matches. */
const MIN_STAY_MIN = 8
/** Within this of the Home pen's visits, you are home. */
const HOME_M = 150
/** A map hit farther than this from home is another town's place of the same name ("Marie's House" in Croatia). */
export const FAR_M = 150_000

const VISIT_STAMP = /^location:visit:[^:]*:[^:]*:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/
const PLACE_Q =
  /(?:when(?:'s| is| was| did)\s+(?:the\s+)?last\s+time\s+(?:that\s+)?(?:i|we)\s+(?:went|was|were|go(?:ne)?|got|visited|stopped)|when\s+(?:did\s+)?(?:i|we)\s+last\s+(?:go|went|get|visit|stop)|last\s+time\s+(?:i|we)\s+(?:went|was|were|visited|got|stopped)|when\s+(?:was|were)\s+(?:i|we)\s+last\s+(?:at|in|by)\b)\b/i
/** "when was I last at Target" reads like "when was I last in a good mood"; it is answered only when the map or a pen knows the place. */
const LOOSE_Q = /when\s+(?:was|were)\s+(?:i|we)\s+last\s+(?:at|in|by)\b/i
const NOT_A_PLACE = /^(?:bed|sleep|shower|bathroom)$/i

export interface PlaceStay {
  date: string
  startMin: number
  endMin: number
  lat: number | null
  lng: number | null
  penId: string
  penName: string
  /** Pen name plus address and parts, for a word match. */
  label: string
}

export interface PlacePin {
  name: string
  lat: number
  lng: number
  radiusM: number
  /** Street and neighborhood, so "Target" says which Target. */
  area?: string
}

export interface PlacePen {
  id: string
  name: string
  place?: PenPlace
}

/** The place in "when did I last go to Sprouts?" Null when the line is not that question. */
export function askedPlace(text: string): string | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (!PLACE_Q.test(t)) return null
  const cut = t.split(/\?|\b(?:use|including|with|from)\b/i)[0] ?? ""
  const m = /(?:go|went|gone|get|got|visit(?:ed)?|was|were|stop(?:ped)?|last)\s+(?:by|at|to|in|into)\s+(.+)$/i.exec(cut.trim())
  if (!m) return null
  const place = m[1]!.replace(/[?.!,]+$/g, "").replace(/^(?:the|a|an)\s+/i, "").trim()
  if (place.length < 2 || NOT_A_PLACE.test(place)) return null
  return place
}

function penLabel(pen: PlacePen | undefined): string {
  if (!pen) return ""
  const parts = pen.place?.parts
  return [pen.name, pen.place?.address, parts?.neighborhood, parts?.street, parts?.city, ...(pen.place?.coords ?? []).map((c) => c.label)]
    .filter(Boolean)
    .join(" ")
}

function spotOf(entry: TimeEntry, pen: PlacePen | undefined): { lat: number; lng: number } | null {
  const stamp = VISIT_STAMP.exec(entry.generatedBy?.id ?? "")
  if (stamp) return { lat: Number(stamp[1]), lng: Number(stamp[2]) }
  const place = pen?.place
  if (place && isFiniteCoord(place.lat, place.lng)) return { lat: place.lat!, lng: place.lng! }
  const named = pen ? coordFromPenName(pen.name) : null
  if (named) return named
  const extra = place?.coords?.find((c) => isFiniteCoord(c.lat, c.lng))
  return extra ? { lat: extra.lat, lng: extra.lng } : null
}

/** Location stays worth searching. Moves, transit legs, and "On the move" are left out. */
export function placeStays(entries: readonly TimeEntry[], pens: readonly PlacePen[]): PlaceStay[] {
  const byId = new Map(pens.map((p) => [p.id, p]))
  const out: PlaceStay[] = []
  for (const e of entries) {
    if (e.scopeId !== "location") continue
    const id = e.generatedBy?.id ?? ""
    if (id.startsWith("location:pt:") || id.startsWith("location:transit:")) continue
    if (/^moved\b/i.test(e.title ?? "") || /^from\s/i.test(e.notes ?? "")) continue
    const pen = byId.get(e.penId)
    if (pen && /^(?:on the move|transit)$/i.test(pen.name.trim())) continue
    const spot = spotOf(e, pen)
    out.push({
      date: e.date,
      startMin: e.startMin,
      endMin: e.endMin,
      lat: spot?.lat ?? null,
      lng: spot?.lng ?? null,
      penId: e.penId,
      penName: pen?.name ?? e.penId,
      label: penLabel(pen),
    })
  }
  return out
}

/** The Home pen's visits, averaged. Null when home has no coordinates. */
export function homeCoord(stays: readonly PlaceStay[]): { lat: number; lng: number } | null {
  const home = stays.filter((s) => /^home$/i.test(s.penName) && s.lat != null && s.lng != null)
  if (!home.length) return null
  const lat = home.reduce((n, s) => n + s.lat!, 0) / home.length
  const lng = home.reduce((n, s) => n + s.lng!, 0) / home.length
  return { lat, lng }
}

const tokensOf = (query: string) => (query.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [query.toLowerCase()]).filter((w) => w !== "the")

function atHome(stay: PlaceStay, home: { lat: number; lng: number } | null): boolean {
  if (!home || stay.lat == null || stay.lng == null) return /^home$/i.test(stay.penName)
  return haversineMeters({ lat: stay.lat, lng: stay.lng }, home) <= HOME_M
}

function nameHit(query: string, stay: PlaceStay): boolean {
  const tokens = tokensOf(query)
  if (!tokens.length) return false
  // "beach" is the shore. A neighborhood in the address ("Ocean Beach" on a house) is not it.
  const generic = tokens.length === 1 && tokens[0] === "beach"
  const hay = (generic ? stay.penName : `${stay.penName} ${stay.label}`).toLowerCase()
  return tokens.every((t) => hay.includes(t))
}

interface Ranked {
  stay: PlaceStay
  where: string
  area?: string
}

/** Stays at the place: a mapped pin within its radius, or a pen named it. Home stays count only for "home". */
export function matchPlace(query: string, stays: readonly PlaceStay[], pins: readonly PlacePin[], home: { lat: number; lng: number } | null): Ranked[] {
  const askingHome = /^home$/i.test(query.trim())
  const out: Ranked[] = []
  for (const stay of stays) {
    if (atHome(stay, home) && !askingHome) continue
    let where: string | null = null
    let area: string | undefined
    let best = Infinity
    if (stay.lat != null && stay.lng != null) {
      for (const pin of pins) {
        const d = haversineMeters({ lat: stay.lat, lng: stay.lng }, pin)
        if (d <= pin.radiusM && d < best) {
          best = d
          where = pin.name
          area = pin.area
        }
      }
    }
    if (!where && nameHit(query, stay)) where = stay.penName
    if (where) out.push({ stay, where, ...(area ? { area } : {}) })
  }
  return out
}

const clock = (min: number) => {
  const h = Math.floor(min / 60) % 24
  const m = min % 60
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}

const lengthOf = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`)

function whenLabel(date: string, now: Date): string {
  const d = new Date(`${date}T12:00:00`)
  const nice = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  const days = Math.round((today.getTime() - d.getTime()) / 86400000)
  if (days <= 0) return `today (${nice})`
  if (days === 1) return `yesterday (${nice})`
  return `${nice} (${days} days ago)`
}

function coordText(stay: PlaceStay): string {
  return stay.lat != null && stay.lng != null ? `, at ${stay.lat.toFixed(5)}, ${stay.lng.toFixed(5)}` : ""
}

/** The sentence for the latest real stop, or a pass when that is all the history has. */
export function placeSentence(query: string, ranked: readonly Ranked[], pins: readonly PlacePin[], now: Date): string {
  const real = ranked.filter((r) => r.stay.endMin - r.stay.startMin >= MIN_STAY_MIN)
  const pool = real.length ? real : ranked
  const hit = [...pool].sort((a, b) => b.stay.date.localeCompare(a.stay.date) || b.stay.endMin - a.stay.endMin || b.stay.startMin - a.stay.startMin)[0]
  if (!hit) {
    if (!pins.length) return `No location pen is named ${query}, and I couldn't find that place on the map near your coordinates.`
    const listed = pins
      .slice(0, 3)
      .map((p) => `${p.name} (${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`)
      .join("; ")
    return `No stop in your location history is near ${query}. Looked up ${listed}.`
  }
  const span = hit.stay.endMin > hit.stay.startMin ? `${clock(hit.stay.startMin)}–${clock(hit.stay.endMin)} (${lengthOf(hit.stay.endMin - hit.stay.startMin)})` : clock(hit.stay.startMin)
  const day = whenLabel(hit.stay.date, now)
  const where = hit.area ? `${hit.where} (${hit.area})` : hit.where
  if (!real.length) return `You only passed ${where}, last ${day} at ${span}${coordText(hit.stay)}. No stop of ${MIN_STAY_MIN} minutes or more.`
  return `Last at ${where}: ${day}, ${span}${coordText(hit.stay)}.`
}

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] }
  properties?: { name?: string; osm_value?: string; city?: string; street?: string; housenumber?: string; district?: string; locality?: string }
}

async function photon(q: string, near: { lat: number; lng: number } | null, limit: number, osmTag?: string): Promise<PlacePin[]> {
  const bias = near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ""
  const key = `place-ask:${q}:${bias}:${limit}:${osmTag ?? ""}`
  return cached(key, TTL.PLACE, async () => {
    try {
      const url = new URL("https://photon.komoot.io/api/")
      url.searchParams.set("q", q)
      url.searchParams.set("limit", String(limit))
      url.searchParams.set("lang", "en")
      if (near) {
        url.searchParams.set("lat", String(near.lat))
        url.searchParams.set("lon", String(near.lng))
      }
      if (osmTag) url.searchParams.set("osm_tag", osmTag)
      const res = await fetch(url.toString())
      if (!res.ok) return []
      const data = (await res.json()) as { features?: PhotonFeature[] }
      const pins: PlacePin[] = []
      for (const f of data.features ?? []) {
        const coords = f.geometry?.coordinates
        const name = f.properties?.name?.trim()
        if (!coords || coords.length < 2 || !name) continue
        const kind = f.properties?.osm_value ?? ""
        const area = kind === "beach" || /\bbeach\b/i.test(name)
        const p = f.properties ?? {}
        const street = [p.housenumber, p.street].filter(Boolean).join(" ")
        const where = [street, p.district || p.locality, p.city].filter((x, i, all) => x && all.indexOf(x) === i).join(", ")
        pins.push({ name, lat: coords[1]!, lng: coords[0]!, radiusM: area ? AREA_RADIUS_M : PLACE_RADIUS_M, ...(where ? { area: where } : {}) })
      }
      return pins
    } catch {
      return []
    }
  })
}

/** Mapped places for the query, biased to home. "beach" is shorelines, not streets named Beach. */
export async function searchPlacePins(query: string, near: { lat: number; lng: number } | null): Promise<PlacePin[]> {
  const tokens = tokensOf(query)
  if (tokens.length === 1 && tokens[0] === "beach") {
    const shores = await photon("beach", near, 20, "natural:beach")
    return shores.filter((p) => /\bbeach\b/i.test(p.name))
  }
  const hits = await photon(query, near, 8)
  return nearHome(hits.filter((p) => tokens.every((t) => p.name.toLowerCase().includes(t))), near)
}

/** Pins within `FAR_M` of home. With no home known, every pin stays. */
export function nearHome(pins: readonly PlacePin[], near: { lat: number; lng: number } | null): PlacePin[] {
  return near ? pins.filter((p) => haversineMeters(p, near) <= FAR_M) : [...pins]
}

let placeSearch = searchPlacePins

/** Tests stub the map lookup. Pass null to restore Photon. */
export function setPlaceSearchForTests(next: typeof searchPlacePins | null): void {
  placeSearch = next ?? searchPlacePins
}

/**
 * The reply, or null when the line is not a last-place question.
 * `today` defaults to now so a date-only caller still says "6 days ago".
 */
export interface PlaceVisitSnapshot {
  place: string
  date: string
  startMin: number
  endMin: number
  lat: number | null
  lng: number | null
}

/** The stay the last place answer named. Used by “save that visit as a block”. */
let lastVisit: PlaceVisitSnapshot | null = null

export function lastPlaceVisitSnapshot(): PlaceVisitSnapshot | null {
  return lastVisit
}

export function resetLastPlaceVisitForTests(): void {
  lastVisit = null
}

const SAVE_VISIT = /\bsave\b[\s\S]{0,48}\bvisit\b/i

function visitLogLine(v: PlaceVisitSnapshot): string {
  const at = v.endMin > v.startMin ? `${clock(v.startMin)} - ${clock(v.endMin)}` : `at ${clock(v.startMin)}`
  return `log: ${v.place} ${at}`
}

/**
 * After a place-visit answer: “save that visit as a block” paints the same stop on Tracking.
 * `send` is the chat executor (`location:` / `log:`).
 */
export async function trySavePlaceVisit(
  text: string,
  lastBim: string | undefined,
  send: (cmd: string, when: Date) => Promise<{ status: string; reply?: string }>,
  now: Date,
): Promise<string | null> {
  if (!SAVE_VISIT.test(text) || !placeAnswerSpot(lastBim)) return null
  const snap = lastVisit
  if (!snap) return `I don't have the visit to save yet. Ask when you last went somewhere, then say to save that visit.`
  const when = new Date(`${snap.date}T12:00:00`)
  when.setHours(Math.floor(snap.startMin / 60), snap.startMin % 60, 0, 0)
  const result = await send(visitLogLine(snap), when)
  return result.reply ?? `Saved ${snap.place} on ${snap.date}.`
}

/** People with the addresses on their pages. Tests stub it. */
let placePeople: () => PlacePerson[] = () => []

/** The People reader (`bim-chat-lane-bodies.ts` sets the store one). Pass null to read nobody. */
export function setPlacePeople(next: (() => PlacePerson[]) | null): void {
  placePeople = next ?? (() => [])
}

/** A person's place BIM asked about and waits on: "Where is Marie's house?". */
export interface PlaceWait extends PersonPlace {
  /** The question that asked, to answer again once the address is told. */
  question: string
  at: number
}

let waitingPlace: PlaceWait | null = null
/** How long the ask waits for the address. */
export const PLACE_WAIT_MS = 30 * 60_000

export function placeWaiting(now: Date): PlaceWait | null {
  return waitingPlace && now.getTime() - waitingPlace.at <= PLACE_WAIT_MS ? waitingPlace : null
}

export function clearPlaceWait(): void {
  waitingPlace = null
}

let geocode = async (address: string, near: { lat: number; lng: number } | null): Promise<PlacePin | null> => {
  const hits = await searchAddresses(address, near, 3).catch(() => [])
  const hit = nearHome(hits.map((h) => ({ name: h.label || h.name, lat: h.lat, lng: h.lng, radiusM: PLACE_RADIUS_M })), near)[0]
  return hit ?? null
}

/** Tests stub the address lookup. Pass null to restore Photon. */
export function setGeocodeForTests(next: typeof geocode | null): void {
  geocode = next ?? (async (address, near) => {
    const hits = await searchAddresses(address, near, 3).catch(() => [])
    return nearHome(hits.map((h) => ({ name: h.label || h.name, lat: h.lat, lng: h.lng, radiusM: PLACE_RADIUS_M })), near)[0] ?? null
  })
}

/**
 * The pin for a person's place: the coordinates on their page, or their address looked up near home.
 * `told` is an address said just now, before it is on their page.
 */
async function personPin(place: PersonPlace, home: { lat: number; lng: number } | null, told?: string): Promise<{ pin: PlacePin | null; address: string | null; person: PlacePerson | null }> {
  const person = personByName(place.who, placePeople())
  const address = told ?? person?.address ?? null
  const label = `${person?.title ?? place.who}'s ${place.what}`
  if (!told && person?.lat != null && person.lng != null) return { pin: { name: label, lat: person.lat, lng: person.lng, radiusM: PLACE_RADIUS_M, ...(address ? { area: address } : {}) }, address, person }
  if (!address) return { pin: null, address: null, person }
  const found = await geocode(address, home)
  return { pin: found ? { ...found, name: label, area: address } : null, address, person }
}

export async function answerPlaceVisit(
  text: string,
  entries: readonly TimeEntry[],
  pens: readonly PlacePen[],
  now: Date,
  opts: { /** An address just told for the person's place the question names. */ address?: string } = {},
): Promise<string | null> {
  const query = askedPlace(text)
  if (!query) return null
  const stays = placeStays(entries, pens)
  const home = homeCoord(stays)
  const owned = readPersonPlace(query)
  let pins: PlacePin[]
  if (owned) {
    // A person's place is on their page, never the public map by name.
    const { pin, address, person } = await personPin(owned, home, opts.address)
    if (!address) {
      waitingPlace = { ...owned, question: text, at: now.getTime() }
      const who = person?.title ?? owned.who
      return `I don't know where ${who}'s ${owned.what} is yet${person ? "" : `, and ${who} is not in People I Know`}. What's the address? I'll keep it on ${who}'s page and look again.`
    }
    if (!pin) return `I couldn't find ${address} on the map near home, so I can't match it to your location history. Check the address and tell me again.`
    pins = [pin]
    waitingPlace = null
  } else pins = await placeSearch(query, home)
  const ranked = matchPlace(query, stays, pins, home)
  if (!ranked.length && !pins.length && LOOSE_Q.test(text)) return null
  const real = ranked.filter((r) => r.stay.endMin - r.stay.startMin >= MIN_STAY_MIN)
  const pool = real.length ? real : ranked
  const hit = [...pool].sort((a, b) => b.stay.date.localeCompare(a.stay.date) || b.stay.endMin - a.stay.endMin || b.stay.startMin - a.stay.startMin)[0]
  if (hit)
    lastVisit = {
      place: query,
      date: hit.stay.date,
      startMin: hit.stay.startMin,
      endMin: hit.stay.endMin,
      lat: hit.stay.lat,
      lng: hit.stay.lng,
    }
  return placeSentence(query, ranked, pins, now)
}

/** BIM's last place answer: the place and the stop's coordinates. Null when that line was not one. */
export function placeAnswerSpot(line: string | undefined): { name: string; lat: number; lng: number } | null {
  const head = /^(?:Last at|You only passed) ([^:(]+?)(?: \(|:|, last)/.exec(line ?? "")
  const at = /\bat (-?\d+\.\d{3,}), (-?\d+\.\d{3,})\./.exec(line ?? "")
  if (!head || !at) return null
  return { name: head[1]!.trim(), lat: Number(at[1]), lng: Number(at[2]) }
}

const FOLLOW_Q = /^\s*(?:which|what|where)\b/i
const FOLLOW_ABOUT = /\b(?:one|it|that|neighbou?rhood|area|address|street|part of town|location|store|branch|exactly|city)\b/i

let reverse = reverseGeocode

/** Tests stub the reverse lookup. Pass null to restore Photon. */
export function setReverseForTests(next: typeof reverseGeocode | null): void {
  reverse = next ?? reverseGeocode
}

/**
 * "which Target was it? what neighborhood?" right after a place answer: the stop's own coordinates,
 * looked up on the map. Null when the last BIM line was not a place answer or this is not that question.
 */
export async function answerPlaceFollowUp(text: string, lastBim: string | undefined): Promise<string | null> {
  const spot = placeAnswerSpot(lastBim)
  if (!spot || text.length > 160 || !FOLLOW_Q.test(text)) return null
  const named = spot.name.toLowerCase().split(/\s+/).some((w) => w.length > 2 && text.toLowerCase().includes(w))
  if (!named && !FOLLOW_ABOUT.test(text)) return null
  const found = await reverse(spot.lat, spot.lng)
  const coords = `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`
  if (!found) return `The stop was at ${coords}. The map lookup did not answer, so I can't name the neighborhood.`
  const parts = found.parts
  const street = [parts.house, parts.street].filter(Boolean).join(" ")
  const hood = parts.neighborhood ? `in ${parts.neighborhood}` : ""
  const town = [parts.city, parts.state].filter(Boolean).join(", ")
  const line = [street, hood, town].filter(Boolean).join(", ")
  return `That ${spot.name} stop was ${line ? `at ${line}` : "not on a named street"} (${coords}).${parts.neighborhood ? "" : " The map names no neighborhood there."}`
}
