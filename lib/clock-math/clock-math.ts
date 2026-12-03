/**
 * lib/clock-math/clock-math.ts — "How many minutes until …?" answered by arithmetic (pure)
 *
 * Three shapes, read by code and answered with no model (F7: "how many minutes until Marilyn gets back?" was sent
 * 8 times and timed out each time; "how many minutes until 3:27?" got a false secrets refusal):
 *   until a clock    "how many minutes until 3:27?"                    → the next time the clock reads 3:27
 *   until a thing    "how many minutes until Marilyn gets back?"       → a kept moment ("Marilyn will get home at 2pm")
 *   since a thing    "how many days ago did Marilyn leave for tour?"   → a kept date ("Marilyn left for tour on Nov 10")
 * The kept moments and dates come in as `ClockRow`s (`rows.ts` builds them from told facts and calendar events).
 * A clock question with no row to answer it returns null, so the line goes on to the other lanes.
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

export type ClockAsk =
  | { kind: "until-clock"; unit: ClockUnit; target: Date; said: string }
  | { kind: "until-day"; unit: ClockUnit; target: Date; said: string }
  | { kind: "until-thing"; unit: ClockUnit; subject: string }
  | { kind: "since-thing"; unit: ClockUnit; subject: string }

export interface ClockAnswer {
  text: string
  route: string
  /** The whole number in the unit asked (minutes, days …). */
  value: number
  unit: ClockUnit
  row?: ClockRow
}

const MIN = 60_000
const DAY = 86_400_000
const UNIT = "(minutes?|mins?|hours?|hrs?|days?|weeks?)"
const UNTIL = "(?:until|till|til|'?til|before|to)"
const FILL = "(?:(?:is it|are there|are left|left|do i have|have i got|more|longer)\\s+)*"

function unitOf(word: string | undefined): ClockUnit {
  if (!word) return "span"
  const w = word.toLowerCase()
  if (w.startsWith("m")) return "minutes"
  if (w.startsWith("h")) return "hours"
  if (w.startsWith("d")) return "days"
  return "weeks"
}

/** The first question of the line, without a hello, the "?" and anything after it. */
function firstAsk(text: string): string {
  const t = text
    .trim()
    .replace(/^(?:hey|hi|ok|okay|so|um+|bim)[,!\s]+(?:bim[,!\s]+)?/i, "")
    .split(/\?/)[0]!
  return t.replace(/\s+/g, " ").replace(/[.!\s]+$/, "").trim()
}

/** Reads a clock question. Null when the line is not one. */
export function parseClockAsk(text: string, now: Date): ClockAsk | null {
  const t = firstAsk(text)
  if (t.length > 120) return null
  let m =
    new RegExp(`^how many ${UNIT} ${FILL}${UNTIL} (.+)$`, "i").exec(t) ??
    new RegExp(`^how (?:long|much (?:longer|more time|time))(?: ${FILL})?\\s*${UNTIL} (.+)$`, "i").exec(t)
  if (m) {
    const unit = m.length === 3 ? unitOf(m[1]) : "span"
    const said = (m.length === 3 ? m[2]! : m[1]!).trim()
    const clock = parseClock(said, now)
    if (clock) return { kind: "until-clock", unit, target: clock, said }
    const day = findDay(said, now, "future")
    // Only a line that is all date ("until december 25"), not "until Marilyn leaves on friday".
    if (day && said.slice(0, day.start).trim() === "" && said.slice(day.end).trim() === "") {
      return { kind: "until-day", unit: unit === "span" ? "days" : unit, target: new Date(`${day.iso}T00:00:00`), said }
    }
    return { kind: "until-thing", unit, subject: said }
  }
  m =
    new RegExp(`^how many ${UNIT} ago (?:did|was|were|is it since) (.+)$`, "i").exec(t) ??
    new RegExp(`^how many ${UNIT} (?:has it been|have passed|is it|it'?s been) since (.+)$`, "i").exec(t) ??
    new RegExp(`^how many ${UNIT} since (.+)$`, "i").exec(t)
  if (m) return { kind: "since-thing", unit: unitOf(m[1]), subject: m[2]!.trim() }
  m = /^how long ago (?:did|was|were) (.+)$/i.exec(t) ?? /^how long (?:has it been|is it) since (.+)$/i.exec(t)
  if (m) return { kind: "since-thing", unit: "span", subject: m[1]!.trim() }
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
  const side = (r: ClockRow) => (dir === "until" ? r.at > t - 3 * 3_600_000 : r.at <= t + (r.dayOnly ? DAY : 0))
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
      const v = Math.round((abs / 3_600_000) * 10) / 10
      return { value: v, said: `${v} hour${v === 1 ? "" : "s"}${abs % 3_600_000 >= MIN ? ` (${formatSpan(abs)})` : ""}` }
    }
    case "days": {
      const v = Math.abs(calendarDays(from, to))
      return { value: v, said: `${v} day${v === 1 ? "" : "s"}` }
    }
    case "weeks": {
      const days = Math.abs(calendarDays(from, to))
      const v = Math.round((days / 7) * 10) / 10
      return { value: v, said: `${v} week${v === 1 ? "" : "s"} (${days} days)` }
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

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function dayLabel(at: number): string {
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/**
 * The answer to a clock question, from the clock alone or from `rows`. Null when the line is not a clock question,
 * or when it names something no row holds (the other lanes and the Ask get it then).
 */
export function answerClock(text: string, now: Date, rows: readonly ClockRow[] = []): ClockAnswer | null {
  const ask = parseClockAsk(text, now)
  if (!ask) return null
  const t = now.getTime()
  if (ask.kind === "until-clock") {
    const at = ask.target.getTime()
    const a = amount(at - t, ask.unit === "span" ? "minutes" : ask.unit, false, t, at)
    return { text: `${a.said} until ${formatMoment(at, now)}.`, route: "CLOCK · math · code", value: a.value, unit: ask.unit }
  }
  if (ask.kind === "until-day") {
    const at = ask.target.getTime()
    const a = amount(at - t, ask.unit, true, t, at)
    return { text: `${a.said} until ${dayLabel(at)}.`, route: "CLOCK · math · code", value: a.value, unit: ask.unit }
  }
  const dir = ask.kind === "until-thing" ? "until" : "since"
  const row = matchRow(rows, ask.subject, now, dir)
  if (!row) return null
  const route = `CLOCK · ${row.from} · code`
  // "minutes until" a row known only by its day is still days: say so rather than invent a clock.
  const unit = row.dayOnly && (ask.unit === "minutes" || ask.unit === "hours") ? "days" : ask.unit
  const a = amount(row.at - t, unit, !!row.dayOnly, row.at, t)
  const when = row.dayOnly ? dayLabel(row.at) : formatMoment(row.at, now)
  if (dir === "until") {
    // A told moment that passed is the fact lane's: it says so and asks to be told the next one.
    if (row.at <= t) return row.from === "fact" ? null : { text: `That was ${a.said} ago: ${row.label} (${when}).`, route, value: -a.value, unit, row }
    // "How long until …?" reads as the fact lane always said it.
    if (unit === "span") return { text: `In ${a.said} (at ${when}).`, route, value: a.value, unit, row }
    return { text: `${cap(a.said)}: ${row.label} (${when}).`, route, value: a.value, unit, row }
  }
  return { text: `${cap(a.said)} ago: ${row.label} (${when}).`, route, value: a.value, unit, row }
}
