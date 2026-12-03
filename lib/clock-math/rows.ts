/**
 * lib/clock-math/rows.ts — The moments and dates clock math may count from (pure)
 *
 * Told facts (`lib/ingest/bim-facts.ts`): a kept moment ("Marilyn will get home at 2pm") is a row at that clock; a
 * kept note that names a day ("remember that Marilyn left for tour on November 10") is a row on that day, read
 * from the day it was told. Calendar events are rows at their start, or on their day when all-day. The caller reads
 * the stores; this file only shapes them.
 */

import type { Fact } from "@/lib/ingest/bim-facts"
import { findDay } from "@/lib/ingest/bim-tell"
import type { ClockRow } from "./clock-math"

/** The fields of a calendar event this needs (`lib/event-store.ts`). */
export interface ClockEvent {
  title: string
  date: Date | string
  startTime?: string
  isAllDay?: boolean
}

/** A note's day, read as of when it was told ("yesterday" said on Nov 11 is Nov 10). Null when it names none. */
function noteDay(text: string, toldAt: number): number | null {
  const hit = findDay(text, new Date(toldAt), "past")
  return hit ? new Date(`${hit.iso}T00:00:00`).getTime() : null
}

export function rowsFromFacts(facts: readonly Fact[]): ClockRow[] {
  const out: ClockRow[] = []
  for (const f of facts) {
    if (f.kind === "instant" && f.at !== undefined) out.push({ label: f.label, at: f.at, from: "fact" })
    else if (f.kind === "note" && f.text) {
      const at = noteDay(f.text, f.toldAt)
      if (at !== null) out.push({ label: f.asked ? `${f.asked}: ${f.text}` : f.text, at, dayOnly: true, from: "note" })
    }
  }
  return out
}

export function rowsFromEvents(events: readonly ClockEvent[]): ClockRow[] {
  return events.flatMap((e) => {
    const d = new Date(e.date)
    if (Number.isNaN(d.getTime())) return []
    const [h, m] = (e.startTime ?? "").split(":").map(Number)
    if (!e.isAllDay && e.startTime && Number.isFinite(h)) {
      return [{ label: e.title, at: new Date(d.getFullYear(), d.getMonth(), d.getDate(), h!, m || 0).getTime(), from: "event" }]
    }
    return [{ label: e.title, at: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), dayOnly: true, from: "event" }]
  })
}

export function clockRows(facts: readonly Fact[], events: readonly ClockEvent[]): ClockRow[] {
  return [...rowsFromFacts(facts), ...rowsFromEvents(events)]
}
