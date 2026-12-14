/**
 * lib/self-ask/answer.ts — Answers for the Self-ask BIMBY, from rows handed in (pure)
 *
 * Every line says why it is there (Law 2 of `docs/BRAIN_MODEL_PLAN.md`): the reasons are counted, never guessed.
 * Nothing here reads a store or calls a model, so the same rows give the same answer in tests and in chat.
 */

import { priorityBreakdown } from "@/lib/priority"
import type { Task } from "@/lib/types"
import { gapNote, leanNote, type BlindMap } from "@/lib/blind-map/map"
import { meCircle } from "@/lib/self-image/claim"

const DAY_MS = 86_400_000

/** A task as the answers need it: the row, its title, and its marks for today. */
export interface AskTask {
  task: Task
  title: string
  onToday: boolean
  required: boolean
  prioritized: boolean
}

export interface Ranked {
  id: string
  title: string
  score: number
  why: string[]
}

const ms = (d: Date | string | undefined): number | null => {
  if (!d) return null
  const t = new Date(d).getTime()
  return Number.isFinite(t) ? t : null
}
const days = (n: number) => Math.round(n / DAY_MS)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/**
 * Rank open To Dos by what makes one matter: your Required and Prioritized marks, the deadline, the task's own
 * urgency and importance (`lib/priority.ts`), and how long it has waited. Each reason that scored is kept.
 */
export function rankImportant(tasks: AskTask[], now: Date, limit = 7): Ranked[] {
  const out: Ranked[] = []
  for (const t of tasks) {
    const why: string[] = []
    let score = 0
    if (t.required) (score += 3), why.push("marked Required")
    if (t.prioritized) (score += 2), why.push("starred")
    const due = ms(t.task.deadline)
    if (due !== null) {
      const left = days(due - now.getTime())
      if (left < 0) (score += 2.5), why.push(`${plural(-left, "day")} overdue`)
      else if (left <= 2) (score += 2), why.push(left === 0 ? "due today" : `due in ${plural(left, "day")}`)
      else if (left <= 7) (score += 1), why.push(`due in ${plural(left, "day")}`)
    }
    const b = priorityBreakdown(t.task)
    // New To Dos start at 4, so only the top of the scale is a reason worth saying.
    if ((t.task.importance ?? 0) >= 5) why.push(`importance ${t.task.importance}`)
    if ((t.task.urgency ?? 0) >= 5) why.push(`urgency ${t.task.urgency}`)
    score += (b.total ?? 0) / 2
    const pushed = (t.task.daysPushed ?? 0) + (t.task.weeksPushed ?? 0) * 7
    if (pushed >= 3) (score += 0.5), why.push(`pushed ${plural(pushed, "day")}`)
    if (t.onToday) (score += 0.5), why.push("on today's To Do")
    out.push({ id: t.task.id, title: t.title, score, why })
  }
  return out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit)
}

export interface PutOff {
  id: string
  title: string
  /** Days since it was first written down. */
  age: number
  pushes: number
  why: string[]
}

/**
 * What you have been putting off: open To Dos pushed to a later day, or written down long ago and still open while
 * on a list for a day that has passed. Most pushed first, then oldest.
 */
export function rankPuttingOff(tasks: AskTask[], now: Date, limit = 7): PutOff[] {
  const out: PutOff[] = []
  for (const t of tasks) {
    const pushes = (t.task.daysPushed ?? 0) + (t.task.weeksPushed ?? 0) + (t.task.monthsPushed ?? 0)
    const created = ms(t.task.createdAt)
    const age = created === null ? 0 : Math.max(0, days(now.getTime() - created))
    const due = ms(t.task.deadline)
    const late = due !== null && due < now.getTime() ? days(now.getTime() - due) : 0
    const why: string[] = []
    if (t.task.daysPushed) why.push(`pushed ${plural(t.task.daysPushed, "day")}`)
    if (t.task.weeksPushed) why.push(`pushed ${plural(t.task.weeksPushed, "week")}`)
    if (t.task.monthsPushed) why.push(`pushed ${plural(t.task.monthsPushed, "month")}`)
    if (late) why.push(`${plural(late, "day")} past its deadline`)
    // Carried: on today's list but written down a week or more ago.
    const carried = t.onToday && age >= 7
    if (carried) why.push(`on To Do, written ${plural(age, "day")} ago`)
    if (!pushes && !late && !carried) continue
    out.push({ id: t.task.id, title: t.title, age, pushes, why })
  }
  return out.sort((a, b) => b.pushes - a.pushes || b.age - a.age).slice(0, limit)
}

/** A dated thing that might answer a "when" question. */
export interface Dated {
  title: string
  /** Local `YYYY-MM-DD`. */
  date: string
  start?: string
  from: "calendar" | "to do" | "fact"
  where?: string
}

/** Small words that never decide a match. */
const STOP = new Set("a an the to for my me i at on in of this next that back up out over with from and or by be it is are am we our".split(" "))
/** Verbs of the question itself ("going", "leaving"): they never decide a match either. */
const ASK_VERBS = new Set("going go leaving leave flying fly heading head travel traveling travelling driving drive coming visiting visit seeing moving move".split(" "))
const TRAVEL = /\b(flight|fly|flying|train|bus|drive|driving|trip|travel|home|leave|leaving|visit|airport)\b/i

/** Holidays as a window of days around them, so "for Christmas" finds the flight on the 20th. A class, not a life. */
const HOLIDAY_WINDOWS: [RegExp, (y: number) => [Date, Date]][] = [
  [/\b(christmas|xmas|x-mas|the holidays)\b/i, (y) => [new Date(y, 11, 12), new Date(y + 1, 0, 2)]],
  [/\bnew year'?s?\b/i, (y) => [new Date(y, 11, 26), new Date(y + 1, 0, 3)]],
  [/\bthanksgiving\b/i, (y) => [new Date(y, 10, 18), new Date(y, 10, 30)]],
  [/\b(spring break|easter)\b/i, (y) => [new Date(y, 2, 1), new Date(y, 3, 30)]],
  [/\bsummer\b/i, (y) => [new Date(y, 5, 1), new Date(y, 7, 31)]],
]

export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9' ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** The holiday window the words name, the one still ahead of `now`. */
export function holidayWindow(text: string, now: Date): [string, string] | null {
  for (const [re, span] of HOLIDAY_WINDOWS) {
    if (!re.test(text)) continue
    for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
      const [a, b] = span(y)
      if (b.getTime() >= now.getTime() - DAY_MS) return [iso(a), iso(b)]
    }
  }
  return null
}

/**
 * The dated things that answer "when am I going home for Christmas": a title sharing a real word with the
 * question, or a travel-shaped title inside the holiday the question names. Past days are left out.
 */
export function matchWhen(question: string, things: Dated[], now: Date): Dated[] {
  const keys = wordsOf(question).filter((w) => !ASK_VERBS.has(w) && !HOLIDAY_WINDOWS.some(([re]) => re.test(w)))
  const window = holidayWindow(question, now)
  const today = iso(now)
  const scored = things
    .filter((t) => t.date >= today)
    .map((t) => {
      const words = new Set(wordsOf(`${t.title} ${t.where ?? ""}`))
      const hits = keys.filter((k) => words.has(k) || [...words].some((w) => w.startsWith(k) || (k.startsWith(w) && w.length > 3))).length
      const inWindow = !!window && t.date >= window[0] && t.date <= window[1]
      // Inside the named holiday, a travel-shaped title is enough ("Flight to Boston" for "going home for Christmas").
      const score = hits * 2 + (inWindow ? (hits ? 1 : TRAVEL.test(t.title) ? 2 : 0) : 0) - (window && !inWindow ? 1 : 0)
      return { t, score, hits }
    })
    .filter((s) => s.score >= 2 || (s.hits > 0 && !window))
  return scored.sort((a, b) => b.score - a.score || a.t.date.localeCompare(b.t.date)).map((s) => s.t)
}

// ── Saying when an answer leans on a blind area (S11) ─────────────────────

/** Which Stream sources each answer kind is read from. Loops come from what you said; waiting also from texts. */
const LEANS_ON: Partial<Record<string, string[]>> = {
  forgetting: ["chat"],
  "putting-off": ["chat"],
  waiting: ["chat", "text"],
  predictions: ["chat"],
}

/**
 * The lines an answer adds when it leans on a blind or thin area (`docs/BRAIN_MODEL_PLAN.md` §19): a gap note for
 * each source it is read from that was off for much of the window, and, for a question about someone, a lean note
 * when that person's own row on the map is thin. A name with no row adds nothing: it may not be a person.
 */
export function leanLines(kind: string, about: string | undefined, map: BlindMap | null): string[] {
  if (!map) return []
  const out: string[] = []
  for (const source of LEANS_ON[kind] ?? []) {
    const note = gapNote(map.gaps, source)
    if (note) out.push(note)
  }
  if (about) {
    const who = about.trim().toLowerCase()
    const row = map.rows.find((r) => meCircle(r.me)?.toLowerCase() === who)
    const note = row ? leanNote(map, row.me) : null
    if (note) out.push(note)
  }
  return out
}
