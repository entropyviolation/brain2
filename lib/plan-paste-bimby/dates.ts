/**
 * lib/plan-paste-bimby/dates.ts — Calendar days said in a plan, on the plan's own clock
 *
 * Pure. "Dec 18", "Friday Dec 18", "Wed Dec 23 to Thu Dec 24", "Dec 16-17",
 * "May 10, 2027", "tonight", "by Thursday night". A day with no year takes the
 * plan's year, or the next one when the month is well before the plan's month.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`
const WEEKDAY = String.raw`(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|urday|rsday)?\.?,?`
const ONE = String.raw`(?:${WEEKDAY}\s+)?(${MONTH})\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*[-–]\s*(\d{1,2})(?:st|nd|rd|th)?)?(?:,?\s+((?:19|20)\d{2}))?`
const ONE_RE = new RegExp(`\\b${ONE}\\b`, "gi")
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

export interface SaidDate {
  /** `YYYY-MM-DD`, the first day. */
  start: string
  /** `YYYY-MM-DD`, the last day of a range, else the same as start. */
  end: string
  raw: string
  index: number
}

function iso(y: number, m: number, d: number): string | null {
  const date = new Date(y, m, d)
  if (date.getMonth() !== m || date.getDate() !== d) return null
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

function yearFor(month: number, ref: Date): number {
  return month < ref.getMonth() - 2 ? ref.getFullYear() + 1 : ref.getFullYear()
}

export function isoOf(date: Date): string {
  return iso(date.getFullYear(), date.getMonth(), date.getDate())!
}

export function dayOf(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

/** The plan's own day, from a meta line like "Dec 16, 2026 · @someone". */
export function planDay(meta: string, fallback: Date): Date {
  const found = datesIn(meta, fallback)[0]
  return found ? dayOf(found.start)! : fallback
}

/** Every calendar day said, in order. Ranges ("Dec 20 to Dec 21", "Dec 16-17") are one date. */
export function datesIn(text: string, ref: Date): SaidDate[] {
  const out: SaidDate[] = []
  for (const match of text.matchAll(ONE_RE)) {
    const month = MONTHS.indexOf(match[1]!.slice(0, 3).toLowerCase())
    const year = match[4] ? Number(match[4]) : yearFor(month, ref)
    const start = iso(year, month, Number(match[2]))
    if (!start) continue
    const end = match[3] ? iso(year, month, Number(match[3])) : start
    out.push({ start, end: end ?? start, raw: match[0], index: match.index ?? 0 })
  }
  // "Dec 20 to Dec 21": fold the second into the first.
  const folded: SaidDate[] = []
  for (const date of out) {
    const prev = folded.at(-1)
    if (prev) {
      const between = text.slice(prev.index + prev.raw.length, date.index)
      if (/^\s*(?:to|through|thru|until|[-–])\s*$/i.test(between)) {
        prev.end = date.end
        prev.raw = text.slice(prev.index, date.index + date.raw.length)
        continue
      }
    }
    folded.push({ ...date })
  }
  const relative = /\b(tonight|today|tomorrow|this (?:morning|afternoon|evening))\b/i.exec(text)
  if (relative && !folded.length) {
    const day = new Date(ref)
    if (/tomorrow/i.test(relative[1]!)) day.setDate(day.getDate() + 1)
    const key = isoOf(day)
    folded.push({ start: key, end: key, raw: relative[0], index: relative.index })
  }
  return folded
}

/** "by Thursday night" → the next Thursday on or after the plan's day. */
export function weekdayDate(text: string, ref: Date): SaidDate | null {
  const m = /\b(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday|s|r|rs)?\b/i.exec(text)
  if (!m) return null
  const want = DAYS.indexOf(m[1]!.slice(0, 3).toLowerCase())
  if (want < 0) return null
  const day = new Date(ref)
  day.setDate(day.getDate() + ((want - day.getDay() + 7) % 7))
  const key = isoOf(day)
  return { start: key, end: key, raw: m[0], index: m.index }
}

/** "noon PT", "6 pm PT", "about 6pm": the clock words, kept as said. */
export function clockWords(text: string): string {
  const m = /\b(?:at\s+)?(?:about\s+)?(noon|midnight|\d{1,2}(?::\d{2})?\s*(?:am|pm))(\s+(?:PT|PST|ET|EST|CT|MT|UTC|GMT))?\b/i.exec(text)
  return m ? `${m[1]}${m[2] ?? ""}`.trim() : ""
}
