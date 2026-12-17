/**
 * lib/item-expert-bimby/when.ts — When did the news happen? Read from your own data (pure)
 *
 * News told to the Item Expert often says when only loosely: "in nov when I
 * flew to ny … night of the show". A note dated the day it was typed loses
 * that. This file finds the day in two steps, code only:
 *
 * 1. **The hint** (`timeHint`). Words that bound a time: a month ("in nov"),
 *    a month and day ("nov 14"), "yesterday", "last night", a weekday,
 *    "last week", "last weekend", "last month", "N days ago". An exact day in
 *    the words wins and needs no search. No hint, no search.
 * 2. **The search** (`guessWhen`). Inside the hint's window, every source that
 *    already keeps days is read for the message's own words: calendar events,
 *    trip itinerary days (their city), Episodes (runs of unusual days, such as
 *    trips), Day Logs, place blocks, spends, texts and chat. Short place names
 *    widen to the city ("ny" reads New York, NYC, Brooklyn …) and event words
 *    widen to their class ("show" reads concert, gig, tickets …). A day scores
 *    by how many sources agree on it. A trip that matches narrows the window
 *    to its days.
 *
 * The result is a proposal: a best day only when one clearly leads, the trip
 * span when one matched, and the lines that say why. The model sees the same
 * lines as `E` facts and may pick a day among them; code checks it.
 */

import type { StreamRow } from "@/lib/stream/stream"
import type { ItemFact } from "./facts"

export interface TimeHint {
  /** Local `YYYY-MM-DD`, inclusive. */
  from: string
  to: string
  /** The words that gave it. */
  phrase: string
  /** The words name one day. */
  exact: boolean
}

export interface WhenSources {
  /** Stream rows by day over the hint's window. */
  rows: ReadonlyMap<string, readonly StreamRow[]>
  /** Trip itinerary days: the day and its city (and the trip's name). */
  trips?: readonly { day: string; city: string; trip?: string }[]
  /** Episodes that overlap the window. */
  episodes?: readonly { from: string; to: string; label?: string; kind: string }[]
  /** Day Log text by day. */
  dayLogs?: readonly { day: string; text: string }[]
  /** Names for the item (a person's full name, nicknames): rows with them count. */
  names?: readonly string[]
}

export interface WhenDay {
  day: string
  score: number
  /** "calendar: Foxtide at Brooklyn Steel 20:00" */
  lines: string[]
}

export interface WhenGuess {
  hint: TimeHint
  /** The day, when the words name it or one day clearly leads. */
  on?: string
  /** "said": the words named it. "data": one day led. Absent: no pick. */
  by?: "said" | "data"
  /** A trip that matched, which bounds the day. */
  span?: { from: string; to: string; label: string }
  /** Best days first, at most five. */
  days: WhenDay[]
}

// ---------------------------------------------------------------- days

const pad = (n: number) => String(n).padStart(2, "0")
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at = (y: number, m: number, d: number) => new Date(y, m, d, 12)
const plus = (d: Date, n: number) => at(d.getFullYear(), d.getMonth(), d.getDate() + n)
const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number)
  return at(y!, m! - 1, d!)
}

export function daysIn(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = toDate(from); dayKey(d) <= to && out.length < 400; d = plus(d, 1)) out.push(dayKey(d))
  return out
}

const WEEKDAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
const WEEKDAY_NAME = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTH_NAME = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "Sat Nov 14". */
export function dayLabel(day: string): string {
  const d = toDate(day)
  return `${WEEKDAY_NAME[d.getDay()]} ${MONTH_NAME[d.getMonth()]} ${d.getDate()}`
}

// ---------------------------------------------------------------- the hint

const MONTHS: [RegExp, number][] = [
  [/jan(?:uary)?/, 0],
  [/feb(?:ruary)?/, 1],
  [/mar(?:ch)?/, 2],
  [/apr(?:il)?/, 3],
  [/may/, 4],
  [/june?/, 5],
  [/july?/, 6],
  [/aug(?:ust)?/, 7],
  [/sep(?:t(?:ember)?)?/, 8],
  [/oct(?:ober)?/, 9],
  [/nov(?:ember)?/, 10],
  [/dec(?:ember)?/, 11],
]
const MONTH_RE = `(${MONTHS.map(([re]) => re.source).join("|")})`
const monthOf = (word: string) => MONTHS.find(([re]) => new RegExp(`^(?:${re.source})$`).test(word))?.[1] ?? -1

/** The latest past (or current) occurrence of month `m`. */
function lastMonth(m: number, now: Date): number {
  return m <= now.getMonth() ? now.getFullYear() : now.getFullYear() - 1
}

/** The latest day on or before `now` that is `m`/`d`. */
function lastDay(m: number, d: number, now: Date): Date {
  const y = lastMonth(m, now)
  const date = at(y, m, d)
  return date.getTime() > now.getTime() + 43_200_000 ? at(y - 1, m, d) : date
}

const DAY_NUM = /(\d{1,2})(?:st|nd|rd|th)?/

/** Words that bound when the news happened, or null. Never a future window. */
export function timeHint(said: string, now = new Date()): TimeHint | null {
  const t = ` ${said.toLowerCase().replace(/[’']/g, "'")} `
  const today = at(now.getFullYear(), now.getMonth(), now.getDate())
  const one = (d: Date, phrase: string): TimeHint => ({ from: dayKey(d), to: dayKey(d), phrase, exact: true })
  const span = (a: Date, b: Date, phrase: string): TimeHint => ({ from: dayKey(a), to: dayKey(b.getTime() > today.getTime() ? today : b), phrase, exact: false })

  // "nov 14", "november 14th", "14 nov", "the 14th of november"
  let m = new RegExp(`\\b${MONTH_RE}\\.?\\s+${DAY_NUM.source}\\b(?!\\s*(?:am|pm|:))`).exec(t)
  if (m && monthOf(m[1]!) >= 0 && Number(m[2]) >= 1 && Number(m[2]) <= 31) return one(lastDay(monthOf(m[1]!), Number(m[2]), now), m[0].trim())
  m = new RegExp(`\\b(?:the\\s+)?${DAY_NUM.source}\\s+(?:of\\s+)?${MONTH_RE}\\b`).exec(t)
  if (m && monthOf(m[2]!) >= 0 && Number(m[1]) >= 1 && Number(m[1]) <= 31) return one(lastDay(monthOf(m[2]!), Number(m[1]), now), m[0].trim())
  // "11/14" (month first)
  m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(t)
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : undefined
    return one(y ? at(y, Number(m[1]) - 1, Number(m[2])) : lastDay(Number(m[1]) - 1, Number(m[2]), now), m[0])
  }
  if (/\b(yesterday|last night)\b/.test(t)) return one(plus(today, -1), /\byesterday\b/.test(t) ? "yesterday" : "last night")
  if (/\b(today|tonight|this morning|this afternoon|this evening)\b/.test(t)) return one(today, "today")
  m = /\b(\d+|a few|a couple(?: of)?|couple|few|two|three)\s+(day|week)s?\s+ago\b/.exec(t)
  if (m) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : /couple|two/.test(m[1]!) ? 2 : 3
    const days = m[2] === "week" ? n * 7 : n
    const slack = m[2] === "week" ? 4 : /few|couple/.test(m[1]!) ? 2 : 1
    return span(plus(today, -days - slack), plus(today, -days + slack), m[0])
  }
  m = /\b(last|this past|on|this)\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(t)
  if (m) {
    const want = WEEKDAY.indexOf(m[2]!)
    let back = (today.getDay() - want + 7) % 7
    if (back === 0 && m[1] !== "this") back = 7
    return one(plus(today, -back), m[0])
  }
  if (/\blast weekend\b/.test(t)) {
    const sat = plus(today, -(((today.getDay() - 6 + 7) % 7) || 7))
    return span(sat, plus(sat, 1), "last weekend")
  }
  if (/\blast week\b/.test(t)) {
    const monday = plus(today, -(((today.getDay() + 6) % 7) + 7))
    return span(monday, plus(monday, 6), "last week")
  }
  if (/\b(this week|earlier this week)\b/.test(t)) return span(plus(today, -((today.getDay() + 6) % 7)), today, "this week")
  if (/\blast month\b/.test(t)) {
    const first = at(today.getFullYear(), today.getMonth() - 1, 1)
    return span(first, at(first.getFullYear(), first.getMonth() + 1, 0), "last month")
  }
  // "in nov", "back in november", "early dec". "may" and "march" only after a lead word.
  m = new RegExp(`\\b(in|during|back in|early|late|mid|since|last|this|that)?\\s*-?${MONTH_RE}\\b`).exec(t)
  while (m) {
    const word = m[2]!
    const month = monthOf(word)
    const loose = /^(may|mar|march|jun|sep|dec)$/.test(word) || word.length < 3
    if (month >= 0 && (m[1] || !loose)) {
      const y = lastMonth(month, now)
      let a = at(y, month, 1)
      let b = at(y, month + 1, 0)
      if (m[1] === "early") b = at(y, month, 12)
      else if (m[1] === "mid") (a = at(y, month, 9)), (b = at(y, month, 22))
      else if (m[1] === "late") a = at(y, month, 18)
      return span(a, b, m[0].trim())
    }
    const rest = new RegExp(`\\b(in|during|back in|early|late|mid|since|last|this|that)?\\s*-?${MONTH_RE}\\b`, "g")
    rest.lastIndex = m.index + m[0].length
    m = rest.exec(t)
  }
  return null
}

/**
 * A month the words name with a lead ("in may", "early dec"), when they do not
 * name the day. The day is the 1st of that month, in the latest year that is
 * not still ahead. "may" and "march" still need the lead word.
 */
export function monthMention(said: string, now = new Date()): { on: string; phrase: string } | null {
  const t = ` ${said.toLowerCase().replace(/[’']/g, "'")} `
  const re = new RegExp(`\\b(in|during|back in|early|late|mid|since|last|this|that)\\s+${MONTH_RE}\\b`, "g")
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    const month = monthOf(m[2]!)
    if (month < 0) continue
    const y = lastMonth(month, now)
    return { on: `${y}-${pad(month + 1)}-01`, phrase: m[0].trim() }
  }
  return null
}

// ---------------------------------------------------------------- the words

const STOP = new Set(
  "the a an and or but so to of in on at for with from by as is was were be been are am i me my we us our you your it its this that these those there then than when while also more most recently recent only just got get went go going come came hang hung out over up down into about again still really very some any all one two night day days week weeks month time times together visit visited see saw met meet thing things stuff lot back early late mid last next yesterday today tonight ago few couple once did do does done had has have will would could should can like know think".split(
    " ",
  ),
)

/** Short place names that read as their city, and the city's parts. General geography, never one person's places. */
const PLACE: Record<string, string[]> = {
  ny: ["new york", "nyc", "brooklyn", "manhattan", "queens"],
  nyc: ["new york", "nyc", "brooklyn", "manhattan", "queens"],
  la: ["los angeles", "lax"],
  sf: ["san francisco", "sfo"],
  dc: ["washington", "dca"],
  philly: ["philadelphia"],
  nola: ["new orleans"],
  vegas: ["las vegas"],
  ldn: ["london"],
}

/** Event words and their class: a show reads as a concert, a gig, tickets. */
const KIND: [RegExp, string[]][] = [
  [/^(show|shows|gig|gigs|concert|concerts|tour|festival)$/, ["show", "concert", "gig", "tour", "tickets", "festival", "live"]],
  [/^(flew|fly|flying|flight|flights|plane)$/, ["flight", "airport", "airlines", "boarding", "flew"]],
  [/^(drove|drive|road)$/, ["drive", "gas", "road trip"]],
  [/^(dinner|lunch|brunch|breakfast)$/, ["dinner", "lunch", "brunch", "restaurant"]],
  [/^(wedding|party|birthday)$/, ["wedding", "party", "birthday"]],
]

/** The message's own words, widened: places to their city, event words to their class. */
export function cueWords(said: string, hint?: TimeHint | null): { words: string[]; places: string[] } {
  const t = (hint ? said.toLowerCase().replace(hint.phrase, " ") : said.toLowerCase()).replace(/[’']/g, "'")
  const words = new Set<string>()
  const places = new Set<string>()
  for (const raw of t.split(/[^a-z0-9']+/)) {
    const w = raw.replace(/'s$/, "")
    if (!w) continue
    if (PLACE[w]) {
      for (const p of PLACE[w]!) places.add(p)
      continue
    }
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w) || monthOf(w) >= 0) continue
    const kind = KIND.find(([re]) => re.test(w))
    if (kind) for (const k of kind[1]) words.add(k)
    else words.add(w)
  }
  return { words: [...words], places: [...places] }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const hitsIn = (text: string, words: readonly string[]) => {
  const t = text.toLowerCase()
  return words.filter((w) => new RegExp(`(^|[^a-z0-9])${esc(w)}`, "i").test(t))
}

// ---------------------------------------------------------------- the search

/** How much one row from a source says about a day. A calendar event is planned; a place block is where you were. */
const WEIGHT: Partial<Record<StreamRow["source"], number>> = { calendar: 3, block: 2, spend: 2, text: 1, chat: 1, ingest: 1, item: 0.5, activity: 0.5 }

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const clock = (min?: number) => (min == null ? "" : ` ${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`)

/** Read every source in the hint's window for the message's words. */
export function guessWhen(said: string, hint: TimeHint, src: WhenSources): WhenGuess {
  if (hint.exact) return { hint, on: hint.from, by: "said", days: [{ day: hint.from, score: 0, lines: [`your words: "${hint.phrase}"`] }] }
  const { words, places } = cueWords(said, hint)
  const names = (src.names ?? []).map((n) => n.toLowerCase().trim()).filter((n) => n.length > 2)
  const all = [...words, ...places]
  const byDay = new Map<string, WhenDay>()
  const add = (day: string, score: number, line: string) => {
    if (day < hint.from || day > hint.to || score <= 0) return
    const d = byDay.get(day) ?? { day, score: 0, lines: [] }
    d.score += score
    if (d.lines.length < 6 && !d.lines.includes(line)) d.lines.push(line)
    byDay.set(day, d)
  }

  // Trips: an itinerary city or an Episode named for a place in the words. Its days bound the answer.
  let span: WhenGuess["span"]
  const tripDays = (src.trips ?? []).filter((t) => t.day >= hint.from && t.day <= hint.to && hitsIn(`${t.city} ${t.trip ?? ""}`, all).length)
  if (tripDays.length) {
    const sorted = tripDays.map((t) => t.day).sort()
    span = { from: sorted[0]!, to: sorted.at(-1)!, label: tripDays[0]!.trip || `trip: ${tripDays[0]!.city}` }
    for (const t of tripDays) add(t.day, 1, `trip day: ${t.city}`)
  }
  const travel = places.length > 0 || words.includes("flight")
  for (const e of src.episodes ?? []) {
    if (e.to < hint.from || e.from > hint.to) continue
    const named = e.label ? hitsIn(e.label, all).length > 0 : false
    if (!named && !(travel && e.kind === "trip")) continue
    if (!span || named) span = { from: e.from > hint.from ? e.from : hint.from, to: e.to < hint.to ? e.to : hint.to, label: e.label || `${e.kind} ${dayLabel(e.from)} to ${dayLabel(e.to)}` }
    for (const day of daysIn(e.from, e.to)) add(day, named ? 1 : 0.5, `episode: ${e.label || e.kind}`)
  }

  for (const log of src.dayLogs ?? []) {
    const hit = hitsIn(log.text, all)
    if (hit.length) add(log.day, 2 * Math.min(hit.length, 3), `day log: ${hit.join(", ")}`)
  }

  for (const [day, rows] of src.rows) {
    for (const r of rows) {
      if (r.machine) continue
      const text = `${r.text} ${r.with ?? ""}`
      const hit = hitsIn(text, all)
      const person = names.some((n) => text.toLowerCase().includes(n))
      const w = WEIGHT[r.source] ?? 0.5
      if (!hit.length && !person) continue
      // A text with the person alone says little; with a word from the news it counts.
      const score = w * Math.min(hit.length, 2) + (person ? (hit.length ? 1 : 0.5) : 0)
      add(day, score, `${r.source === "block" ? "place/block" : r.source}: ${clip(r.text)}${r.source === "block" ? clock(r.startMin) : ""}${r.with ? ` (${r.with})` : ""}`)
    }
  }

  let days = [...byDay.values()]
  if (span) {
    const inSpan = days.filter((d) => d.day >= span!.from && d.day <= span!.to)
    if (inSpan.length) days = inSpan
  }
  days.sort((a, b) => b.score - a.score || b.day.localeCompare(a.day))
  days = days.slice(0, 5)
  const [best, next] = days
  // One day leads when it has real weight and clearly beats the next.
  const leads = !!best && best.score >= 3 && (!next || best.score >= next.score * 1.5)
  return { hint, ...(leads ? { on: best!.day, by: "data" as const } : {}), ...(span ? { span } : {}), days }
}

// ---------------------------------------------------------------- for the model and the card

/** The guess as `E` facts, so the model can name the day and cite why. */
export function whenFacts(guess: WhenGuess): ItemFact[] {
  const out: ItemFact[] = []
  const push = (label: string, text: string, ref?: string) => out.push({ id: `E${out.length + 1}`, section: "When", label, text, ...(ref ? { ref } : {}) })
  push("Time in the news", `"${guess.hint.phrase}" reads as ${guess.hint.exact ? dayLabel(guess.hint.from) : `${dayLabel(guess.hint.from)} to ${dayLabel(guess.hint.to)}`}`)
  if (guess.span) push("Trip", `${guess.span.label}: ${dayLabel(guess.span.from)} to ${dayLabel(guess.span.to)}`)
  for (const d of guess.days) push(`${d.day} ${dayLabel(d.day)}`, d.lines.join("; ") || "(no rows)", d.day)
  if (!guess.hint.exact && !guess.days.length) push("Search", "No calendar event, trip, place, spend, text or day log in that window shares words with the news.")
  return out
}

/** The day the model named, kept only when it is one of the searched days (or inside the trip). */
export function checkWhen(raw: unknown, guess: WhenGuess): string | undefined {
  if (typeof raw !== "string") return undefined
  const day = raw.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined
  if (guess.days.some((d) => d.day === day)) return day
  if (guess.span && day >= guess.span.from && day <= guess.span.to) return day
  return undefined
}

/** "Happened Sat Nov 14: calendar … ; place …" for the card. */
export function whenWhy(guess: WhenGuess, day: string | undefined): string[] {
  if (!day) return guess.span ? [`During ${guess.span.label}, ${dayLabel(guess.span.from)} to ${dayLabel(guess.span.to)}`] : []
  const d = guess.days.find((x) => x.day === day)
  return [...(d?.lines ?? []), ...(guess.span ? [`${guess.span.label}, ${dayLabel(guess.span.from)} to ${dayLabel(guess.span.to)}`] : [])].slice(0, 5)
}
