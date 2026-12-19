/**
 * lib/told-bimby/read.ts — Read a long "told" line into one of three files (pure)
 *
 * Three readers, one per class of line. Each parses with rules alone, so it runs with LLM off; no
 * small model is needed anywhere here. The past-day story lands on the day its Flight or Trip
 * records name (`findStoryDay`, a past-day `matchWhen`), never on a guessed sentence.
 *
 * - `readPastDayStory`: "when I flew to New York in November … got to the airport at 11pm, had
 *   nowhere to go, met up with Ada Lovelace. Lessons: be more communicative, book flights well in
 *   advance" → a story about a past day, the people named in it, and the lessons it states.
 * - `readLaunchBefore`: "I want to launch A, B and C before New York" → the named projects and the
 *   trip place whose departure day is their deadline.
 * - `readWorkBlock`: "I've mostly been working on Lighthouse Film this whole time with short asides
 *   on Moth Parade" → the operation and the asides.
 *
 * Pure: no stores, no models. The same words give the same read in tests and in chat.
 */

import { readDay } from "@/lib/day-log-bimby/amend"
import { coreName } from "@/lib/head-list-bimby/read"
import { wordsOf } from "@/lib/self-ask/answer"

// ── small helpers ───────────────────────────────────────────────────────────

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const isMonthWord = (s: string) => MONTH_NAMES.includes(s.trim().toLowerCase())
const clean = (s: string) => s.replace(/\s+/g, " ").trim()

// ── the past-day story ─────────────────────────────────────────────────────

export interface StoryRead {
  /** The line, as said. */
  text: string
  /** The place named after a travel verb, "New York". */
  place?: string
  /** The month named, as a calendar month (0–11) and the year it resolves to. */
  month?: { month: number; year: number }
  monthLabel?: string
  /** A specific day said ("nov 14", "yesterday"), already `YYYY-MM-DD`. */
  explicitDay?: string
  /** People named in the line (known people matched, plus a title-cased name after a person verb). */
  people: string[]
  /** Lessons stated as reminders. */
  lessons: string[]
}

/** The day a story is about: a date, why, and whether it was guessed (a month with no matching record). */
export interface StoryDay {
  date: string
  why: string
  guessed?: boolean
}

/** A record a story can land on: a past flight or trip. */
export interface StoryRecord {
  title: string
  /** Local `YYYY-MM-DD`. */
  date: string
  where?: string
}

/** "when I flew to …", "when I was in …", "the time I went to …", "back when I visited …". */
const TRAVEL_PAST = /\b(?:when|the\s+time|that\s+time|back\s+when|once)\s+(?:i|we)\s+(?:flew|went|was|visited|travel(?:l)?ed|stayed|drove|flew)\s+(?:to|in|into|around|near|at)\b/i
/** "that trip to …", "my trip to …". */
const TRIP_TO = /\b(?:that|my|our|the)\s+trip\s+to\b/i

const isTravelStory = (t: string) => TRAVEL_PAST.test(t) || TRIP_TO.test(t)

/** A title-cased place after a travel verb ("flew to New York", "was in Paris"), not a month name. */
export function readPlace(text: string): string | undefined {
  const m = /\b(?:flew|went|was|visited|travel(?:l)?ed|stayed|flew|drove)\s+(?:to|in|into|around|near|at)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/.exec(text)
  if (m && !isMonthWord(m[1]!)) return clean(m[1]!)
  const t = /\b(?:trip|flight|visit)\s+to\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/.exec(text)
  if (t && !isMonthWord(t[1]!)) return clean(t[1]!)
  return undefined
}

/** A month named in the line, and the year it resolves to (this year, or last when that month is ahead). */
export function readMonth(text: string, now: Date): { month: number; year: number; label: string } | undefined {
  const m = new RegExp(`\\b(${MONTH_NAMES.join("|")})\\b`, "i").exec(text)
  if (!m) return undefined
  const month = MONTH_NAMES.indexOf(m[1]!.toLowerCase())
  const yearSaid = /\b(\d{4})\b/.exec(text)
  let year = yearSaid ? Number(yearSaid[1]) : now.getFullYear()
  if (!yearSaid && new Date(year, month, 1).getTime() > now.getTime()) year -= 1
  return { month, year, label: cap(m[1]!.toLowerCase()) }
}

/** A title-cased name: "Ada", "Ada Lovelace" (at most three words). */
const NAME = `[A-Z][a-z]+(?:\\s+[A-Z][a-z]+){0,2}`
/** A person verb, then the names it takes ("met up with Ada", "hung out with Carl Jung and Ada Lovelace"). */
const REL_VERBS = new RegExp(`\\b(?:met(?:\\s+up)?\\s+with|hung\\s+out\\s+with|stayed\\s+with|crashed\\s+with|caught\\s+up\\s+with|ran\\s+into|had\\s+(?:dinner|coffee|lunch|breakfast)\\s+with|got\\s+(?:dinner|coffee|lunch)\\s+with)\\s+(${NAME}(?:\\s+(?:,|&|and)\\s+${NAME})*)\\b`, "g")

/** Words that are never a person even when title-cased after a person verb. */
const PERSON_STOP = new Set(["the", "a", "an", "my", "our", "his", "her", "their", "some", "this", "that", "new", "old", "my", "friends", "friend", "family", "parents", "everyone", "someone", "anyone"])

/** People named in the line: known names matched whole, plus a title-cased name after a person verb. */
export function readPeople(text: string, knownPeople: readonly string[]): string[] {
  const out: string[] = []
  const push = (name: string) => {
    const n = clean(name)
    if (n.length < 2 || isMonthWord(n)) return
    if (PERSON_STOP.has(n.toLowerCase().split(" ")[0]!)) return
    if (!out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n)
  }
  for (const name of knownPeople) {
    if (name.length < 2) continue
    if (new RegExp(`\\b${esc(name)}\\b`, "i").test(text)) push(name)
  }
  for (const m of text.matchAll(REL_VERBS)) {
    for (const name of m[1]!.split(/\s*(?:,|&|and)\s*/i)) push(name)
  }
  return out
}

/** Lessons stated as reminders: a "lessons:" / "reminders:" list, or "I learned …", "next time I'll …", "note to self …". */
export function readLessons(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\b(?:lessons?|reminders?|takeaways?)\s*[:：]\s*([^.!?\n]+)/gi)) {
    for (const s of m[1]!.split(/\s*(?:,|;|\band\b)\s*/i)) {
      const c = clean(s)
      if (c.length >= 3 && c.length <= 80) out.push(c)
    }
  }
  for (const m of text.matchAll(/\b(?:i\s+(?:learned|learnt|realized|realised)(?:\s+that)?|next\s+time\s+i'?ll|note\s+to\s+self)\s+(?:to\s+)?(.{4,80}?)[\s.!]*$/gim)) {
    const c = clean(m[1]!)
    if (c && c.length <= 80) out.push(c)
  }
  return [...new Set(out.map((s) => clean(s)))].filter(Boolean)
}

/**
 * A story about a past day. Null for anything else. A story names a past place or month (so it is
 * about a day), and carries enough of a telling to file: more than a bare "I flew to New York".
 */
export function readPastDayStory(text: string, now: Date, knownPeople: readonly string[]): StoryRead | null {
  const t = text.trim()
  if (!t || t.length > 900 || /\?\s*$/.test(t)) return null
  if (!isTravelStory(t)) return null
  const place = readPlace(t)
  const month = readMonth(t, now)
  const explicitDay = readDay(t, now) ?? undefined
  if (!place && !month && !explicitDay) return null
  // A bare "I flew to New York" is not a telling; a story has a beat or a tail.
  if (!explicitDay && t.length < 40 && !/(?:\.\.\.|…|\bthen\b|\bgot\b|\bmet\b|\bhad\b)/i.test(t)) return null
  return {
    text: t,
    ...(place ? { place } : {}),
    ...(month ? { month: { month: month.month, year: month.year }, monthLabel: month.label } : {}),
    ...(explicitDay ? { explicitDay } : {}),
    people: readPeople(t, knownPeople),
    lessons: readLessons(t),
  }
}

const monthOf = (date: string) => Number(date.slice(5, 7)) - 1
const yearOf = (date: string) => Number(date.slice(0, 4))

/** Last day of a month in the past, for a story that named a month but no record matched. */
function lastPastDayInMonth(month: number, year: number, now: Date): Date | null {
  const last = new Date(year, month + 1, 0)
  return last.getTime() <= now.getTime() ? last : null
}

/** The day a story is about, from its records (past flights and trips), or the month it named as a guess. */
export function findStoryDay(story: StoryRead, records: readonly StoryRecord[], now: Date): StoryDay | null {
  if (story.explicitDay) return { date: story.explicitDay, why: "the day you said" }
  const today = iso(now)
  const past = records.filter((r) => r.date < today)
  if (story.place) {
    const keys = wordsOf(story.place).filter((w) => w.length > 2)
    const scored = past
      .map((r) => {
        const ws = new Set(wordsOf(`${r.title} ${r.where ?? ""}`))
        const hits = keys.filter((k) => ws.has(k) || [...ws].some((w) => w.startsWith(k) || (k.startsWith(w) && w.length > 3))).length
        return { r, hits }
      })
      .filter((s) => s.hits > 0)
    if (story.month) {
      const inMonth = scored.filter((s) => monthOf(s.r.date) === story.month!.month && yearOf(s.r.date) === story.month!.year)
      const pool = inMonth.length ? inMonth : scored
      if (pool.length) {
        const best = [...pool].sort((a, b) => b.r.date.localeCompare(a.r.date))[0]!
        return { date: best.r.date, why: `${best.r.title} (${story.monthLabel})` }
      }
    }
    if (scored.length) {
      const best = [...scored].sort((a, b) => b.r.date.localeCompare(a.r.date))[0]!
      return { date: best.r.date, why: best.r.title }
    }
  }
  if (story.month) {
    const d = lastPastDayInMonth(story.month.month, story.month.year, now)
    if (d) return { date: iso(d), why: `the ${story.monthLabel} you named (no matching record)`, guessed: true }
  }
  return null
}

// ── launch-before-trip ─────────────────────────────────────────────────────

export interface LaunchRead {
  /** The named projects or operations. */
  items: string[]
  /** The trip place whose departure day is their deadline. */
  place: string
}

/** Words that are never a project's name in a "launch … before …" line. */
const GENERIC_ITEM = /^(?:all|everything|every|each|both|these|those|this|that|my|the|our)\b/i

/** "launch A, B and C before New York". A `goal:` line is the head-list lane's, not this one. */
export function readLaunchBefore(text: string): LaunchRead | null {
  const t = text.trim()
  if (!t || t.length > 300 || /\?\s*$/.test(t)) return null
  if (/^\s*(?:my\s+|the\s+)?goal\s*[:\-–]/i.test(t)) return null
  if (!/\blaunch\b/i.test(t)) return null
  const m = /\blaunch\b\s+([\s\S]+?)\s+(?:before|by|ahead\s+of|prior\s+to)\s+([\s\S]+?)[\s.!]*$/i.exec(t)
  if (!m) return null
  const items = m[1]!
    .split(/\s*(?:,|\band\b|&)\s*/i)
    .map((s) => coreName(s))
    .map((s) => clean(s))
    .filter((s) => s.length > 1 && !GENERIC_ITEM.test(s))
  const place = m[2]!
    .trim()
    .replace(/^(?:i\s+(?:leave|fly|go|travel|head)\s+(?:for\s+|on\s+|to\s+)?|my\s+(?:trip|flight)\s+to\s+|the\s+|our\s+)+/i, "")
    .trim()
  if (items.length < 1 || place.length < 2) return null
  return { items, place }
}

// ── mostly-working-on ──────────────────────────────────────────────────────

export interface WorkRead {
  /** The operation the work was on. */
  op: string
  /** The things the line says the work had short asides on. */
  asides: string[]
}

/** "I've mostly been working on X this whole time with short asides on Y". */
export function readWorkBlock(text: string): WorkRead | null {
  const t = text.trim()
  if (!t || t.length > 400) return null
  if (!/mostly\s+(?:been\s+)?working\s+on\b/i.test(t)) return null
  const tail = t.replace(/^[\s\S]*?\bmostly\s+(?:been\s+)?working\s+on\b/i, "").trim()
  if (!tail) return null
  let opPart = tail
  let asidesText = ""
  const aside = /\s+with\s+(?:short\s+|brief\s+|little\s+|tiny\s+)?asides?\s+(?:on|to|toward(?:s)?|for)\s+/i.exec(tail)
  if (aside) {
    opPart = tail.slice(0, aside.index)
    asidesText = tail.slice(aside.index + aside[0].length).trim()
  }
  opPart = opPart
    .replace(/\s+(?:this|the)\s+whole\s+time\b[\s\S]*$/, "")
    .replace(/\s+all\s+day\b[\s\S]*$/, "")
    .replace(/\s+all\s+along\b[\s\S]*$/, "")
    .replace(/[\s.!]+$/, "")
    .trim()
  const op = coreName(opPart)
  if (op.length < 2) return null
  const asides = asidesText
    ? asidesText
        .split(/\s*(?:,|\band\b|&)\s*/i)
        .map((s) => coreName(s))
        .map((s) => clean(s))
        .filter((s) => s.length > 1)
    : []
  return { op, asides }
}
