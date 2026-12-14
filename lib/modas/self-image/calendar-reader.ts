/**
 * lib/modas/self-image/calendar-reader.ts — Calendar reader: routines, people seen, and plans (pure, no model)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §22, slice S14. Reads calendar Stream rows (`lib/stream/calendar.ts`) into proposed
 * self-claims, each citing its `calendar:` rows. Face `lived`: the calendar is part of the record. Order `counted`:
 * code counted the rows. `by: derived`, so a claim lands as `proposed` until you hold it.
 *
 * - **Routine** (`pattern`, spiritual): one title on at least `ROUTINE_MIN` past days across two or more weeks.
 *   "on Tuesdays" when most of them fall on one weekday.
 * - **People seen** (`pattern`, `social:<who>`): a name after "with", "w/", "meet", "see", "visit", "call", or a
 *   name from the person's own people list, on at least `PEOPLE_MIN` past days.
 * - **Plan** (`plan`): each upcoming event within `PLAN_AHEAD_DAYS`, except routines. Social when it names someone.
 *
 * Sentences hold a threshold ("3+ times"), never the running count, so a later read feeds the same claim (new rows,
 * wider seen span) instead of writing a second one. The count lives in the evidence.
 */
import { calendarEventId } from "@/lib/stream/calendar"
import type { StreamRow } from "@/lib/stream/stream"
import type { ClaimProposal } from "@/lib/modas/claim"

export const ROUTINE_MIN = 3
export const PEOPLE_MIN = 2
export const PLAN_AHEAD_DAYS = 60
/** Most rows one claim cites; the latest are kept. */
const MAX_EVIDENCE = 40

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"]

const NAME = String.raw`([A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+)?)`
const NAME_AFTER = new RegExp(String.raw`(?:\bwith|\bw\/|\bmeet(?:ing)?(?: up with)?|\bsee(?:ing)?|\bvisit(?:ing)?|\bcall(?:ing)?|\bdinner|\blunch|\bcoffee|\bdrinks)\s+${NAME}`, "gu")
/** Capitalized words after "with" that name a group or a thing, not a person. */
const NOT_A_PERSON = new Set(["the", "team", "everyone", "friends", "family", "work", "class", "group", "all", "my", "our", "a", "an", "zoom", "meet", "teams", "google"])

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

function weekdayOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d!, 12).getDay()
}

/** Monday-based week key, for "two or more weeks". */
function weekOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number)
  const date = new Date(y!, m! - 1, d!, 12)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number)
  const date = new Date(y!, m! - 1, d! + n, 12)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** People an event title names. `known` is the person's own people list; matched whole-word, any case. */
export function peopleInTitle(title: string, known: readonly string[] = []): string[] {
  const out = new Map<string, string>()
  for (const m of title.matchAll(NAME_AFTER)) {
    const name = m[1]!.trim()
    if (NOT_A_PERSON.has(name.split(/\s+/)[0]!.toLowerCase())) continue
    out.set(norm(name), name)
  }
  const flat = ` ${norm(title)} `
  for (const name of known) {
    const key = norm(name)
    if (key && flat.includes(` ${key} `)) {
      // A known full name wins over a first name the pattern read.
      for (const k of [...out.keys()]) if (key.startsWith(`${k} `)) out.delete(k)
      out.set(key, name.trim())
    }
  }
  return [...out.values()]
}

function span(rows: readonly StreamRow[]) {
  const days = [...new Set(rows.map((r) => r.day))].sort()
  return { days, seenFirst: days[0], seenLast: days[days.length - 1] }
}

function cite(rows: readonly StreamRow[]): string[] {
  return [...new Set(rows.map((r) => r.address))].sort().slice(-MAX_EVIDENCE)
}

export interface CalendarReadOptions {
  /** Names from the person's own people list (People I Know), so "Ada" alone still counts. */
  people?: readonly string[]
}

/** Proposals from calendar rows. `today` splits the record (on or before) from plans (after). */
export function calendarProposals(rows: readonly StreamRow[], today: string, opts: CalendarReadOptions = {}): ClaimProposal[] {
  const calendar = rows.filter((r) => r.source === "calendar" && !r.machine)
  const past = calendar.filter((r) => r.day <= today)
  const out: ClaimProposal[] = []

  // Routines: one title, many past days, more than one week.
  const byTitle = new Map<string, StreamRow[]>()
  for (const row of past) {
    const key = norm(row.text)
    if (key) byTitle.set(key, [...(byTitle.get(key) ?? []), row])
  }
  const routines = new Set<string>()
  for (const [key, group] of byTitle) {
    const { days, seenFirst, seenLast } = span(group)
    if (days.length < ROUTINE_MIN || new Set(days.map(weekOf)).size < 2) continue
    routines.add(key)
    const counts = new Array<number>(7).fill(0)
    for (const d of days) counts[weekdayOf(d)]! += 1
    const top = counts.indexOf(Math.max(...counts))
    const onDay = counts[top]! * 3 >= days.length * 2 ? ` on ${WEEKDAYS[top]}` : ""
    const title = group[group.length - 1]!.text
    out.push({
      title: `Routine: ${title}`,
      text: `"${title}" on the calendar${onDay}, ${ROUTINE_MIN}+ times`,
      me: "spiritual",
      face: "lived",
      kind: "pattern",
      order: "counted",
      by: "derived",
      supportedBy: cite(group),
      seenFirst,
      seenLast,
    })
  }

  // People seen: a name on enough past days.
  const byPerson = new Map<string, { name: string; rows: StreamRow[] }>()
  for (const row of past) {
    for (const name of peopleInTitle(row.text, opts.people)) {
      const key = norm(name)
      const hit = byPerson.get(key) ?? { name, rows: [] }
      hit.rows.push(row)
      byPerson.set(key, hit)
    }
  }
  for (const { name, rows: group } of byPerson.values()) {
    const { days, seenFirst, seenLast } = span(group)
    if (days.length < PEOPLE_MIN) continue
    out.push({
      title: `Sees ${name}`,
      text: `Calendar events with ${name}, ${PEOPLE_MIN}+ times`,
      me: `social:${name}`,
      face: "lived",
      kind: "pattern",
      order: "counted",
      by: "derived",
      supportedBy: cite(group),
      seenFirst,
      seenLast,
    })
  }

  // Plans: upcoming events that are not a routine, one per event.
  const until = addDays(today, PLAN_AHEAD_DAYS)
  const byEvent = new Map<string, StreamRow[]>()
  for (const row of calendar) {
    if (row.day <= today || row.day > until || routines.has(norm(row.text))) continue
    const id = calendarEventId(row.address) ?? row.address
    byEvent.set(id, [...(byEvent.get(id) ?? []), row])
  }
  for (const group of byEvent.values()) {
    const { seenFirst, seenLast } = span(group)
    const title = group[0]!.text
    const who = peopleInTitle(title, opts.people)
    const when = seenFirst === seenLast ? `for ${seenFirst}` : `from ${seenFirst} to ${seenLast}`
    out.push({
      title,
      text: `"${title}" on the calendar ${when}`,
      me: who.length === 1 ? `social:${who[0]}` : "material",
      face: "lived",
      kind: "plan",
      order: "counted",
      by: "derived",
      supportedBy: cite(group),
      seenFirst,
      seenLast,
    })
  }
  return out
}
