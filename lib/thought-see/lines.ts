/**
 * lib/thought-see/lines.ts — Short lines already captured, cut to a window
 *
 * BIM lines the person wrote (`who: "you"`). No new capture door. The window is calendar
 * days on the `YYYY-MM-DD` key, inclusive, or "all" for every line up to the last day.
 */

import { formatLocalDateKey, shiftUtcDateKey } from "@/lib/date-utils"
import type { ThoughtLine } from "./types"

export const LOOKBACK_DAYS = 90
export const WEATHER_DAYS = 30

/** How far back a run reads: a count of calendar days, or every line on this device. */
export type Lookback = number | "all"

/** The windows the lab offers. Any whole day count also works. */
export const LOOKBACK_CHOICES: ReadonlyArray<{ value: Lookback; label: string }> = [
  { value: 7, label: "Week" },
  { value: 30, label: "Month" },
  { value: 90, label: "3 months" },
  { value: 180, label: "6 months" },
  { value: 365, label: "Year" },
  { value: "all", label: "All time" },
]

/** A stored value that is not a whole day count or "all" reads as the default. */
export function saneLookback(raw: unknown): Lookback {
  if (raw === "all") return "all"
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : LOOKBACK_DAYS
}

export function windowFrom(toDay: string, days = LOOKBACK_DAYS): string {
  return shiftUtcDateKey(toDay, -(days - 1))
}

/** First day of the window. "all" starts at the earliest line, or at `toDay` with none. */
export function spanFrom(toDay: string, days: Lookback, lines: readonly { day: string }[] = []): string {
  if (days !== "all") return windowFrom(toDay, days)
  let first = toDay
  for (const l of lines) if (l.day && l.day < first) first = l.day
  return first
}

export function linesInWindow(lines: readonly ThoughtLine[], toDay: string, days: Lookback = LOOKBACK_DAYS): ThoughtLine[] {
  const from = days === "all" ? "" : windowFrom(toDay, days)
  const byId = new Map<string, ThoughtLine>()
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, " ").trim()
    if (!text || line.day < from || line.day > toDay) continue
    byId.set(line.id, { ...line, text: text.slice(0, 2000) })
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
}

type BimLike = { id: string; at: string; who: string; text: string }

/** Person's BIM lines whose local day falls in the window ending on `toDay`. */
export function bimThoughtLines(lines: readonly BimLike[], toDay: string, days: Lookback = LOOKBACK_DAYS): ThoughtLine[] {
  const shaped: ThoughtLine[] = []
  for (const line of lines) {
    if (line.who !== "you") continue
    const at = line.at
    const when = new Date(at)
    if (Number.isNaN(when.getTime())) continue
    shaped.push({ id: line.id, at, day: formatLocalDateKey(when), text: line.text })
  }
  return linesInWindow(shaped, toDay, days)
}

/** Calendar days ending on `to`, oldest first. */
export function daysEnding(to: string, n: number): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) out.push(shiftUtcDateKey(to, -i))
  return out
}

function dayNumber(day: string): number {
  const m = day.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 : 0
}

/**
 * Columns for the weather, oldest first, the last ending on `to`. Up to 45 days is one
 * column a day. Up to about a year is a week a column. Longer is 30 days a column.
 */
export function bucketDays(from: string, to: string): 1 | 7 | 30 {
  const span = Math.max(1, dayNumber(to) - dayNumber(from) + 1)
  return span <= 45 ? 1 : span <= 400 ? 7 : 30
}

export function dayBuckets(from: string, to: string): Array<{ from: string; to: string }> {
  const size = bucketDays(from, to)
  const out: Array<{ from: string; to: string }> = []
  let end = to
  while (end >= from) {
    out.unshift({ from: shiftUtcDateKey(end, -(size - 1)), to: end })
    end = shiftUtcDateKey(end, -size)
  }
  return out
}
