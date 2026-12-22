/**
 * lib/gardener/dates.ts — Date job: a date that is in the words but not on the item, and notes that belong to an event
 *
 * Pure. Four proposals, all about today or later:
 * - `set-date`: an open to-do with no date whose words name a day ("renew the lease by jan 4") or a holiday
 *   ("christmas gifts"). Words are read from the day it was written, so an old "tomorrow" is never next week.
 * - `make-event`: words that name a happening and a day ("party on saturday"), with nothing on the calendar for it.
 * - `to-event`: a to-do that belongs to something on the calendar ("pack …" before a flight, "outfit for the Ada
 *   talk"). It becomes something to do before that event, with the event's day.
 * - `event-note`: a note that names an event goes into the event's own notes.
 */
import { holidayOf, nextHoliday } from "@/lib/filing-bimby/calendar"
import { findDay } from "@/lib/ingest/bim-tell"
import { FLIGHT_TYPE_ID } from "@/lib/flight-types"
import { CHECKLIST_RELATION } from "@/lib/event-links"
import type { CalendarEvent, Task } from "@/lib/types"
import { wordsAlike } from "@/lib/follow-through/tidy-read"
import { isPlainTodo, thingWordsOf } from "./same"
import { DAY_MS, dayKey, titleOf } from "./shared"
import type { TidyUp } from "./types"

export type DateUp = Extract<TidyUp, { job: "date" }>

/** Words older than this are not read for a date: the plan has moved on. */
const READ_DAYS = 120
/** How far ahead an event may be for a to-do or a note to be tied to it. */
const AHEAD_DAYS = 60
/** A flight this near is what "pack" is for. */
const PACK_DAYS = 14

const HAPPENING = /\b(?:party|dinner|lunch|brunch|appointment|appt|birthday|wedding|concert|show|meeting|interview|class|game|parade|recital|funeral|graduation|date night|housewarming|reservation|ceremony|exam|gig)\b/i
/** A to-do about a happening ("buy a card for the party") is not the happening. */
const DOING = /^(?:make|get|buy|book|plan|order|send|write|figure|find|finish|pack|clean|wrap|call|text|email|ask|schedule|cancel|prep\w*|go shopping|rsvp|decide|check|need to|have to)\b/i
const NOTE_TYPES = new Set(["note", "item", "log-note"])
/** Event words that name no event in particular. */
const EVENT_WEAK = new Set("show day trip event leave airline flight party dinner lunch birthday meeting drive target launch".split(" "))

const local = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number)
  return new Date(y!, m! - 1, d!)
}
const nice = (iso: string) => local(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
const asDay = (v: Date | string) => dayKey(v instanceof Date ? v : new Date(v))

export function hasDate(t: Task): boolean {
  return !!(t.scheduledDate || t.deadline || t.scheduledWeek || t.scheduledMonth || t.schedulingConstraints?.mustBeDoneBefore)
}

/** The clock in the words ("7pm", "at 18:30"), or undefined. */
export function clockIn(text: string): string | undefined {
  const m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text) ?? /\bat\s+(\d{1,2}):(\d{2})\b/i.exec(text)
  if (!m) return undefined
  let h = Number(m[1])
  if (h > 23) return undefined
  if (m[3]?.toLowerCase() === "pm" && h < 12) h += 12
  if (m[3]?.toLowerCase() === "am" && h === 12) h = 0
  return `${String(h).padStart(2, "0")}:${m[2] ?? "00"}`
}

/** The day the words name, read from when they were written. `due` when it is a limit ("by", "before"). */
export function dayInWords(text: string, written: Date): { iso: string; due: boolean; why: string } | null {
  const hit = findDay(text, written, "future", { bareWeekday: true })
  if (hit) {
    const lead = text.slice(0, hit.start).toLowerCase()
    const before = /\bbefore\s+(?:the\s+)?$/.test(lead)
    const due = before || /\b(?:by|due|until|deadline:?)\s+(?:on\s+)?(?:the\s+)?$/.test(lead)
    const day = local(hit.iso)
    if (before) day.setDate(day.getDate() - 1)
    return { iso: dayKey(day), due, why: `It says “${text.slice(hit.start, hit.end).trim()}”.` }
  }
  const holiday = holidayOf(text)
  const near = holiday ? nextHoliday(holiday, written) : null
  return near ? { iso: dayKey(near.starts), due: true, why: `It is for ${holiday}.` } : null
}

function upcoming(events: readonly CalendarEvent[], now: Date): CalendarEvent[] {
  const today = dayKey(now)
  const last = dayKey(new Date(now.getTime() + AHEAD_DAYS * DAY_MS))
  return events
    .filter((e) => asDay(e.date) >= today && asDay(e.date) <= last && !/^(?:holiday-|op-deadline-)/.test(e.id))
    .sort((a, b) => asDay(a.date).localeCompare(asDay(b.date)))
}

const isFlight = (e: CalendarEvent) => e.id.startsWith("flight-event-")

/** The one coming event this text names: every telling word of the event's title, or two of them. */
export function eventNamed(text: string, events: readonly CalendarEvent[]): CalendarEvent | null {
  const words = thingWordsOf(text)
  const hits = events.filter((e) => {
    if (isFlight(e)) return false
    const telling = thingWordsOf(e.title).filter((w) => w.length > 2 && !EVENT_WEAK.has(w))
    if (!telling.length) return false
    const shared = telling.filter((w) => words.some((v) => wordsAlike(w, v))).length
    return shared >= Math.min(2, telling.length)
  })
  return hits.length === 1 ? hits[0]! : null
}

export function datings(world: { tasks: readonly Task[]; events?: readonly CalendarEvent[]; now: Date; dismissed: ReadonlySet<string> }): DateUp[] {
  const today = dayKey(world.now)
  const events = upcoming(world.events ?? [], world.now)
  const out: DateUp[] = []
  const push = (t: DateUp) => {
    if (!world.dismissed.has(t.id)) out.push(t)
  }
  for (const t of world.tasks) {
    if (t.completed || t.loggedAction || t.secret || t.type === FLIGHT_TYPE_ID) continue
    const title = titleOf(t)
    const written = t.createdAt ? new Date(t.createdAt) : null
    if (!written || Number.isNaN(written.getTime()) || world.now.getTime() - written.getTime() > READ_DAYS * DAY_MS) continue
    const todo = isPlainTodo(t)
    if (!todo && !NOTE_TYPES.has(t.type ?? "")) continue
    if (title.length > 240) continue
    const tied = (t.links ?? []).some((l) => l.relation === CHECKLIST_RELATION)

    const named = tied ? null : eventNamed(title, events)
    if (named && todo) {
      push({ id: `to-event:${t.id}:${named.id}`, kind: "to-event", job: "date", itemId: t.id, eventId: named.id, line: `Do "${title}" before ${named.title} (${nice(asDay(named.date))})`, reason: `It names “${named.title}” on your calendar.` })
      continue
    }
    if (named && !(named.description ?? "").includes(title)) {
      push({ id: `event-note:${t.id}:${named.id}`, kind: "event-note", job: "date", itemId: t.id, eventId: named.id, line: `Add "${title}" to the notes on ${named.title} (${nice(asDay(named.date))})`, reason: `It names “${named.title}” on your calendar. The item stays where it is.` })
      continue
    }
    if (tied || hasDate(t)) continue

    if (todo && /^pack\b/i.test(title)) {
      const flight = events.find((e) => isFlight(e) && local(asDay(e.date)).getTime() - world.now.getTime() <= PACK_DAYS * DAY_MS)
      if (flight) {
        push({ id: `to-event:${t.id}:${flight.id}`, kind: "to-event", job: "date", itemId: t.id, eventId: flight.id, line: `Do "${title}" before your flight, ${flight.title} (${nice(asDay(flight.date))})`, reason: `Your next flight is ${nice(asDay(flight.date))}${flight.startTime ? ` at ${flight.startTime}` : ""}.` })
        continue
      }
    }

    const day = dayInWords(title, written)
    if (!day || day.iso < today) continue
    const happening = HAPPENING.test(title) && !DOING.test(title) && !day.due
    if (happening) {
      if ((world.events ?? []).some((e) => asDay(e.date) === day.iso && thingWordsOf(e.title).some((w) => thingWordsOf(title).includes(w)))) continue
      const time = clockIn(title)
      push({ id: `make-event:${t.id}:${day.iso}`, kind: "make-event", job: "date", itemId: t.id, date: day.iso, ...(time ? { time } : {}), line: `Put "${title}" on the calendar, ${nice(day.iso)}${time ? ` at ${time}` : ""}`, reason: `${day.why} Nothing on your calendar that day matches it.` })
    } else if (todo) {
      push({ id: `set-date:${t.id}:${day.iso}`, kind: "set-date", job: "date", itemId: t.id, date: day.iso, field: day.due ? "deadline" : "scheduledDate", line: `${day.due ? "Make" : "Schedule"} "${title}" ${day.due ? "due " : "for "}${nice(day.iso)}`, reason: `${day.why} It has no date on it yet.` })
    }
  }
  const order = { "to-event": 0, "make-event": 1, "set-date": 2, "event-note": 3 } as const
  return out.sort((a, b) => order[a.kind] - order[b.kind])
}
