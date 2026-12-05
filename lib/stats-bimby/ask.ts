/**
 * lib/stats-bimby/ask.ts — The Stats BIMBY: "what time do I shower on average?", counted in code
 *
 * A question about a habit of yours in numbers (the usual time of day, the usual length, how often) is
 * answered from your own data with no model. Each time the thing happened is one sample. Samples come from
 * tracked entries (pen, title or note names it) and from your BIM lines that say it with a time ("getting in
 * the shower"). A line and an entry on the same day within 45 minutes are one sample; the entry wins.
 *
 * Times of day are averaged on the clock face (a circular mean), so 11:50 PM and 12:30 AM average to about
 * 12:10 AM, not noon. The reply names the window, the count, and the rows it used.
 *
 * Pure: give it a `VaultSnapshot`. Lane `stats` in `lib/ingest/bim-lanes.ts`.
 */

import { parseWhen, type Window } from "@/lib/bim-flow/compute"
import { PERSON_SCOPES, termsMatched } from "@/lib/bim-flow/retrieve"
import { contentWords, type VaultSnapshot } from "@/lib/bim-flow/vault-search"

/**
 * A question mark or a question opener. Kept here, not imported from `chat-router.ts`, so a test that mocks the
 * router does not take this lane down with it.
 */
const looksLikeQuestion = (t: string) => /\?/.test(t) || /^(when|what|how|who|where|which|why|did|do|does|have|has|was|were|is|am|are|can|could|should|tell me|show me)\b/i.test(t.trim())

export type StatsMeasure = "time-of-day" | "duration" | "frequency"

export interface StatsQuestion {
  measure: StatsMeasure
  /** Subject words, as `contentWords` gives them ("shower"). */
  terms: string[]
}

export interface StatsSample {
  date: string
  /** Minutes after local midnight. */
  min: number
  /** Minutes long, for a tracked entry with a length. */
  len?: number
  from: "tracked" | "line"
  /** One evidence row. */
  row: string
}

export interface StatsAnswer {
  text: string
  confidence: "high" | "medium" | "low"
  evidence: string[]
  samples: number
}

const AVG = /\b(on average|average|avg|usually|usual|typically|typical|normally|generally|tend to|most days|mean|median)\b/
const TIME_Q = /\b(what time|what hour|at what time|when)\b/
const DUR_Q = /\bhow long\b|\b(duration|length)\b/
const FREQ_Q = /\bhow often\b|\bhow many times (a|per|each|every) (day|week|month)\b|\btimes (a|per) (day|week|month)\b/
/** "what time do i need to leave" asks about a plan, not a habit. */
const PLAN = /\b(need to|have to|should|gotta|supposed to|going to|gonna|will)\b/

/** Words that shape the question, not its subject. */
const STAT_WORDS = new Set(
  `time hour hours minute minutes average avg usually usual typically typical normally generally tend most days day
  mean median often long many times week weeks month months year per each every take takes took spend spent duration
  length last past this today yesterday recently lately start starts`
    .split(/\s+/)
    .filter(Boolean),
)

/** The question, or null when the line is not a numbers question about a habit. */
export function readStatsQuestion(text: string): StatsQuestion | null {
  const t = text.trim().toLowerCase()
  if (!t || t.length > 200 || !looksLikeQuestion(t)) return null
  // "how long since I showered" and "when did I last …" are last-time questions; other lanes answer those.
  if (/\b(since|last time|did i last|was the last)\b/.test(t)) return null
  let measure: StatsMeasure | null = null
  if (FREQ_Q.test(t)) measure = "frequency"
  else if (DUR_Q.test(t) && AVG.test(t)) measure = "duration"
  else if (TIME_Q.test(t) && AVG.test(t)) measure = "time-of-day"
  // "what time do i shower" in the present tense is a habit question too.
  else if (/^what time do i\b/.test(t) && !PLAN.test(t)) measure = "time-of-day"
  if (!measure) return null
  const terms = contentWords(t).filter((w) => !STAT_WORDS.has(w))
  return terms.length ? { measure, terms } : null
}

const pad = (n: number) => String(n).padStart(2, "0")
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (key: string, n: number) => dateKey(new Date(new Date(`${key}T12:00:00`).getTime() + n * 86400_000))
const daysIn = (w: Window) => Math.round((new Date(`${w.to}T12:00:00`).getTime() - new Date(`${w.from}T12:00:00`).getTime()) / 86400_000) + 1

/** 0–1439 → "9:05 AM". */
export function clock12(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m % 60)} ${h < 12 ? "AM" : "PM"}`
}

const hm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`
const len = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${Math.round(min % 60)}m` : `${Math.round(min)} min`)

/** A line that says it happened at that moment, not a plan, a question, or a memory. */
const NOT_NOW = /\b(need to|have to|should|gonna|going to|want to|wanna|later|tomorrow|tonight i will|plan|remind|yesterday|earlier|last night|didn'?t|did not|haven'?t|forgot|skip(ped)?|no time|could|might|would|likely|probably|maybe)\b/
/** A command or a quoted name ("rename this conversation "grocery and cooking""), not a happening. */
const COMMAND = /^(rename|add|remove|delete|create|make|send|remind|note|mark|to do|todo|groc|list|show|pull up)\b|["“”]/
/** "cooking ideas", "shower plan": the word names a topic, not a time it happened. */
const topicOf = (term: string) => new RegExp(`\\b${term}\\w*\\s+(ideas?|lists?|plans?|recipes?|things|stuff|notes?|products?)\\b`)
const FIRST_PERSON = /\b(i|im|i'm|me|my|we)\b/

/** Every time the subject happened inside the window, oldest first. */
export function collectSamples(snap: VaultSnapshot, terms: string[], win: Window, asked?: string): StatsSample[] {
  const h = snap.history
  if (!h) return []
  const all = (s: string) => termsMatched(s, terms) === terms.length
  const names = h.scopeNames ?? {}
  const tracked: StatsSample[] = h.entries
    .filter((e) => PERSON_SCOPES.includes(e.scope) && e.confirmed !== false && e.date >= win.from && e.date <= win.to && all(`${e.pen} ${e.text}`))
    .map((e) => ({
      date: e.date,
      min: e.startMin,
      ...(e.instant ? {} : { len: Math.max(0, e.endMin - e.startMin) }),
      from: "tracked" as const,
      row: `${e.date} ${hm(e.startMin)}${e.instant ? "" : `–${hm(e.endMin)}`} · ${names[e.scope] ?? e.scope} · ${`${e.pen}${e.text && e.text !== e.pen ? ` · ${e.text}` : ""}`.slice(0, 140)}`,
    }))
  const said = (asked ?? "").trim().toLowerCase()
  const people = (snap.people ?? []).flatMap((p) => p.names.map((n) => n.toLowerCase().split(/\s+/)[0]!)).filter((n) => n.length >= 3 && !terms.includes(n))
  const lines: StatsSample[] = []
  for (const l of [...h.feed, ...h.logs]) {
    const text = l.text.trim()
    const lower = text.toLowerCase()
    if (!text || text.length > 240 || lower === said || looksLikeQuestion(text) || NOT_NOW.test(lower) || COMMAND.test(lower) || !all(text)) continue
    if (terms.some((t) => topicOf(t).test(lower))) continue
    // "Carl woke up early" is about Carl: a line that names someone you know counts only when it also says I.
    if (people.some((n) => new RegExp(`\\b${n.replace(/[^\p{L}\p{N}]/gu, "")}\\b`, "u").test(lower)) && !FIRST_PERSON.test(lower)) continue
    const at = new Date(l.at)
    if (Number.isNaN(at.getTime())) continue
    const date = dateKey(at)
    if (date < win.from || date > win.to) continue
    const min = at.getHours() * 60 + at.getMinutes()
    lines.push({ date, min, from: "line", row: `${date} ${hm(min)} · BIM line · ${text.slice(0, 140)}` })
  }
  // One happening, said twice (a line and the entry it made, or a feed row and its log item), is one sample.
  const kept: StatsSample[] = []
  for (const s of [...tracked, ...lines]) {
    if (kept.some((k) => k.date === s.date && Math.abs(k.min - s.min) <= 45)) continue
    kept.push(s)
  }
  return kept.sort((a, b) => a.date.localeCompare(b.date) || a.min - b.min)
}

/** Mean time of day on the clock face, and each sample's distance from it (−720…720). */
export function clockMean(mins: number[]): { mean: number; offsets: number[] } {
  const r = (m: number) => (m / 1440) * 2 * Math.PI
  const x = mins.reduce((s, m) => s + Math.cos(r(m)), 0)
  const y = mins.reduce((s, m) => s + Math.sin(r(m)), 0)
  const mean = ((((Math.atan2(y, x) / (2 * Math.PI)) * 1440) % 1440) + 1440) % 1440
  const offsets = mins.map((m) => {
    let d = m - mean
    if (d > 720) d -= 1440
    if (d <= -720) d += 1440
    return d
  })
  return { mean, offsets }
}

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b)
  const i = (s.length - 1) * q
  const lo = Math.floor(i)
  return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (i - lo)
}

const PART = (m: number) => (m >= 300 && m < 720 ? "morning" : m >= 720 && m < 1020 ? "afternoon" : m >= 1020 && m < 1320 ? "evening" : "night")

/** The subject as you said it, for the reply ("shower"). */
const subjectOf = (q: StatsQuestion) => q.terms.join(" ")

/**
 * Answer one stats question. The window is a time word in the line, else the last 90 days; with fewer than
 * three samples there, the last year. Null when the subject never shows up with a time, so later lanes try.
 */
export function answerStats(snap: VaultSnapshot, q: StatsQuestion, text: string, now: Date): StatsAnswer | null {
  const today = dateKey(now)
  const named = parseWhen(text, now)
  let win: Window = named ?? { from: addDays(today, -89), to: today, label: "the last 90 days" }
  let samples = collectSamples(snap, q.terms, win, text)
  if (!named && samples.length < 3) {
    const year: Window = { from: addDays(today, -364), to: today, label: "the last year" }
    const more = collectSamples(snap, q.terms, year, text)
    if (more.length > samples.length) ((win = year), (samples = more))
  }
  if (!samples.length) return null
  const subject = subjectOf(q)
  const days = new Set(samples.map((s) => s.date)).size
  const fromLines = samples.filter((s) => s.from === "line").length
  const basis = `${samples.length} time${samples.length === 1 ? "" : "s"} on ${days} day${days === 1 ? "" : "s"} in ${win.label}`
  const mix = fromLines ? ` (${samples.length - fromLines} tracked, ${fromLines} from what you told BIM)` : ""
  const thin = samples.length < 3 ? " That is too few to call it a habit yet." : ""
  const confidence: StatsAnswer["confidence"] = samples.length >= 8 ? "high" : samples.length >= 3 ? "medium" : "low"
  const facts: string[] = []
  let said = ""

  if (q.measure === "time-of-day") {
    const { mean, offsets } = clockMean(samples.map((s) => s.min))
    const median = mean + quantile(offsets, 0.5)
    const lo = mean + quantile(offsets, 0.25)
    const hi = mean + quantile(offsets, 0.75)
    const parts = new Map<string, number>()
    for (const s of samples) parts.set(PART(s.min), (parts.get(PART(s.min)) ?? 0) + 1)
    const split = [...parts.entries()].sort((a, b) => b[1] - a[1]).map(([p, n]) => `${n} ${p === "night" ? "at night" : `in the ${p}`}`)
    said =
      `On average you ${subject} around ${clock12(mean)}` +
      (samples.length >= 4 ? `; half the time between ${clock12(lo)} and ${clock12(hi)}` : "") +
      `. Median ${clock12(median)}. From ${basis}${mix}: ${split.join(", ")}.${thin}`
    facts.push(`MEAN TIME (clock-face mean): ${clock12(mean)}`, `MEDIAN: ${clock12(median)}`, `MIDDLE HALF: ${clock12(lo)} to ${clock12(hi)}`)
  } else if (q.measure === "duration") {
    const lens = samples.filter((s) => s.len != null && s.len > 0).map((s) => s.len!)
    if (!lens.length) {
      said = `Your ${subject} shows up ${basis}, but none has a length: they are moments or lines, not tracked blocks. Track it on the grid with a start and an end and I can time it.`
    } else {
      const mean = lens.reduce((a, b) => a + b, 0) / lens.length
      said =
        `${subject[0]!.toUpperCase()}${subject.slice(1)}: about ${len(mean)} on average (median ${len(quantile(lens, 0.5))}, shortest ${len(Math.min(...lens))}, longest ${len(Math.max(...lens))}). ` +
        `From ${lens.length} tracked block${lens.length === 1 ? "" : "s"} with a length, out of ${basis}.${lens.length < 3 ? " That is too few to call it a habit yet." : ""}`
      facts.push(`MEAN LENGTH: ${len(mean)}`, `BLOCKS WITH A LENGTH: ${lens.length}`)
    }
  } else {
    // Weeks from the first day there is data in the window, so a pen you started last month is not diluted by a year of nothing.
    const first = samples[0]!.date > win.from ? samples[0]!.date : win.from
    const span = daysIn({ from: first, to: win.to, label: "" })
    const perWeek = (samples.length / span) * 7
    const rate = perWeek >= 1 ? `about ${perWeek.toFixed(perWeek >= 10 ? 0 : 1)} times a week` : `about ${((samples.length / span) * 30).toFixed(1)} times a month`
    const gaps: number[] = []
    const ds = [...new Set(samples.map((s) => s.date))].sort()
    for (let i = 1; i < ds.length; i++) gaps.push(daysIn({ from: ds[i - 1]!, to: ds[i]!, label: "" }) - 1)
    said =
      `You ${subject} ${rate}: ${basis}, counted from ${first}${mix}.` +
      (gaps.length ? ` Usually ${Math.round(quantile(gaps, 0.5))} day${Math.round(quantile(gaps, 0.5)) === 1 ? "" : "s"} apart, ${Math.max(...gaps)} at most.` : "") +
      thin
    facts.push(`RATE: ${rate}`, `SPAN: ${first} to ${win.to} (${span} days)`)
  }

  const rows = [...samples].reverse().slice(0, 10).map((s) => s.row)
  return { text: said, confidence, evidence: [...facts, ...rows], samples: samples.length }
}

/** The lane's whole job: read the question, answer it, or pass. */
export function tryStats(text: string, snap: VaultSnapshot, now: Date): StatsAnswer | null {
  const q = readStatsQuestion(text)
  return q ? answerStats(snap, q, text, now) : null
}
