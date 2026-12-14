/**
 * lib/stream/calendar.ts — Calendar events as Stream rows (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §22, slice S14: the first new source. Reads the events the app already keeps
 * (`useEventStore` → `CalendarEvent`, `lib/types/planning.ts`); no new store. One row per event per day it covers,
 * addressed `calendar:<event id>@<day>` (an observation address, so a claim can cite it).
 *
 * Left out: events that only place a To Do on the grid (`type: "task"` with a `taskId`; the item is already a
 * row), generated holidays (never stored), and descriptions (free text that may hold anything). Rows are
 * `recorded`: someone put the event there; it says what was planned, not that it happened.
 */
import { formatLocalDateKey, toLocalCalendarDate } from "@/lib/date-utils"
import type { StreamRow } from "./stream"

/** The fields of a `CalendarEvent` the Stream reads. */
export interface StreamCalendarEvent {
  id: string
  title: string
  date: Date | string
  endDate?: Date | string
  startTime?: string
  endTime?: string
  isAllDay?: boolean
  type?: string
  taskId?: string
}

/** A multi-day event gives a row on each day, up to this many. */
const MAX_SPAN_DAYS = 31

function localDay(value: Date | string | undefined): string | null {
  if (!value) return null
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const d = toLocalCalendarDate(value)
  return Number.isNaN(d.getTime()) ? null : formatLocalDateKey(d)
}

function minuteOf(hhmm: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm?.trim() ?? "")
  if (!m) return null
  const min = Number(m[1]) * 60 + Number(m[2])
  return min >= 0 && min < 1440 ? min : null
}

function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number)
  return formatLocalDateKey(new Date(y!, m! - 1, d! + 1, 12))
}

/** Every local day an event covers, first to last. A bad or backward end reads as one day. */
export function calendarDays(event: StreamCalendarEvent): string[] {
  const first = localDay(event.date)
  if (!first) return []
  const last = localDay(event.endDate)
  const out = [first]
  if (!last || last <= first) return out
  for (let day = nextDay(first); day <= last && out.length < MAX_SPAN_DAYS; day = nextDay(day)) out.push(day)
  return out
}

/** Read the Stream reads: a titled event, not a To Do placed on the grid. */
export function readsAsCalendarRow(event: StreamCalendarEvent): boolean {
  return !!event.title?.trim() && !(event.type === "task" && event.taskId)
}

/** The id inside a `calendar:<id>@<day>` address. */
export function calendarEventId(address: string): string | null {
  const m = /^calendar:(.+)@\d{4}-\d{2}-\d{2}$/.exec(address)
  return m ? m[1]! : null
}

function isoAt(day: string, minute: number): string {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d!, 0, minute).toISOString()
}

/** The row for one event on one of its days. Timed only on a one-day event with a start time. */
export function calendarRow(event: StreamCalendarEvent, day: string, oneDay: boolean): StreamRow {
  const start = event.isAllDay || !oneDay ? null : minuteOf(event.startTime)
  const timed = start != null && start > 0
  const end = timed ? minuteOf(event.endTime) : null
  return {
    id: `calendar:${event.id}@${day}`,
    address: `calendar:${event.id}@${day}`,
    source: "calendar",
    order: "recorded",
    day,
    at: isoAt(day, timed ? start! : 0),
    ...(timed ? { startMin: start!, endMin: end != null && end > start! ? end : start! } : {}),
    text: event.title.replace(/\s+/g, " ").trim().slice(0, 280),
    kind: timed ? "timed" : "all-day",
  }
}

/** Calendar rows on `day`. */
export function calendarRows(events: readonly StreamCalendarEvent[], day: string): StreamRow[] {
  const out: StreamRow[] = []
  for (const event of events) {
    if (!readsAsCalendarRow(event)) continue
    const days = calendarDays(event)
    if (days.includes(day)) out.push(calendarRow(event, day, days.length === 1))
  }
  return out
}

/** Calendar rows from `from` to `to`, inclusive, in time order. One pass; for readers that want only the calendar. */
export function calendarRowsRange(events: readonly StreamCalendarEvent[], from: string, to: string): StreamRow[] {
  const out: StreamRow[] = []
  for (const event of events) {
    if (!readsAsCalendarRow(event)) continue
    const days = calendarDays(event)
    for (const day of days) if (day >= from && day <= to) out.push(calendarRow(event, day, days.length === 1))
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}
