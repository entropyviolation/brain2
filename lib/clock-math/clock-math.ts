/**
 * lib/clock-math/clock-math.ts — Questions about time, answered by arithmetic (pure)
 *
 * Counted in code, so no model is asked (F7: "how many minutes until Marilyn gets back?" was sent 8 times and
 * timed out each time; "how many minutes until 3:27?" got a false secrets refusal):
 *   until a clock    "how many minutes until 3:27?"                    → the next time the clock reads 3:27
 *   until a moment   "how many hours until sunday 8am?"               → the next Sunday at 8, or a kept moment
 *   until a day      "how many days until christmas?", "until 2027"    → the next such day
 *   until a period   "how many days are left in 2026?"                → today through the period's last day
 *   since a thing    "how many days ago did Marilyn leave for tour?"   → a kept date ("Marilyn left for tour on Nov 10")
 *   now              "what time is it?", "what day is it?"            → the clock in front of you
 * The kept moments and dates come in as `ClockRow`s (`rows.ts` builds them from told facts and calendar events).
 * A question that names something no row holds returns null, so the line goes on to the other lanes.
 */

import { factTokens, formatMoment, formatSpan, parseClock } from "@/lib/ingest/bim-facts"
import { findDay } from "@/lib/ingest/bim-tell"

export type ClockUnit = "minutes" | "hours" | "days" | "weeks" | "span"

/** A moment something happened or will happen, with the words that name it. */
export interface ClockRow {
  /** As kept: "Marilyn will get home", "Marilyn left for tour on November 10". */
  label: string
  /** ms. */
  at: number
  /** The date alone is known (an all-day event, a note that names a day): count days, not minutes. */
  dayOnly?: boolean
  /** Where it came from, shown on the route: `fact`, `note`, `event`. */
  from: string
}

/** A day or moment the line names. `dayOnly` means no clock was said, so count days rather than invent one. */
export interface When {
  at: number
  dayOnly: boolean
  /** Day-only: "Sunday", "Dec 25", "Christmas", "the end of the year". */
  label?: string
}

export type ClockAsk =
  | { kind: "until-clock"; unit: ClockUnit; target: Date; said: string }
  | { kind: "until-day"; unit: ClockUnit; target: Date; said: string; label?: string; dayOnly?: boolean }
  | { kind: "until-period"; unit: ClockUnit; end: Date; label: string; said: string }
  | { kind: "until-thing"; unit: ClockUnit; subject: string }
  | { kind: "since-thing"; unit: ClockUnit; subject: string }
  | { kind: "now-clock" }
  | { kind: "today-date" }

export interface ClockAnswer {
  text: string
  route: string
  /** The whole number in the unit asked (minutes, days …). */
  value: number
  unit: ClockUnit
  row?: ClockRow
}

const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const UNIT = "(minutes?|mins?|hours?|hrs?|days?|weeks?)"
const UNTIL = "(?:until|till|til|'?til|before|to)"
const FILL = "(?:(?:is it|are there|is left|are left|have left|has left|left|remaining|remain|do i have|have i got|more|longer)\\s+)*"

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const DOW = "(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)"
const DOW_RE = new RegExp(`\\b(?:(next|this|coming|on)\\s+)?${DOW}\\b`, "i")
const DAY_INDEX: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tues: 2, tue: 2, wednesday: 3, wed: 3,
  thursday: 4, thurs: 4, thur: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
}
const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4,
  jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
}

function unitOf(word: string | undefined): ClockUnit {
  if (!word) return "span"
  const w = word.toLowerCase()
  if (w.startsWith("m")) return "minutes"
  if (w.startsWith("h")) return "hours"
  if (w.startsWith("d")) return "days"
  return "weeks"
}

/** The first question of the line, without a hello, a lead-in, the "?" and anything after it. */
function firstAsk(text: string): string {
  const t = text
    .trim()
    .replace(/^(?:hey|hi|ok|okay|so|um+|bim)[,!\s]+(?:bim[,!\s]+)?/i, "")
    .replace(/^(?:do you know|can you tell me|can you say|tell me|i'?m wondering|wondering|quick question[:,]?)\s+/i, "")
    .split(/\?/)[0]!
  return t.replace(/\s+/g, " ").replace(/\b(?:please|pls)$/i, "").replace(/[,.;!\s]+$/, "").trim()
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function addDays(d: Date, n: number): Date {
  const out = startOfDay(d)
  out.setDate(out.getDate() + n)
  return out
}

function dayNumber(word: string): number | null {
  return DAY_INDEX[word.toLowerCase()] ?? null
}

/** A part of the day read as a clock: morning 9, afternoon 2, evening 6, tonight 8, night 9. */
function partOfDayDate(word: string, now: Date): Date | null {
  const w = word.toLowerCase().replace(/\s+/g, " ").trim()
  const m = /^(?:(?:this|the)\s+|in\s+the\s+)?(morning|afternoon|evening|night|tonight|midday)$/.exec(w)
  if (!m) return null
  const part = m[1]!
  if (part === "tonight") {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0)
    return at.getTime() > now.getTime() ? at : null
  }
  const hour = part === "morning" ? 9 : part === "afternoon" ? 14 : part === "evening" ? 18 : part === "midday" ? 12 : 21
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0)
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1)
  return at
}

/** "sunday 8am", "8am on sunday", "monday morning". The next time that weekday and clock come round. */
function weekdayWhen(phrase: string, now: Date): When | null {
  const m = DOW_RE.exec(phrase)
  const target = m ? dayNumber(m[2]!) : null
  if (!m || target == null) return null
  const rest = `${phrase.slice(0, m.index)} ${phrase.slice(m.index + m[0].length)}`
    .replace(/\b(?:at|on|by|around|about|the|of)\b/gi, " ")
    .replace(/[,.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  const base = startOfDay(now)
  const label = `${WEEKDAYS[target]!.charAt(0).toUpperCase()}${WEEKDAYS[target]!.slice(1)}`
  if (!rest) {
    const ahead = (target - base.getDay() + 7) % 7 || 7
    return { at: addDays(base, ahead).getTime(), dayOnly: true, label }
  }
  const clock = parseClock(rest, now) ?? partOfDayDate(rest, now)
  if (!clock) return null
  const ahead = (target - base.getDay() + 7) % 7
  const at = new Date(base.getFullYear(), base.getMonth(), base.getDate() + ahead, clock.getHours(), clock.getMinutes())
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 7)
  return { at: at.getTime(), dayOnly: false }
}

/** The next month-day, counting today as that day. */
function namedDate(now: Date, month: number, day: number): number {
  const today = startOfDay(now)
  const thisYear = new Date(today.getFullYear(), month, day)
  return (thisYear.getTime() < today.getTime() ? new Date(today.getFullYear() + 1, month, day) : thisYear).getTime()
}

/** Fourth Thursday of November. */
function thanksgiving(now: Date): number {
  const today = startOfDay(now)
  const nth = (year: number) => {
    const first = new Date(year, 10, 1).getDay()
    return new Date(year, 10, 1 + ((4 - first + 7) % 7) + 21)
  }
  const thisYear = nth(today.getFullYear())
  return (thisYear.getTime() < today.getTime() ? nth(today.getFullYear() + 1) : thisYear).getTime()
}

/** The next Monday: the end of this week, or the start of the next when today is a Monday. */
function nextMonday(now: Date): number {
  const base = startOfDay(now)
  return addDays(base, (1 - base.getDay() + 7) % 7 || 7).getTime()
}

function dayLabel(at: number): string {
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** A day named in full: a holiday, a boundary, a bare year or month. Null when it is not one. */
function namedDay(phrase: string, now: Date): When | null {
  const p = phrase
    .toLowerCase()
    .replace(/[.?!]+$/g, "")
    .replace(/^(?:on|by|around|about)\s+/, "")
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
  const today = startOfDay(now)
  if (/^(?:christmas|xmas)(?: day)?$/.test(p)) return { at: namedDate(now, 11, 25), dayOnly: true, label: "Christmas" }
  if (/^(?:christmas|xmas) eve$/.test(p)) return { at: namedDate(now, 11, 24), dayOnly: true, label: "Christmas Eve" }
  if (/^new year'?s?(?: day)?$/.test(p)) return { at: new Date(today.getFullYear() + 1, 0, 1).getTime(), dayOnly: true, label: "New Year" }
  if (/^new year'?s? eve$/.test(p)) return { at: namedDate(now, 11, 31), dayOnly: true, label: "New Year's Eve" }
  if (/^halloween$/.test(p)) return { at: namedDate(now, 9, 31), dayOnly: true, label: "Halloween" }
  if (/^valentine'?s?(?: day)?$/.test(p)) return { at: namedDate(now, 1, 14), dayOnly: true, label: "Valentine's Day" }
  if (/^thanksgiving$/.test(p)) return { at: thanksgiving(now), dayOnly: true, label: "Thanksgiving" }
  if (/^(?:this )?weekend$/.test(p)) {
    const ahead = (6 - today.getDay() + 7) % 7
    return { at: addDays(today, ahead).getTime(), dayOnly: true, label: "the weekend" }
  }
  if (/^(?:end of (?:the |this )?day|end of today|days end)$/.test(p)) {
    return { at: addDays(today, 1).getTime(), dayOnly: true, label: "the end of the day" }
  }
  if (/^(?:end of (?:the |this )?week|week end)$/.test(p)) return { at: nextMonday(now), dayOnly: true, label: "the end of the week" }
  if (/^end of (?:the |this )?month$/.test(p)) return { at: new Date(today.getFullYear(), today.getMonth() + 1, 1).getTime(), dayOnly: true, label: "the end of the month" }
  if (/^end of (?:the |this )?year$/.test(p)) return { at: new Date(today.getFullYear() + 1, 0, 1).getTime(), dayOnly: true, label: "the end of the year" }
  const endYear = /^end of (\d{4})$/.exec(p)
  if (endYear) {
    const y = Number(endYear[1])
    const end = new Date(y + 1, 0, 1)
    return end.getTime() > now.getTime() ? { at: end.getTime(), dayOnly: true, label: `the end of ${y}` } : null
  }
  const endMonth = /^end of ([a-z]{3,9})$/.exec(p)
  if (endMonth && MONTHS[endMonth[1]!] !== undefined) {
    const m = MONTHS[endMonth[1]!]!
    const y = m < today.getMonth() ? today.getFullYear() + 1 : today.getFullYear()
    const end = new Date(y, m + 1, 1)
    const name = new Date(y, m, 1).toLocaleDateString("en-US", { month: "long" })
    return end.getTime() > now.getTime() ? { at: end.getTime(), dayOnly: true, label: `the end of ${name}` } : null
  }
  const year = /^(?:year )?(\d{4})$/.exec(p)
  if (year) {
    const y = Number(year[1])
    const at = new Date(y, 0, 1)
    if (at.getTime() <= today.getTime()) return null
    return { at: at.getTime(), dayOnly: true, label: `Jan 1, ${y}` }
  }
  const month = /^([a-z]{3,9})$/.exec(p)
  if (month && MONTHS[month[1]!] !== undefined) {
    const m = MONTHS[month[1]!]!
    const at = new Date(today.getFullYear(), m, 1)
    if (at.getTime() < today.getTime()) at.setFullYear(at.getFullYear() + 1)
    const name = at.toLocaleDateString("en-US", { month: "short" })
    return { at: at.getTime(), dayOnly: true, label: `${name} 1` }
  }
  return null
}

/** A date, a weekday, a named day, or a part of the day, with a clock when one was said. */
function resolveWhen(phrase: string, now: Date): When | null {
  const p = phrase.toLowerCase().replace(/[.?!]+$/g, "").replace(/\s+/g, " ").trim()
  if (!p) return null
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p)
  if (iso) {
    const at = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    if (at.getFullYear() === Number(iso[1]) && at.getMonth() === Number(iso[2]) - 1 && at.getDate() === Number(iso[3])) {
      return { at: at.getTime(), dayOnly: true, label: dayLabel(at.getTime()) }
    }
  }
  const clock = parseClock(p, now) ?? partOfDayDate(p, now)
  if (clock) return { at: clock.getTime(), dayOnly: false }
  // "Tonight" at 11pm has already started; do not let findDay read it as today and answer "today is today".
  if (/^(?:(?:this|the)\s+|in the\s+)?(?:morning|afternoon|evening|night|tonight|midday)$/.test(p)) return null
  const weekday = weekdayWhen(p, now)
  if (weekday) return weekday
  const hit = findDay(p, now, "future")
  if (hit) {
    const rest = `${p.slice(0, hit.start)} ${p.slice(hit.end)}`
      .replace(/\b(?:at|on|by|around|about)\b/gi, " ")
      .replace(/[,.]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
    const midnight = new Date(`${hit.iso}T00:00:00`)
    if (!rest) return { at: midnight.getTime(), dayOnly: true, label: dayLabel(midnight.getTime()) }
    const onDay = parseClock(rest, now) ?? partOfDayDate(rest, now)
    if (!onDay) return null
    const at = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate(), onDay.getHours(), onDay.getMinutes())
    return { at: at.getTime(), dayOnly: false }
  }
  return namedDay(p, now)
}

/** Where a "left in …" period ends: `end` is the first moment that is no longer in it. */
function resolvePeriod(phrase: string, now: Date): { end: number; label: string } | null {
  const p = phrase
    .toLowerCase()
    .replace(/[.?!]+$/g, "")
    .replace(/\b(?:the|this|current)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  const today = startOfDay(now)
  if (!p || /^(?:today|day|tonight)$/.test(p)) return { end: addDays(today, 1).getTime(), label: "today" }
  if (p === "week") return { end: nextMonday(now), label: "the week" }
  if (p === "month") {
    const name = today.toLocaleDateString("en-US", { month: "long" })
    return { end: new Date(today.getFullYear(), today.getMonth() + 1, 1).getTime(), label: name }
  }
  const yearMatch = /^(?:year )?(\d{4})$/.exec(p)
  const year = yearMatch ? Number(yearMatch[1]) : p === "year" ? today.getFullYear() : null
  if (year !== null) {
    const end = new Date(year + 1, 0, 1)
    return end.getTime() > now.getTime() ? { end: end.getTime(), label: String(year) } : null
  }
  const month = /^([a-z]{3,9})$/.exec(p)
  if (month && MONTHS[month[1]!] !== undefined) {
    const m = MONTHS[month[1]!]!
    const y = m < today.getMonth() ? today.getFullYear() + 1 : today.getFullYear()
    const end = new Date(y, m + 1, 1)
    const name = new Date(y, m, 1).toLocaleDateString("en-US", { month: "long" })
    return end.getTime() > now.getTime() ? { end: end.getTime(), label: name } : null
  }
  return null
}

/** Reads a clock question. Null when the line is not one. */
export function parseClockAsk(text: string, now: Date): ClockAsk | null {
  const t = firstAsk(text)
  if (t.length > 200) return null
  let m =
    new RegExp(`^how many ${UNIT} ${FILL}${UNTIL} (.+)$`, "i").exec(t) ??
    new RegExp(`^how (?:long|much (?:longer|more time|time))(?: ${FILL})?\\s*${UNTIL} (.+)$`, "i").exec(t)
  if (m) {
    const unit = m.length === 3 ? unitOf(m[1]) : "span"
    const said = (m.length === 3 ? m[2]! : m[1]!).trim()
    const clock = parseClock(said, now)
    if (clock) return { kind: "until-clock", unit, target: clock, said }
    const when = resolveWhen(said, now)
    if (when) {
      if (when.dayOnly) return { kind: "until-day", unit: unit === "span" ? "days" : unit, target: new Date(when.at), said, label: when.label, dayOnly: true }
      return { kind: "until-day", unit, target: new Date(when.at), said, dayOnly: false }
    }
    // "… left to go in 2026" was read as "to" + the subject "go in 2026": the period is the question.
    const periodPhrase = said.replace(/^(?:go(?:ing)?\s+)?(?:in|of)\s+/i, "").trim()
    if (periodPhrase !== said) {
      const period = resolvePeriod(periodPhrase, now)
      if (period) return { kind: "until-period", unit, end: new Date(period.end), label: period.label, said }
    }
    return { kind: "until-thing", unit, subject: said }
  }
  // "minutes until 5:30", "hours left till 9pm": the bare form counts only when it names a clock or a day.
  // "to" is left out here so "days to go" and "hours to spare" stay plain lines.
  m = new RegExp(`^${UNIT} ${FILL}(?:until|till|til|'?til|before) (.+)$`, "i").exec(t)
  if (m) {
    const unit = unitOf(m[1])
    const said = m[2]!.trim()
    const clock = parseClock(said, now)
    if (clock) return { kind: "until-clock", unit, target: clock, said }
    const when = resolveWhen(said, now)
    if (when) return { kind: "until-day", unit, target: new Date(when.at), said, ...(when.dayOnly ? { label: when.label } : {}), dayOnly: when.dayOnly }
  }
  m =
    new RegExp(`^how many ${UNIT} ago (?:did|was|were|is it since) (.+)$`, "i").exec(t) ??
    new RegExp(`^how many ${UNIT} (?:has it been|have passed|is it|it'?s been) since (.+)$`, "i").exec(t) ??
    new RegExp(`^how many ${UNIT} since (.+)$`, "i").exec(t)
  if (m) return { kind: "since-thing", unit: unitOf(m[1]), subject: m[2]!.trim() }
  m = /^how long ago (?:did|was|were) (.+)$/i.exec(t) ?? /^how long (?:has it been|is it) since (.+)$/i.exec(t)
  if (m) return { kind: "since-thing", unit: "span", subject: m[1]!.trim() }
  // "How many days are left in 2026?", "how many hours left today", "how much time do we have left this year".
  m =
    new RegExp(`^how many ${UNIT} (?:are there |is there |are |is |do (?:i|we) have |have (?:i|we) got )?(?:still |more )*(?:left|remaining|remain|to go)(?: (?:in|of|on|for))?\\s*(.*)$`, "i").exec(t) ??
    new RegExp(`^how many ${UNIT} (?:of|in|on) (.+?) (?:are |is )?(?:still )?(?:left|remaining)$`, "i").exec(t)
  if (m) {
    const unit = unitOf(m[1])
    const phrase = m[2]!.trim()
    // "How many days are left?" with nothing named leans on the thread; only a span or a clock defaults to today.
    if (!phrase && (unit === "days" || unit === "weeks")) return null
    const period = resolvePeriod(phrase, now)
    if (period) return { kind: "until-period", unit, end: new Date(period.end), label: period.label, said: t }
    return null
  }
  m = /^how (?:much (?:time|longer)|long|longer)(?: (?:is|do (?:i|we) have|have (?:i|we) got))?(?: still)? (?:left|remaining)(?: (?:in|of|on|for))? *(.*)$/i.exec(t)
  if (m) {
    const period = resolvePeriod(m[1]!.trim(), now)
    if (period) return { kind: "until-period", unit: "span", end: new Date(period.end), label: period.label, said: t }
    return null
  }
  if (/^(?:what(?:'s| is)? the time|what time is it(?: now| right now)?|do you know (?:the|what) time it is)$/i.test(t)) return { kind: "now-clock" }
  if (/^(?:what(?:'s| is)? (?:the |today'?s )?(?:date|day)|what (?:day|date) is it(?: today)?|what day is today|what is today'?s date)$/i.test(t)) return { kind: "today-date" }
  return null
}

/** Past and irregular forms read as the word a kept row would use. */
const LEMMA: Record<string, string> = {
  left: "leave", went: "go", gone: "go", came: "come", got: "get", flew: "fly", flown: "fly", took: "take",
  saw: "see", seen: "see", ate: "eat", began: "begin", started: "start", arrived: "home", landed: "land", returned: "home",
}

function words(text: string): string[] {
  return factTokens(text).map((w) => LEMMA[w] ?? w)
}

/** Whole calendar days from `a` to `b`. */
function calendarDays(a: number, b: number): number {
  const day = (ms: number) => {
    const d = new Date(ms)
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  }
  return Math.round((day(b) - day(a)) / DAY)
}

/** The row a subject names: every word of the subject is in the row. Upcoming rows for "until", past ones for "since". */
export function matchRow(rows: readonly ClockRow[], subject: string, now: Date, dir: "until" | "since"): ClockRow | null {
  const want = words(subject)
  if (!want.length) return null
  const t = now.getTime()
  const scored = rows
    .map((r) => {
      const have = new Set(words(r.label))
      const hit = want.filter((w) => have.has(w)).length
      return { r, hit }
    })
    // Every word, or all but one of three or more ("how many minutes until marilyn finally gets back").
    .filter(({ hit }) => hit === want.length || (want.length >= 3 && hit >= want.length - 1))
  const side = (r: ClockRow) => (dir === "until" ? r.at > t - 3 * HOUR : r.at <= t + (r.dayOnly ? DAY : 0))
  const pick = scored
    .filter(({ r }) => side(r))
    .sort((a, b) => b.hit - a.hit || (dir === "until" ? a.r.at - b.r.at : b.r.at - a.r.at))
  return pick[0]?.r ?? null
}

function amount(ms: number, unit: ClockUnit, dayOnly: boolean, from: number, to: number): { value: number; said: string } {
  const abs = Math.abs(ms)
  switch (unit) {
    case "minutes": {
      const v = Math.round(abs / MIN)
      return { value: v, said: `${v} minute${v === 1 ? "" : "s"}${v >= 60 ? ` (${formatSpan(abs)})` : ""}` }
    }
    case "hours": {
      const mins = Math.round(abs / MIN)
      const v = Math.round((abs / HOUR) * 10) / 10
      // Under an hour, minutes read better than "0.7 hours"; a part hour reads as hours and minutes.
      if (mins < 60) return { value: v, said: `${mins} minute${mins === 1 ? "" : "s"}` }
      if (abs % HOUR === 0) return { value: v, said: `${v} hour${v === 1 ? "" : "s"}` }
      return { value: v, said: formatSpan(abs) }
    }
    case "days": {
      const v = Math.abs(calendarDays(from, to))
      return { value: v, said: `${v} day${v === 1 ? "" : "s"}` }
    }
    case "weeks": {
      const days = Math.abs(calendarDays(from, to))
      const v = Math.round((days / 7) * 10) / 10
      return { value: v, said: `${v} week${v === 1 ? "" : "s"} (${days} day${days === 1 ? "" : "s"})` }
    }
    case "span": {
      if (dayOnly) {
        const v = Math.abs(calendarDays(from, to))
        return { value: v, said: `${v} day${v === 1 ? "" : "s"}` }
      }
      return { value: Math.round(abs / MIN), said: formatSpan(abs) }
    }
  }
}

/**
 * The answer to a clock question, from the clock alone or from `rows`. Null when the line is not a clock question,
 * or when it names something no row holds (the other lanes and the Ask get it then).
 */
export function answerClock(text: string, now: Date, rows: readonly ClockRow[] = []): ClockAnswer | null {
  const ask = parseClockAsk(text, now)
  if (!ask) return null
  const t = now.getTime()
  const route = "CLOCK · math · code"
  if (ask.kind === "now-clock") {
    const clock = formatMoment(t, now)
    return { text: `It's ${clock}.`, route: "CLOCK · clock · code", value: now.getHours() * 60 + now.getMinutes(), unit: "minutes" }
  }
  if (ask.kind === "today-date") {
    const date = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
    return { text: `${date}.`, route: "CLOCK · date · code", value: 0, unit: "days" }
  }
  if (ask.kind === "until-clock") {
    const at = ask.target.getTime()
    const a = amount(at - t, ask.unit === "span" ? "minutes" : ask.unit, false, t, at)
    return { text: `${a.said} until ${formatMoment(at, now)}.`, route, value: a.value, unit: ask.unit }
  }
  if (ask.kind === "until-day") {
    const at = ask.target.getTime()
    if (ask.dayOnly) {
      const days = calendarDays(t, at)
      const label = ask.label ?? dayLabel(at)
      if (days < 0) return null
      if (days === 0) return { text: `${cap(label)} is today.`, route, value: 0, unit: "days" }
      const unit = ask.unit === "minutes" || ask.unit === "hours" ? "days" : ask.unit
      const a = amount(at - t, unit, true, t, at)
      return { text: `${a.said} until ${label}.`, route, value: a.value, unit }
    }
    if (at <= t) return null
    if (ask.unit === "span") {
      return { text: `In ${formatSpan(at - t)} (at ${formatMoment(at, now)}).`, route, value: Math.round((at - t) / MIN), unit: "span" }
    }
    const a = amount(at - t, ask.unit, false, t, at)
    return { text: `${a.said} until ${formatMoment(at, now)}.`, route, value: a.value, unit: ask.unit }
  }
  if (ask.kind === "until-period") {
    const end = ask.end.getTime()
    if (end <= t) return null
    const days = Math.abs(calendarDays(t, end))
    if (ask.unit === "span") {
      if (ask.label === "today") return { text: `${formatSpan(end - t)} left today.`, route, value: Math.round((end - t) / MIN), unit: "span" }
      return { text: `${days} day${days === 1 ? "" : "s"} left in ${ask.label}.`, route, value: days, unit: "days" }
    }
    // A day asked in days is still answered in hours: "0 days left today" helps nobody.
    const unit = ask.label === "today" && ask.unit === "days" ? "hours" : ask.unit
    const a = amount(end - t, unit, false, t, end)
    const where = ask.label === "today" ? "left today" : `left in ${ask.label}`
    return { text: `${a.said} ${where}.`, route, value: a.value, unit }
  }
  const dir = ask.kind === "until-thing" ? "until" : "since"
  const row = matchRow(rows, ask.subject, now, dir)
  if (!row) return null
  const rowRoute = `CLOCK · ${row.from} · code`
  // "minutes until" a row known only by its day is still days: say so rather than invent a clock.
  const unit = row.dayOnly && (ask.unit === "minutes" || ask.unit === "hours") ? "days" : ask.unit
  const a = amount(row.at - t, unit, !!row.dayOnly, row.at, t)
  const when = row.dayOnly ? dayLabel(row.at) : formatMoment(row.at, now)
  if (dir === "until") {
    // A told moment that passed is the fact lane's: it says so and asks to be told the next one.
    if (row.at <= t) return row.from === "fact" ? null : { text: `That was ${a.said} ago: ${row.label} (${when}).`, route: rowRoute, value: -a.value, unit, row }
    // "How long until …?" reads as the fact lane always said it.
    if (unit === "span") return { text: `In ${a.said} (at ${when}).`, route: rowRoute, value: a.value, unit, row }
    return { text: `${cap(a.said)}: ${row.label} (${when}).`, route: rowRoute, value: a.value, unit, row }
  }
  return { text: `${cap(a.said)} ago: ${row.label} (${when}).`, route: rowRoute, value: a.value, unit, row }
}
