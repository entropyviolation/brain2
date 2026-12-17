/**
 * lib/phone-sync/place-top.ts — "Where have I been most this week?" from iPhone location stays
 *
 * The other place question (`place-ask.ts`) names one place and asks when. This one names none and asks which:
 * "what locations did I visit most this month?", "give me top 5 locations", "most visited places". Stays are
 * grouped by their pen when the pen has a real name, else by spot (stays within `PLACE_RADIUS_M` are one spot),
 * and ranked by time spent. A spot with no name is looked up on the map (a few at most, each with a short
 * timeout); when the lookup does not answer, the coordinates are said instead.
 *
 * Added 2026-12-14: the nightly loop found three such questions declined or logged, and one answered with raw
 * coordinates by the Ask. The chat lane is `place-visit`.
 */
import { reverseGeocode } from "@/lib/geo-address"
import { coordFromPenName, haversineMeters } from "@/lib/pen-place"
import type { TimeEntry } from "@/lib/time-entries"
import { PLACE_RADIUS_M, placeStays, type PlacePen, type PlaceStay } from "./place-ask"

export interface TopPlacesAsk {
  /** How many places to name. */
  n: number
  /** First day counted, local YYYY-MM-DD. */
  from: string
  /** How the window is said back: "this week", "this month", "the last 30 days". */
  span: string
}

const PLACE_WORD = "(?:places?|locations?|spots?)"
const TOP_Q = new RegExp(
  [
    String.raw`\bwhere\s+(?:have|did|do)\s+(?:i|we)\s+(?:been|go(?:ne)?|went|spen[dt](?:\s+(?:the\s+)?(?:most\s+)?time)?)\s+(?:the\s+)?most\b`,
    String.raw`\b(?:what|which)\s+(?:are\s+(?:my|the)\s+)?${PLACE_WORD}\s+(?:have|did|do)\s+(?:i|we)\s+(?:visit(?:ed)?|go(?:ne)?\s+to|been\s+to|been\s+at|spen[dt]\s+(?:the\s+)?(?:most\s+)?time\s+at)\s+(?:the\s+)?most\b`,
    String.raw`\btop\s+(?:\d+|three|five|ten)?\s*${PLACE_WORD}\b`,
    String.raw`\bmost\s+(?:visited|frequent(?:ed)?)\s+${PLACE_WORD}\b`,
    String.raw`\b${PLACE_WORD}\s+(?:i|we)\s+(?:visit(?:ed)?|go\s+to|went\s+to|been\s+to)\s+(?:the\s+)?most\b`,
  ].join("|"),
  "i",
)
const WORD_N: Record<string, number> = { three: 3, five: 5, ten: 10 }

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** The question, or null. A line that names one place is `askedPlace`'s, not this. */
export function askedTopPlaces(text: string, now: Date): TopPlacesAsk | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (t.length > 160 || !TOP_Q.test(t)) return null
  const num = /\btop\s+(\d+|three|five|ten)\b/i.exec(t)?.[1]
  const n = Math.min(10, Math.max(1, num ? (WORD_N[num.toLowerCase()] ?? Number(num)) : /\bmost\b/i.test(t) && !/\btop\b/i.test(t) ? 3 : 5))
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (/\btoday\b/i.test(t)) return { n, from: ymd(day), span: "today" }
  if (/\b(?:this|past|last)\s+week\b/i.test(t)) return { n, from: ymd(new Date(day.getTime() - 6 * 86_400_000)), span: "this week" }
  if (/\bthis\s+month\b/i.test(t)) return { n, from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), span: "this month" }
  if (/\b(?:this|past|last)\s+year\b/i.test(t)) return { n, from: ymd(new Date(day.getTime() - 364 * 86_400_000)), span: "the last year" }
  return { n, from: ymd(new Date(day.getTime() - 29 * 86_400_000)), span: "the last 30 days" }
}

export interface TopPlace {
  name: string
  /** True when the name is only the spot's coordinates, waiting for a map lookup. */
  unnamed: boolean
  lat: number | null
  lng: number | null
  minutes: number
  days: number
}

/** A pen name that says nothing about the place: a coordinate, "arrived", "visit". */
const BLANK_PEN = /^(?:arrived|arrival|left|departed|visit(?:ed)?|stop|stay|unknown|location|place|here)\b/i
const realPenName = (name: string) => !!name.trim() && !BLANK_PEN.test(name.trim()) && !coordFromPenName(name)

/** Stays since `from`, grouped into places and ranked by time. Pure. */
export function rankTopPlaces(stays: readonly PlaceStay[], from: string): TopPlace[] {
  const groups: { name: string; unnamed: boolean; lat: number | null; lng: number | null; minutes: number; days: Set<string> }[] = []
  const byPen = new Map<string, (typeof groups)[number]>()
  for (const s of stays) {
    if (s.date < from) continue
    const minutes = Math.max(0, s.endMin - s.startMin)
    let g = realPenName(s.penName) ? byPen.get(s.penId) : undefined
    if (!g && realPenName(s.penName)) {
      g = { name: s.penName.trim(), unnamed: false, lat: s.lat, lng: s.lng, minutes: 0, days: new Set() }
      byPen.set(s.penId, g)
      groups.push(g)
    }
    if (!g && s.lat != null && s.lng != null) {
      g = groups.find((x) => x.unnamed && x.lat != null && haversineMeters({ lat: x.lat, lng: x.lng! }, { lat: s.lat!, lng: s.lng! }) <= PLACE_RADIUS_M)
      if (!g) {
        g = { name: `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`, unnamed: true, lat: s.lat, lng: s.lng, minutes: 0, days: new Set() }
        groups.push(g)
      }
    }
    if (!g) continue
    g.minutes += minutes
    g.days.add(s.date)
  }
  return groups
    .filter((g) => g.minutes > 0 || g.days.size > 0)
    .map((g) => ({ name: g.name, unnamed: g.unnamed, lat: g.lat, lng: g.lng, minutes: g.minutes, days: g.days.size }))
    .sort((a, b) => b.minutes - a.minutes || b.days - a.days || a.name.localeCompare(b.name))
}

let reverse = reverseGeocode
/** Tests stub the map lookup. Pass null to restore Photon. */
export function setTopReverseForTests(next: typeof reverseGeocode | null): void {
  reverse = next ?? reverseGeocode
}

const LOOKUP_MS = 2500

async function nameSpot(p: TopPlace): Promise<TopPlace> {
  if (!p.unnamed || p.lat == null || p.lng == null) return p
  const found = await Promise.race([reverse(p.lat, p.lng).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), LOOKUP_MS))])
  if (!found) return p
  const parts = found.parts
  const street = [parts.house, parts.street].filter(Boolean).join(" ")
  const name = found.name || street || parts.neighborhood || ""
  if (!name) return p
  const where = parts.neighborhood && parts.neighborhood !== name ? ` (${parts.neighborhood})` : ""
  return { ...p, name: `${name}${where}`, unnamed: false }
}

const hours = (min: number) => (min >= 90 ? `${Math.round(min / 6) / 10} h` : `${min} min`)

/** The answer, or null when the line is not this question. */
export async function answerTopPlaces(text: string, entries: readonly TimeEntry[], pens: readonly PlacePen[], now: Date): Promise<string | null> {
  const ask = askedTopPlaces(text, now)
  if (!ask) return null
  const ranked = rankTopPlaces(placeStays(entries, pens), ask.from)
  if (!ranked.length) return `No location stays from the iPhone ${ask.span === "today" ? "today" : `in ${ask.span}`}, so I can't rank places. Location comes from the phone app's ambient sync.`
  const top = await Promise.all(ranked.slice(0, ask.n).map(nameSpot))
  const lines = top.map((p, i) => `${i + 1}. ${p.name} · ${hours(p.minutes)} · ${p.days} day${p.days === 1 ? "" : "s"}${p.unnamed ? " (the map did not name this spot)" : ""}`)
  const fewer = top.length < ask.n ? ` Only ${top.length} place${top.length === 1 ? "" : "s"} had stays.` : ""
  return `Most time ${ask.span === "today" ? "today" : `in ${ask.span}`}, by iPhone location:\n${lines.join("\n")}${fewer}`
}
