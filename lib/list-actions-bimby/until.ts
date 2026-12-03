/**
 * lib/list-actions-bimby/until.ts — How long a seasonal button shows (pure)
 *
 * "until christmas", "through dec 25", "for 2 weeks", "for the holidays", "seasonal", "temporary". The answer is
 * the last day shown, `YYYY-MM-DD`. A button that adds to a Christmas or holiday list shows through Dec 25 unless
 * the line says "permanent" or names another day.
 */

import { dayKey } from "./actions"

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, few: 3 }

/** A month-day this year, or next year when it has passed. */
function nextDate(now: Date, month: number, day: number): Date {
  const d = new Date(now.getFullYear(), month, day)
  return dayKey(d) < dayKey(now) ? new Date(now.getFullYear() + 1, month, day) : d
}

function addDays(now: Date, n: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
}

/** Fourth Thursday of November. */
function thanksgiving(year: number): Date {
  const first = new Date(year, 10, 1).getDay()
  return new Date(year, 10, 1 + ((4 - first + 7) % 7) + 21)
}

/** The last day a phrase after "until" names. Null when it names no day. */
export function untilDay(words: string, now: Date): string | null {
  const w = words.toLowerCase().replace(/['’]/g, "").replace(/\s+/g, " ").trim()
  if (/^(?:christmas|xmas) eve\b/.test(w)) return dayKey(nextDate(now, 11, 24))
  if (/^(?:christmas|xmas)\b/.test(w)) return dayKey(nextDate(now, 11, 25))
  if (/^(?:the )?(?:holidays|holiday season|new years? eve)\b/.test(w)) return dayKey(nextDate(now, 11, 31))
  if (/^new years?(?: day)?\b/.test(w)) return dayKey(nextDate(now, 0, 1))
  if (/^halloween\b/.test(w)) return dayKey(nextDate(now, 9, 31))
  if (/^valentines?(?: day)?\b/.test(w)) return dayKey(nextDate(now, 1, 14))
  if (/^thanksgiving\b/.test(w)) {
    const t = thanksgiving(now.getFullYear())
    return dayKey(dayKey(t) < dayKey(now) ? thanksgiving(now.getFullYear() + 1) : t)
  }
  if (/^tomorrow\b/.test(w)) return dayKey(addDays(now, 1))
  if (/^(?:the )?end of (?:the |this )?week\b/.test(w)) return dayKey(addDays(now, (7 - now.getDay()) % 7))
  if (/^(?:the )?end of (?:the |this )?month\b/.test(w)) return dayKey(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  if (/^(?:the )?end of (?:the |this )?year\b/.test(w)) return dayKey(new Date(now.getFullYear(), 11, 31))
  if (/^next week\b/.test(w)) return dayKey(addDays(now, 7))
  if (/^next month\b/.test(w)) return dayKey(new Date(now.getFullYear(), now.getMonth() + 2, 0))
  const slash = /^(\d{1,2})\/(\d{1,2})\b/.exec(w)
  if (slash) return dayKey(nextDate(now, Number(slash[1]) - 1, Number(slash[2])))
  const md = /^([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?\b/.exec(w)
  if (md && MONTHS.includes(md[1]!)) return dayKey(nextDate(now, MONTHS.indexOf(md[1]!), Number(md[2])))
  const dm = /^(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]{3})[a-z]*\b/.exec(w)
  if (dm && MONTHS.includes(dm[2]!)) return dayKey(nextDate(now, MONTHS.indexOf(dm[2]!), Number(dm[1])))
  // "until january": shown through the day before it starts.
  const m = /^([a-z]{3})[a-z]*\b/.exec(w)
  if (m && MONTHS.includes(m[1]!) && /^(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*$/.test(w.split(" ")[0]!)) {
    return dayKey(addDays(nextDate(now, MONTHS.indexOf(m[1]!), 1), -1))
  }
  const wd = WEEKDAYS.findIndex((d) => w.startsWith(d))
  if (wd >= 0) return dayKey(addDays(now, ((wd - now.getDay() + 7) % 7) || 7))
  return null
}

/** "for 2 weeks", "for a month", "for 10 days". */
export function forSpan(words: string, now: Date): string | null {
  const m = /^(\d+|a|an|one|two|three|four|five|six|couple|few)(?: of)? (day|week|month)s?\b/.exec(words.toLowerCase().trim())
  if (!m) return null
  const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUM[m[1]!]!
  if (m[2] === "day") return dayKey(addDays(now, n - 1))
  if (m[2] === "week") return dayKey(addDays(now, n * 7 - 1))
  return dayKey(new Date(now.getFullYear(), now.getMonth() + n, now.getDate() - 1))
}

/** Words that tie a button to Christmas or the holidays. */
export const HOLIDAY = /\b(?:christmas|xmas|holiday|holidays|stocking|advent|santa|secret santa)\b/i

/** Default for "seasonal" / "temporary" with no day: through Christmas for a holiday button, else 30 days. */
export function seasonalDefault(about: string, now: Date): string {
  return HOLIDAY.test(about) ? dayKey(nextDate(now, 11, 25)) : dayKey(addDays(now, 29))
}
