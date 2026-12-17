/**
 * lib/language-tutor/score.ts — Points for the tutor
 *
 * The exam sets the level. Points are the game: a glyph learned, a sound
 * heard, a turn spoken, a sentence written, a paper sat. The same ref is
 * never paid twice. Talk points stop at a daily cap so a long chat does not
 * run the score.
 */

import { formatLocalDateKey } from "@/lib/date-utils"

export const POINTS = {
  glyphRead: 2,
  glyphWrite: 3,
  sound: 1,
  talkTurn: 2,
  talkDayCap: 20,
  draft: 3,
  retry: 5,
  retryHigh: 3,
  worksheet: 4,
} as const

export type TutorMark = {
  language: string
  day: string
  kind: string
  points: number
  ref: string
}

export function hasRef(marks: readonly TutorMark[], lang: string, ref: string): boolean {
  return marks.some((mark) => mark.language === lang && mark.ref === ref)
}

/** Points for one sitting. 100% is 20. */
export function examPoints(percent: number): number {
  if (!Number.isFinite(percent)) return 0
  const clamped = Math.max(0, Math.min(100, percent))
  return Math.round(clamped / 10) * 2
}

export function retryPoints(grade: number): number {
  return POINTS.retry + (grade >= 80 ? POINTS.retryHigh : 0)
}

export function talkPointsToday(marks: readonly TutorMark[], lang: string, day: string): number {
  return marks
    .filter((mark) => mark.language === lang && mark.day === day && mark.kind === "talk")
    .reduce((sum, mark) => sum + mark.points, 0)
}

/** How many points the next spoken turn is still allowed to add today. */
export function nextTalkPoints(marks: readonly TutorMark[], lang: string, day: string): number {
  const room = POINTS.talkDayCap - talkPointsToday(marks, lang, day)
  return Math.max(0, Math.min(POINTS.talkTurn, room))
}

export function prevDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number)
  const date = new Date(y || 1970, (m || 1) - 1, d || 1)
  date.setDate(date.getDate() - 1)
  return formatLocalDateKey(date)
}

/** Days in a row with any mark, counting today, or yesterday if today is still empty. */
export function streakOf(days: readonly string[], today: string): number {
  const have = new Set(days)
  let cursor = today
  if (!have.has(cursor)) {
    cursor = prevDay(cursor)
    if (!have.has(cursor)) return 0
  }
  let n = 0
  while (have.has(cursor)) {
    n += 1
    cursor = prevDay(cursor)
  }
  return n
}

export type TutorScore = {
  points: number
  streak: number
  /** Glyphs with both a read and a write. */
  glyphs: number
  sounds: number
}

export function scoreOf(marks: readonly TutorMark[], lang: string, today: string): TutorScore {
  const mine = marks.filter((mark) => mark.language === lang)
  const points = mine.reduce((sum, mark) => sum + (Number.isFinite(mark.points) ? mark.points : 0), 0)
  const days = mine.map((mark) => mark.day)
  const read = new Set<string>()
  const write = new Set<string>()
  const sounds = new Set<string>()
  for (const mark of mine) {
    if (mark.kind === "sound") sounds.add(mark.ref)
    if (mark.kind !== "glyph") continue
    if (mark.ref.endsWith(":read")) read.add(mark.ref.slice(0, -":read".length))
    if (mark.ref.endsWith(":write")) write.add(mark.ref.slice(0, -":write".length))
  }
  let glyphs = 0
  for (const id of write) if (read.has(id)) glyphs += 1
  return { points, streak: streakOf(days, today), glyphs, sounds: sounds.size }
}

/** Refs already earned, for the alphabet gate. */
export function learnedRefs(marks: readonly TutorMark[], lang: string): Set<string> {
  const refs = new Set<string>()
  for (const mark of marks) {
    if (mark.language === lang && mark.kind === "glyph") refs.add(mark.ref)
  }
  return refs
}
