/**
 * lib/language-tutor/prompts.ts — What the tutor is asked, and how the reply is read
 *
 * The model speaks the language being learned, at the learner's level. English
 * stays in a separate field the room can hide. Parsers drop a reply that is
 * not the shape the room needs, so a cut-off answer is not shown as a lesson.
 */

import type { CefrLevel } from "@/lib/widgets/language-levels"
import { CEFR_NOTE } from "@/lib/widgets/language-levels"
import type { TutorLang } from "@/lib/language-tutor/languages"
import type { SentenceRow } from "@/lib/language-tutor/sentences"

export type TutorRequest = {
  system: string
  user: string
  schema: Record<string, unknown>
  maxTokens: number
  temperature: number
}

export type CorrectionItem = { n: number; correction: string; note: string; grade: number }

export type TalkReply = { reply: string; gloss: string }

export type GradeReply = { grade: number; review: string }

export type LessonVocab = { word: string; meaning: string; example: string }
export type LessonGrammar = { name: string; explanation: string; examples: string }
export type LessonTask = { prompt: string; answer: string }

export type TutorLesson = {
  title: string
  overview: string
  vocab: LessonVocab[]
  grammar: LessonGrammar[]
  worksheet: LessonTask[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function levelLine(langName: string, level: CefrLevel): string {
  return `The learner is studying ${langName} at CEFR ${level}. ${CEFR_NOTE[level]} Stay at that level. Do not show off harder grammar than they can use.`
}

const correctionItem = {
  type: "object",
  properties: {
    n: { type: "integer" },
    correction: { type: "string" },
    note: { type: "string" },
    grade: { type: "integer" },
  },
  required: ["n", "correction", "note", "grade"],
}

export function correctionRequest(langName: string, level: CefrLevel, rows: SentenceRow[]): TutorRequest {
  const lines = rows.map((row) => `${row.n}. ${row.draft.trim()}`).join("\n")
  return {
    system: [
      `You are a ${langName} teacher.`,
      levelLine(langName, level),
      "The learner wrote these sentences with no dictionary and no help.",
      "For each one, write a natural correction in the target language that keeps their meaning.",
      "If a sentence is not in the target language, give a simple sentence they may have been trying to say, and a low grade.",
      "note is one short line in the target language naming the single most useful fix.",
      "grade is an integer from 0 to 100 for the draft as written.",
      "Do not add encouragement in English.",
    ].join(" "),
    user: lines,
    schema: {
      type: "object",
      properties: { sentences: { type: "array", maxItems: 20, items: correctionItem } },
      required: ["sentences"],
    },
    maxTokens: 2400,
    temperature: 0.2,
  }
}

export function parseCorrections(value: unknown): CorrectionItem[] | null {
  const record = asRecord(value)
  if (!record || !Array.isArray(record.sentences)) return null
  const out: CorrectionItem[] = []
  for (const item of record.sentences) {
    const row = asRecord(item)
    if (!row || typeof row.n !== "number" || !str(row.correction)) continue
    out.push({
      n: row.n,
      correction: str(row.correction),
      note: str(row.note),
      grade: typeof row.grade === "number" ? row.grade : 0,
    })
  }
  return out.length ? out : null
}

export function retryRequest(langName: string, level: CefrLevel, row: SentenceRow): TutorRequest {
  return {
    system: [
      `You are a ${langName} teacher.`,
      levelLine(langName, level),
      "The learner rewrote one sentence without seeing the correction.",
      "grade is an integer from 0 to 100 for the rewrite.",
      "review is one or two sentences in the target language. It may give the better sentence. No English.",
    ].join(" "),
    user: [`Meant: ${row.draft.trim()}`, `A natural version: ${row.correction.trim()}`, `Rewrite: ${row.retry.trim()}`].join("\n"),
    schema: {
      type: "object",
      properties: { grade: { type: "integer" }, review: { type: "string" } },
      required: ["grade", "review"],
    },
    maxTokens: 400,
    temperature: 0.2,
  }
}

export function parseGrade(value: unknown): GradeReply | null {
  const record = asRecord(value)
  if (!record || typeof record.grade !== "number" || !str(record.review)) return null
  return { grade: record.grade, review: str(record.review) }
}

export function talkRequest(
  langName: string,
  level: CefrLevel,
  history: { role: "me" | "tutor"; text: string }[],
  facts: string[],
): TutorRequest {
  const turns = history.map((turn) => `${turn.role === "me" ? "Learner" : "Tutor"}: ${turn.text}`).join("\n")
  const known = facts.length ? `Facts from the learner's own study, not guesses:\n${facts.map((fact) => `- ${fact}`).join("\n")}` : "No saved study facts."
  return {
    system: [
      `You are a ${langName} tutor in full immersion.`,
      levelLine(langName, level),
      "reply is only in the target language. Short enough for this level. One question back.",
      "If the learner writes in another language, answer in the target language and recast what they were trying to say.",
      "Correct by using the better form in your reply, not by a lecture.",
      "gloss is one English line of what reply says, for a hidden key. The learner does not see it unless they ask.",
      known,
    ].join(" "),
    user: turns || "(The learner just sat down. Greet them and ask one simple question.)",
    schema: {
      type: "object",
      properties: { reply: { type: "string" }, gloss: { type: "string" } },
      required: ["reply", "gloss"],
    },
    maxTokens: 500,
    temperature: 0.5,
  }
}

export function parseTalk(value: unknown): TalkReply | null {
  const record = asRecord(value)
  if (!record || !str(record.reply)) return null
  return { reply: str(record.reply), gloss: str(record.gloss) }
}

const vocabItem = {
  type: "object",
  properties: { word: { type: "string" }, meaning: { type: "string" }, example: { type: "string" } },
  required: ["word", "meaning", "example"],
}
const grammarItem = {
  type: "object",
  properties: { name: { type: "string" }, explanation: { type: "string" }, examples: { type: "string" } },
  required: ["name", "explanation", "examples"],
}
const taskItem = {
  type: "object",
  properties: { prompt: { type: "string" }, answer: { type: "string" } },
  required: ["prompt", "answer"],
}

export function lessonRequest(langName: string, level: CefrLevel, rows: SentenceRow[]): TutorRequest {
  const lines = rows
    .map((row) => `${row.n}. draft: ${row.draft.trim()} | better: ${row.correction.trim()} | rewrite: ${row.retry.trim()} | ${row.retryGrade ?? "?"}`)
    .join("\n")
  return {
    system: [
      `You are a ${langName} teacher writing today's lesson from this learner's twenty sentences.`,
      levelLine(langName, level),
      "Teach the patterns they missed. Do not invent a topic they did not touch.",
      "title, overview, vocab, grammar, and the worksheet are in the target language.",
      "meaning may be a short gloss in English so a beginner can use the word.",
      "explanation stays short and in the target language, with examples.",
      "The worksheet is six items they can do on paper. answer is the key, hidden until they try.",
      "At most eight words and four grammar points.",
    ].join(" "),
    user: lines,
    schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        overview: { type: "string" },
        vocab: { type: "array", maxItems: 8, items: vocabItem },
        grammar: { type: "array", maxItems: 4, items: grammarItem },
        worksheet: { type: "array", maxItems: 6, items: taskItem },
      },
      required: ["title", "overview", "vocab", "grammar", "worksheet"],
    },
    maxTokens: 1800,
    temperature: 0.3,
  }
}

function vocabList(value: unknown): LessonVocab[] {
  if (!Array.isArray(value)) return []
  const out: LessonVocab[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || !str(row.word)) continue
    out.push({ word: str(row.word), meaning: str(row.meaning), example: str(row.example) })
  }
  return out
}

function grammarList(value: unknown): LessonGrammar[] {
  if (!Array.isArray(value)) return []
  const out: LessonGrammar[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || !str(row.name)) continue
    out.push({ name: str(row.name), explanation: str(row.explanation), examples: str(row.examples) })
  }
  return out
}

function taskList(value: unknown): LessonTask[] {
  if (!Array.isArray(value)) return []
  const out: LessonTask[] = []
  for (const item of value) {
    const row = asRecord(item)
    if (!row || !str(row.prompt)) continue
    out.push({ prompt: str(row.prompt), answer: str(row.answer) })
  }
  return out
}

export function parseLesson(value: unknown): TutorLesson | null {
  const record = asRecord(value)
  if (!record || !str(record.title) || !str(record.overview)) return null
  const worksheet = taskList(record.worksheet)
  if (!worksheet.length) return null
  return {
    title: str(record.title),
    overview: str(record.overview),
    vocab: vocabList(record.vocab),
    grammar: grammarList(record.grammar),
    worksheet,
  }
}

export function writingRequest(langName: string, level: CefrLevel, prompt: string, text: string): TutorRequest {
  return {
    system: [
      `You are marking a ${langName} writing task at CEFR ${level}.`,
      levelLine(langName, level),
      "grade is an integer from 0 to 100: task, accuracy for this level, and range.",
      "Do not expect grammar above the level.",
      "review is two sentences in the target language.",
    ].join(" "),
    user: `Task: ${prompt}\nWriting:\n${text.trim()}`,
    schema: {
      type: "object",
      properties: { grade: { type: "integer" }, review: { type: "string" } },
      required: ["grade", "review"],
    },
    maxTokens: 400,
    temperature: 0.2,
  }
}
