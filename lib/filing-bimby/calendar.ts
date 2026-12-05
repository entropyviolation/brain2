/**
 * lib/filing-bimby/calendar.ts — The date check the Filing BIMBY runs before it replies (pure)
 *
 * "order a menorah" on Dec 4, 2026 is late: Hanukkah starts at sundown that night, so a package will not
 * come in time. Holidays come from `lib/holidays.ts`. A Jewish holiday starts at sundown the evening before
 * its first day, so the eve is when it "starts". A weekday word ("monday") is the next such day.
 */

import { holidaysForYears } from "@/lib/holidays"
import { dayKey } from "./words"

export interface HolidayNear {
  title: string
  /** The first full day. */
  day: Date
  /** When it starts: the evening before for a holiday that starts at sundown. */
  starts: Date
  sundown: boolean
  /** Whole days from today to `starts` (0 = today). */
  inDays: number
}

const SUNDOWN = new Set(["Hanukkah"])

/** Things that belong to one holiday, so a to-do can be tied to it. */
const HOLIDAY_WORDS: [RegExp, string][] = [
  [/\b(?:menorah|latkes?|dreidels?|gelt|hanukk?ah?|hann?ukk?ah?|hann?uka|chanukk?ah?)\b/i, "Hanukkah"],
  [/\b(?:christmas|xmas|stockings?|ornaments?|advent)\b/i, "Christmas Day"],
  [/\b(?:thanksgiving|turkey)\b/i, "Thanksgiving"],
  [/\b(?:halloween|costume)\b/i, "Halloween"],
  [/\b(?:new\s+year'?s)\b/i, "New Year's Eve"],
]

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** The holiday a phrase belongs to, if any. */
export function holidayOf(words: string): string | null {
  for (const [re, title] of HOLIDAY_WORDS) if (re.test(words)) return title
  return null
}

/** The next time `title` comes (this year's if it has not ended, else next year's). */
export function nextHoliday(title: string, now: Date): HolidayNear | null {
  const today = midnight(now)
  for (const ev of holidaysForYears(now.getFullYear(), now.getFullYear() + 1)) {
    if (ev.title !== title) continue
    const day = midnight(ev.date)
    const sundown = SUNDOWN.has(title)
    const starts = sundown ? new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 17, 0) : day
    // Hanukkah lasts 8 nights; a holiday still on today counts as this one.
    const lasts = title === "Hanukkah" ? 8 : 1
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + lasts - 1)
    if (end < today) continue
    const inDays = Math.round((midnight(starts).getTime() - today.getTime()) / 86_400_000)
    return { title, day, starts, sundown, inDays }
  }
  return null
}

/** "starts tonight (Dec 4)", "is in 3 days (Dec 25)", "is on now". */
export function whenSaid(h: HolidayNear): string {
  const date = h.starts.toLocaleDateString("en-US", { month: "short", day: "numeric" })
  if (h.inDays < 0) return `is on now`
  if (h.inDays === 0) return h.sundown ? `starts tonight (${date})` : `is today (${date})`
  if (h.inDays === 1) return h.sundown ? `starts tomorrow night (${date})` : `is tomorrow (${date})`
  return `is in ${h.inDays} days (${date})`
}

/** Shipping takes about two days, so an order for a holiday closer than that will not come in time. */
export const SHIP_DAYS = 2

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

/** "monday" in a line → the next Monday (never today). "today" / "tonight" → today. "tomorrow" → tomorrow. */
export function dayNamed(text: string, now: Date): { day: Date; word: string } | null {
  const t = text.toLowerCase()
  if (/\b(?:today|tonight|tn+)\b/.test(t)) return { day: midnight(now), word: "today" }
  if (/\btomorrow\b/.test(t)) return { day: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), word: "tomorrow" }
  const m = /\b(?:(next|this)\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/.exec(t)
  if (!m) return null
  const idx = WEEKDAYS.findIndex((w) => w.startsWith(m[2]!.slice(0, 3)))
  if (idx < 0) return null
  let add = (idx - now.getDay() + 7) % 7
  if (add === 0) add = 7
  if (m[1] === "next" && add < 7) add += 0
  return { day: new Date(now.getFullYear(), now.getMonth(), now.getDate() + add), word: WEEKDAYS[idx]! }
}

/** "Monday Dec 7". */
export function daySay(d: Date): string {
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }).replace(",", "")
}

export { dayKey }

/** The season's trip year: a winter trip asked in December is this winter; spring asked in the fall is next year. */
export function seasonYear(season: string, now: Date): number {
  const m = now.getMonth()
  const y = now.getFullYear()
  const s = season.toLowerCase()
  if (s === "winter") return m >= 9 ? y : y
  if (s === "spring") return m >= 5 ? y + 1 : y
  if (s === "summer") return m >= 8 ? y + 1 : y
  if (s === "fall" || s === "autumn") return m >= 11 ? y + 1 : y
  return y
}
