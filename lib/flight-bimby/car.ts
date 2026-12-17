/**
 * lib/flight-bimby/car.ts — The car rental in a booking paste, and the kept paste with its numbers masked
 *
 * A travel confirmation often holds a car under the flights ("Car Rental · Pick-up: Tulsa (TUL) Wed, Dec 23 ·
 * Drop-off: … Mon, Dec 28"). Before 2026-12-14 the flights were filed and the car was dropped, and its dates could
 * even be read as another leg. `splitCarRental` takes the car block out before the flights are read; `readCarRental`
 * reads its pick-up and drop-off (place, day, clock, company, code); `buildCarEvent` is one calendar block from
 * pick-up to drop-off. Never guessed: a field the paste does not give stays blank.
 *
 * `maskPaste` is the copy that is kept in chat and the ingest log: loyalty and account numbers, card digits and
 * email addresses become a short mask. The filed fields are read from the whole paste first, so nothing filed loses.
 *
 * Pure.
 */

import { toLocalCalendarDate } from "@/lib/date-utils"
import type { CalendarEvent } from "@/lib/types"
import { airportInfo } from "./airports"
import { readClocks, readDate } from "./extract"

/** The line a car block starts at. */
const CAR_HEAD = /^\s*(?:car\s+rental|rental\s+car|car\s+reservation|car\s+booking|your\s+(?:rental\s+)?car)\b/i
/** A heading that starts something else: the car block ends there. */
const OTHER_HEAD = /^\s*(?:flights?|air(?:\s+itinerary)?|hotels?|lodging|travell?ers?|passengers?|payment|price\s+(?:summary|details)|trip\s+total|seats?)\s*:?\s*$/i
const MAX_CAR_LINES = 24

const COMPANIES = ["Hertz", "Avis", "Budget", "Enterprise", "National", "Alamo", "Dollar", "Thrifty", "Sixt", "Payless", "Fox", "Zipcar", "Turo"]
const PICK = /\bpick[\s-]?up\b/i
const DROP = /\b(?:drop[\s-]?off|return(?:ing)?)\b/i

export interface CarRental {
  company?: string
  pickPlace?: string
  pickDate?: string
  pickTime?: string
  dropPlace?: string
  dropDate?: string
  dropTime?: string
  confirmation?: string
}

/** The paste without its car block, and the car block's lines (null when there is none). */
export function splitCarRental(raw: string): { rest: string; car: string[] | null } {
  const lines = raw.split("\n")
  const at = lines.findIndex((l) => CAR_HEAD.test(l))
  if (at === -1) return { rest: raw, car: null }
  let end = at + 1
  while (end < lines.length && end - at < MAX_CAR_LINES && !OTHER_HEAD.test(lines[end]!)) end++
  return { rest: [...lines.slice(0, at), ...lines.slice(end)].join("\n"), car: lines.slice(at, end) }
}

/** "Tulsa International Airport (TUL)" → TUL, else the words after the label. */
function placeIn(text: string): string | undefined {
  const code = /\(([A-Z]{3})\)/.exec(text)?.[1] ?? [...text.matchAll(/\b([A-Z]{3})\b/g)].map((m) => m[1]!).find((c) => !!airportInfo(c))
  if (code) return code
  const label = /(?:pick[\s-]?up|drop[\s-]?off|return)\s*(?:location)?\s*[:\-–]\s*([^,\n]{3,60})/i.exec(text)?.[1]?.trim()
  if (!label) return undefined
  // A label followed only by a day or a clock names no place.
  return /^(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d)/i.test(label) ? undefined : label
}

/** The window of lines a pick-up or drop-off label speaks for: its line and the two after it. */
function windowAt(lines: string[], re: RegExp): string | null {
  const i = lines.findIndex((l) => re.test(l))
  return i === -1 ? null : lines.slice(i, i + 3).join("\n")
}

/** The car in a block from `splitCarRental`. Null when it holds no day at all. */
export function readCarRental(lines: readonly string[], now: Date): CarRental | null {
  const text = lines.join("\n")
  const pickWin = windowAt([...lines], PICK)
  const dropWin = windowAt([...lines], DROP)
  const datesInOrder = lines.map((l) => readDate(l, now)).filter((d): d is string => !!d)
  const pickDate = (pickWin && readDate(pickWin.split("\n").find((l) => readDate(l, now)) ?? "", now)) || datesInOrder[0]
  const dropDate = (dropWin && readDate(dropWin.split("\n").find((l) => readDate(l, now)) ?? "", now)) || datesInOrder.find((d) => d !== pickDate)
  if (!pickDate) return null
  const company = COMPANIES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(text))
  // "Confirmation number: H7788123": the label's own word ("number") is not the code, so the code must hold a digit.
  const conf = /\b(?:confirmation|conf|reservation)\s*(?:#|no\.?|number|code)?\s*[:#]?\s*([A-Z0-9]*\d[A-Z0-9]*)\b/i.exec(text)?.[1]
  const out: CarRental = { pickDate }
  if (company) out.company = company
  const pickPlace = pickWin ? placeIn(pickWin) : placeIn(text)
  if (pickPlace) out.pickPlace = pickPlace
  const pickTime = pickWin ? readClocks(pickWin)[0] : undefined
  if (pickTime) out.pickTime = pickTime
  if (dropDate && dropDate >= pickDate) out.dropDate = dropDate
  const dropPlace = dropWin ? placeIn(dropWin) : undefined
  if (dropPlace) out.dropPlace = dropPlace
  const dropTime = dropWin ? readClocks(dropWin)[0] : undefined
  if (dropTime) out.dropTime = dropTime
  if (conf && conf.length >= 5 && conf.length <= 12) out.confirmation = conf.toUpperCase()
  return out
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const daySay = (ymd: string) => `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${Number(ymd.slice(8, 10))}`

/** "Also: car rental, TUL, Dec 23 – Dec 28." */
export function carLine(c: CarRental): string {
  const where = c.pickPlace && c.dropPlace && c.dropPlace !== c.pickPlace ? `${c.pickPlace} → ${c.dropPlace}` : (c.pickPlace ?? "place not given")
  const when = c.dropDate && c.dropDate !== c.pickDate ? `${daySay(c.pickDate!)} – ${daySay(c.dropDate)}` : daySay(c.pickDate!)
  return `Also: car rental${c.company ? ` (${c.company})` : ""}, ${where}, ${when}. On the calendar.`
}

export const carEventId = (c: CarRental) => `car-event-${c.pickDate}-${(c.pickPlace ?? "car").replace(/\W+/g, "").slice(0, 16)}`

/** One block from pick-up to drop-off. All-day when the paste gives no clock. */
export function buildCarEvent(c: CarRental): CalendarEvent | null {
  if (!c.pickDate) return null
  const timed = !!c.pickTime
  const endDate = c.dropDate ?? c.pickDate
  const description = [
    c.company ? `Company: ${c.company}` : "",
    c.confirmation ? `Confirmation ${c.confirmation}` : "",
    `Pick-up: ${[c.pickPlace, daySay(c.pickDate), c.pickTime].filter(Boolean).join(" · ")}`,
    c.dropDate || c.dropPlace || c.dropTime ? `Drop-off: ${[c.dropPlace, c.dropDate && daySay(c.dropDate), c.dropTime].filter(Boolean).join(" · ")}` : "Drop-off: not on the confirmation",
  ]
    .filter(Boolean)
    .join("\n")
  return {
    id: carEventId(c),
    title: `Car rental${c.company ? ` · ${c.company}` : ""}${c.pickPlace ? ` · ${c.pickPlace}` : ""}`,
    date: toLocalCalendarDate(c.pickDate),
    ...(endDate !== c.pickDate ? { endDate: toLocalCalendarDate(endDate) } : {}),
    startTime: timed ? c.pickTime! : "00:00",
    endTime: timed ? (c.dropTime ?? c.pickTime!) : "23:59",
    type: "event",
    isScheduled: true,
    isAllDay: !timed,
    location: c.pickPlace ?? "",
    description,
  }
}

// ── the kept copy ──────────────────────────────────────────────────────────

const LABELLED =
  /\b((?:account|acct|rewards?|member(?:ship)?|loyalty|frequent\s+fl(?:y|i)er|known\s+traveler|ktn|precheck|redress|mileage\s*plus|sky\s*miles|aadvantage|true\s*blue)\b[^\n\d]{0,24}?)([A-Z]{0,3}\d[\d \-]{4,}\d)/gi
const CARD =
  /\b((?:visa|master\s*card|amex|american\s+express|discover|card)\b[^\n\d]{0,20}?(?:ending\s+(?:in\s+)?|x+|\*+|•+)?\s*)(\d[\d \-]{2,}\d)/gi
const EMAIL = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g
const LONG_DIGITS = /\b\d{8,}\b/g

const mask = (digits: string) => `••${digits.replace(/\D/g, "").slice(-2)}`

/**
 * The paste as it is kept: loyalty, account and traveler numbers, card digits, emails and any other run of 8+
 * digits masked to "••12". Booking codes (letters and digits, 5–8 long), flight numbers, clocks and dates stay.
 */
export function maskPaste(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(LABELLED, (_, label: string, digits: string) => `${label}${mask(digits)}`)
    .replace(CARD, (_, label: string, digits: string) => `${label}${mask(digits)}`)
    .replace(LONG_DIGITS, (d) => mask(d))
}
