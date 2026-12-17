/**
 * lib/language-tutor/records.ts — Tutor rows on ordinary list items
 *
 * The module's lists hold the sentences, the lessons, the exams, the talk,
 * and the score. This file only reads and shapes attributes. The view writes
 * them through the task store.
 */

import type { AttributeValue } from "@/lib/types"
import type { CefrLevel } from "@/lib/widgets/language-levels"
import { isCefrLevel } from "@/lib/widgets/language-levels"
import type { TutorLesson } from "@/lib/language-tutor/prompts"
import type { TutorMark } from "@/lib/language-tutor/score"
import { emptyRow, type SentenceRow } from "@/lib/language-tutor/sentences"

export type Stored = { id: string; attributes?: Record<string, AttributeValue> }

function str(item: Stored, key: string): string {
  const value = item.attributes?.[key]
  return typeof value === "string" ? value : ""
}

function num(item: Stored, key: string): number | null {
  const value = item.attributes?.[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

export function sentenceFrom(item: Stored): SentenceRow | null {
  const n = num(item, "n")
  if (n == null) return null
  return {
    ...emptyRow(n),
    draft: str(item, "draft"),
    correction: str(item, "correction"),
    note: str(item, "note"),
    draftGrade: num(item, "draftGrade"),
    retry: str(item, "retry"),
    hiding: item.attributes?.hiding === true,
    retryGrade: num(item, "retryGrade"),
    review: str(item, "review"),
  }
}

export type SentenceItem = { id: string; row: SentenceRow }

export function sentenceItems(items: readonly Stored[], lang: string, day: string): SentenceItem[] {
  const out: SentenceItem[] = []
  for (const item of items) {
    if (str(item, "language") !== lang || str(item, "day") !== day) continue
    const row = sentenceFrom(item)
    if (row) out.push({ id: item.id, row })
  }
  return out
}

export function sentenceAttrs(lang: string, day: string, row: SentenceRow): Record<string, AttributeValue> {
  const attrs: Record<string, AttributeValue> = {
    language: lang,
    day,
    n: row.n,
    draft: row.draft,
    correction: row.correction,
    note: row.note,
    retry: row.retry,
    hiding: row.hiding,
    review: row.review,
  }
  if (row.draftGrade != null) attrs.draftGrade = row.draftGrade
  if (row.retryGrade != null) attrs.retryGrade = row.retryGrade
  return attrs
}

function parseJson<T>(raw: string, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export type LessonItem = { id: string; day: string; level: string; lesson: TutorLesson }

export function lessonFrom(item: Stored): LessonItem | null {
  const title = str(item, "title")
  const overview = str(item, "body")
  if (!title || !overview) return null
  return {
    id: item.id,
    day: str(item, "day"),
    level: str(item, "level"),
    lesson: {
      title,
      overview,
      vocab: parseJson(str(item, "vocab"), []),
      grammar: parseJson(str(item, "grammar"), []),
      worksheet: parseJson(str(item, "worksheet"), []),
    },
  }
}

export function lessonItems(items: readonly Stored[], lang: string): LessonItem[] {
  return items
    .filter((item) => str(item, "language") === lang)
    .map(lessonFrom)
    .filter((item): item is LessonItem => item != null)
}

export function lessonAttrs(lang: string, day: string, level: CefrLevel, lesson: TutorLesson): Record<string, AttributeValue> {
  return {
    language: lang,
    day,
    level,
    title: lesson.title,
    body: lesson.overview,
    vocab: JSON.stringify(lesson.vocab),
    grammar: JSON.stringify(lesson.grammar),
    worksheet: JSON.stringify(lesson.worksheet),
  }
}

export type TalkTurn = { id: string; role: "me" | "tutor"; text: string; gloss: string; mode: string; day: string }

export function talkItems(items: readonly Stored[], lang: string): TalkTurn[] {
  const out: TalkTurn[] = []
  for (const item of items) {
    if (str(item, "language") !== lang || !str(item, "text")) continue
    const role = str(item, "role") === "tutor" ? "tutor" : "me"
    out.push({ id: item.id, role, text: str(item, "text"), gloss: str(item, "gloss"), mode: str(item, "mode"), day: str(item, "day") })
  }
  return out
}

export function markFrom(item: Stored): TutorMark | null {
  const ref = str(item, "ref")
  const language = str(item, "language")
  if (!ref || !language) return null
  return { language, day: str(item, "day"), kind: str(item, "kind"), points: num(item, "points") ?? 0, ref }
}

export function markItems(items: readonly Stored[]): TutorMark[] {
  return items.map(markFrom).filter((mark): mark is TutorMark => mark != null)
}

export type ExamItem = {
  id: string
  day: string
  level: CefrLevel
  exam: string
  score: number
  total: number
  passed: boolean
  placed: string
}

export function examItems(items: readonly Stored[], lang: string): ExamItem[] {
  const out: ExamItem[] = []
  for (const item of items) {
    if (str(item, "language") !== lang) continue
    const level = str(item, "level")
    if (!isCefrLevel(level)) continue
    out.push({
      id: item.id,
      day: str(item, "day"),
      level,
      exam: str(item, "exam"),
      score: num(item, "score") ?? 0,
      total: num(item, "total") ?? 0,
      passed: item.attributes?.passed === true,
      placed: str(item, "placed"),
    })
  }
  return out
}
