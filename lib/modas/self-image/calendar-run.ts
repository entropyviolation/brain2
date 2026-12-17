/**
 * lib/modas/self-image/calendar-run.ts — Run the calendar reader on the live calendar and place what it proposes
 *
 * Reads `useEventStore` (the app's one calendar) as Stream rows from `fromDay` (or `LOOK_BACK_DAYS` back) through
 * the plan window ahead, then places each proposal (`place.ts`): a repeat feeds the claim already there, a
 * rejected one stays a tombstone. Writes nothing while the person has the calendar source off
 * (`useStreamSourcesStore`). The Self-image page passes the span it is reading, including all time.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { useEventStore } from "@/lib/event-store"
import { itemTitle } from "@/lib/item-utils"
import { personRecords } from "@/lib/people-i-know"
import { calendarRowsRange } from "@/lib/stream/calendar"
import { useStreamSourcesStore } from "@/lib/stream/sources-store"
import { useTaskStore } from "@/lib/task-store"
import { calendarProposals, PLAN_AHEAD_DAYS } from "@/lib/modas/self-image/calendar-reader"
import { placeClaim } from "@/lib/modas/self-image/place"

export const LOOK_BACK_DAYS = 120

export interface CalendarRunCount {
  read: number
  placed: number
  fed: number
  same: number
  refused: number
  tombstone: number
}

function shift(now: Date, days: number): string {
  return formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12))
}

/** Place every calendar claim. `fromDay` is the first day to read; omitted, it is `LOOK_BACK_DAYS` back. `null` when the source is off. */
export function placeCalendarClaims(now = new Date(), fromDay?: string): CalendarRunCount | null {
  if (!useStreamSourcesStore.getState().calendar) return null
  const { tasks, lists } = useTaskStore.getState()
  const people = personRecords(tasks, lists)
    .filter((p) => !p.personProfile?.self)
    .map((p) => (itemTitle(p) || "").trim())
    .filter(Boolean)
  const from = fromDay && /^\d{4}-\d{2}-\d{2}$/.test(fromDay) ? fromDay : shift(now, -LOOK_BACK_DAYS)
  const rows = calendarRowsRange(useEventStore.getState().events, from, shift(now, PLAN_AHEAD_DAYS))
  const count: CalendarRunCount = { read: 0, placed: 0, fed: 0, same: 0, refused: 0, tombstone: 0 }
  for (const proposal of calendarProposals(rows, formatLocalDateKey(now), { people })) {
    count.read += 1
    const done = placeClaim(proposal, now)
    if (done.kind === "new") count.placed += 1
    else if (done.kind === "feed") count.fed += 1
    else if (done.kind === "same") count.same += 1
    else if (done.kind === "tombstone") count.tombstone += 1
    else count.refused += 1
  }
  return count
}
