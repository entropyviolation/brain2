/**
 * lib/ingest/log-relative-day.ts — "yesterday", "a week ago" and "since 4:46" on a plain log line
 *
 * "I think I unfollowed yesterday" was stamped with today's time (2026-12-04 review). A plain log line that says
 * when, in past words, is filed on that day. The words stay in the title: they are part of what was said. With no
 * clock, the clock is marked unknown, so the entry never claims a minute nobody said. "Since 4:46" is a block from
 * 4:46 to now. Pure; `parseLogPayload` in `parse-tracking-note.ts` calls it last, after every clock shape.
 */

import { minutesPastMidnight } from "./times"
import { parseLogClockToken, LOG_CLOCK_SRC } from "./log-line-time"

const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, couple: 2, "a couple": 2, "a couple of": 2, few: 3, "a few": 3 }

/** How many days back the words say, and whether that count is a guess ("a few days ago"). Null when they say none. */
export function daysBack(text: string): { days: number; guess: boolean } | null {
  const t = text.toLowerCase()
  // "yesterday's game" is about a thing, not when this happened.
  if (/\b(the )?day before yesterday\b/.test(t)) return { days: 2, guess: false }
  if (/\byesterday\b(?!'s|’s)/.test(t) || /\blast night\b/.test(t)) return { days: 1, guess: false }
  const ago = /\b(\d{1,2}|a|an|one|two|three|four|five|six|seven|a couple(?: of)?|couple|a few|few)\s+(day|days|week|weeks)\s+ago\b/.exec(t)
  if (ago) {
    const n = /^\d+$/.test(ago[1]!) ? Number(ago[1]) : WORD_NUM[ago[1]!] ?? 1
    const days = /^week/.test(ago[2]!) ? n * 7 : n
    return { days, guess: /few|couple/.test(ago[1]!) }
  }
  return null
}

/** The day the words name, at the send time's clock. Null when they name none. */
export function relativeLogDay(text: string, sent: Date): { at: Date; guess: boolean } | null {
  const back = daysBack(text)
  if (!back || back.days < 1 || back.days > 60) return null
  const at = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() - back.days, sent.getHours(), sent.getMinutes(), 0, 0)
  return { at, guess: back.guess }
}

/** "reading since 4:46": the title, and a block from that clock (yesterday's, when it is still ahead) to `sent`. */
export function peelSince(text: string, sent: Date): { title: string; start: Date; end: Date } | null {
  const m = new RegExp(String.raw`^(.*\S)\s+since\s+(${LOG_CLOCK_SRC})$`, "i").exec(text.trim())
  if (!m) return null
  const minutes = parseLogClockToken(m[2]!)
  if (minutes == null) return null
  const day = minutes > minutesPastMidnight(sent) ? sent.getDate() - 1 : sent.getDate()
  const start = new Date(sent.getFullYear(), sent.getMonth(), day, Math.floor(minutes / 60), minutes % 60, 0, 0)
  return { title: m[1]!.trim(), start, end: new Date(sent.getTime()) }
}
