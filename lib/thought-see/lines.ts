/**
 * lib/thought-see/lines.ts — Short lines already captured, cut to a window
 *
 * BIM lines the person wrote (`who: "you"`). No new capture door. The window is calendar
 * days on the `YYYY-MM-DD` key, inclusive.
 */

import { formatLocalDateKey, shiftUtcDateKey } from "@/lib/date-utils"
import type { ThoughtLine } from "./types"

export const LOOKBACK_DAYS = 90
export const WEATHER_DAYS = 30

export function windowFrom(toDay: string, days = LOOKBACK_DAYS): string {
  return shiftUtcDateKey(toDay, -(days - 1))
}

export function linesInWindow(lines: readonly ThoughtLine[], toDay: string, days = LOOKBACK_DAYS): ThoughtLine[] {
  const from = windowFrom(toDay, days)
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
export function bimThoughtLines(lines: readonly BimLike[], toDay: string, days = LOOKBACK_DAYS): ThoughtLine[] {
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
