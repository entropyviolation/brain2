/**
 * lib/recap-bimby/run.ts — The Recap BIMBY in BIM chat
 *
 * `tryRecap`: "give me a rundown of ALL the tracking data from yesterday" says the whole day back, every row
 * with a ref, and opens the recap. `tryRecapReply`: while it is open (3 hours from the last exchange), a line
 * that corrects it ("E12 was 3 to 5", "I didn't do skincare", "I also went to the gym 6 to 7") is read into
 * checked changes on a Report card, and anything unsure is asked back with tap answers. The refs stay the
 * ones the person saw: the recap is kept as it was said, and each change targets a row by its id.
 */
"use client"

import { formatLocalDateKey } from "@/lib/date-utils"
import { readDay } from "@/lib/day-log-bimby/amend"
import { useReportStore } from "@/lib/report-bimby/store"
import { answerRecapQuestion } from "./answer"
import { namePlaces } from "./places"
import { planOf } from "./plan"
import { actionable, clauses, fromModel, MODEL_SYSTEM, modelRows, modelSchema, readByRules, soundsLikeCorrection, type ModelOp } from "./read"
import { looksLikeIdea, parseReport } from "@/lib/report-bimby/parse"
import { isDayStory, readStory, storyDay } from "./story"
import { looksLikePage } from "@/lib/notes-bimby/read"
import { buildRecap, dayWords, recapEvidence, recapText } from "./render"
import { readRecapSources } from "./sources"
import type { Recap, RecapQuestion, RecapReading } from "./types"

export const RECAP_OPEN_MS = 3 * 60 * 60 * 1000

const ASK = /\b(?:run[\s-]?down|recap|re-cap|summary|summari[sz]e|overview|break[\s-]?down|review|everything|all\s+(?:of\s+)?(?:the\s+|my\s+)?(?:tracking\s+|tracked\s+)?(?:data|info|information|tracking)|tracking\s+data|tracked\s+data|what\s+(?:did\s+i\s+(?:do|get\s+up\s+to)|happened)|how\s+did\s+(?:my\s+)?(?:day|yesterday|today)\s+go|tell\s+me\s+(?:everything\s+)?about\s+(?:my\s+)?(?:day|yesterday|today))\b/i
const DAYISH = /\b(?:my|the|that|whole)\s+day\b|\btracking\b|\btracked\b/i
const NOT_HERE = /\b(?:master\s*log|day\s*log|daylog|week|month|year|list|lists)\b|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\bat\s+\d/i

/** The day a line asks to have said back, or null when it is not a recap ask. */
export function readRecapAsk(text: string, now = new Date()): string | null {
  const t = text.trim()
  if (t.length > 200 || !ASK.test(t) || NOT_HERE.test(t)) return null
  const day = readDay(t, now)
  if (!day && !DAYISH.test(t)) return null
  return day ?? formatLocalDateKey(now)
}

// ------------------------------------------------------------------ the open recap

type Open = { recap: Recap; at: number; lastAt: number; questions: RecapQuestion[] }
const KEY = "bimchat-recap-open"
let open: Open | null = null

function load(): Open | null {
  if (open) return open
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null
    open = raw ? (JSON.parse(raw) as Open) : null
  } catch {
    open = null
  }
  return open
}

function save(next: Open | null): void {
  open = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    /* a full store keeps it in memory only */
  }
}

/** The recap a correction would be read against, or null when none is open. */
export function openRecap(now = new Date()): Recap | null {
  const o = load()
  return o && now.getTime() - o.lastAt < RECAP_OPEN_MS ? o.recap : null
}

export function closeRecap(): void {
  save(null)
}

/** For tests: put a recap in place as if it had just been said. */
export function setOpenRecap(recap: Recap | null, now = new Date()): void {
  save(recap ? { recap, at: now.getTime(), lastAt: now.getTime(), questions: [] } : null)
}

// ------------------------------------------------------------------ lanes

export interface RecapSaid {
  text: string
  route: string
  evidence?: string[]
  reportId?: string
  choices?: { label: string; text: string }[]
}

export async function tryRecap(text: string, now: Date, read: (date: string) => ReturnType<typeof readRecapSources> = readRecapSources): Promise<RecapSaid | null> {
  const date = readRecapAsk(text, now)
  if (!date) return null
  const built = buildRecap(read(date))
  // Each place is named once from the map (5 s at most); offline, saved addresses or coordinates stand in.
  const recap = built.places ? { ...built, places: await namePlaces(built.places) } : built
  save({ recap, at: now.getTime(), lastAt: now.getTime(), questions: [] })
  const named = recap.places ? Object.keys(recap.places.places).length : 0
  return {
    text: recapText(recap, now),
    route: `RECAP · ${date} · ${recap.evidence.length} rows, ${recap.habits.length} habits, ${recap.todos.length} To Dos${named ? ` · ${named} places named` : ""} · code`,
    evidence: recapEvidence(recap),
  }
}

export type RecapModel = (req: { system: string; user: string; schema: Record<string, unknown>; maxTokens: number }) => Promise<unknown>

async function liveModel(): Promise<{ call: RecapModel; name: string } | null> {
  try {
    const [{ chatCrew }, { ollamaCall }] = await Promise.all([import("@/lib/bim-flow/chat-models"), import("@/lib/bim-flow/ollama")])
    const crew = await chatCrew()
    if (!crew) return null
    const call = ollamaCall(crew.main)
    return { call: (req) => call({ model: crew.main, ...req }), name: crew.main }
  } catch {
    return null
  }
}

const ORDINAL = /^(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|[1-4])(?:\s+one)?[.!]?$/i
const ORD_INDEX: Record<string, number> = { first: 0, "1st": 0, "1": 0, second: 1, "2nd": 1, "2": 1, third: 2, "3rd": 2, "3": 2, fourth: 3, "4th": 3, "4": 3 }

/** Read a correction: refs and plain shapes in code; with a model, the wording code cannot place. */
/** How long a correction waits on the model before it goes with what code read. */
export const MODEL_WAIT_MS = 25_000

/**
 * Read a correction. Code reads each clause first and keeps every one it places exactly; only the clauses it
 * could not place (a note or a question) go to the model, and only for `MODEL_WAIT_MS`. _2026-12-01, live:_
 * the whole line and every row went to the 14B and the reply took over 80 s.
 */
export async function readCorrection(r: Recap, text: string, model: { call: RecapModel; name: string } | null, waitMs = MODEL_WAIT_MS, now = new Date()): Promise<RecapReading> {
  const story = readStory(r, text, now)
  if (story) return story
  const kept: RecapReading = { ops: [], questions: [], by: "code" }
  const left: string[] = []
  const unsure: RecapReading = { ops: [], questions: [], by: "code" }
  for (const clause of clauses(text)) {
    const read = readByRules(r, clause)
    if (!read.questions.length && read.ops.length && read.ops.every((o) => o.op !== "note")) kept.ops.push(...read.ops)
    else {
      left.push(clause)
      unsure.ops.push(...read.ops)
      unsure.questions.push(...read.questions)
    }
  }
  const byCode = (): RecapReading => ({ ops: [...kept.ops, ...unsure.ops], questions: unsure.questions, by: "code" })
  if (!model || !left.length) return byCode()
  try {
    const rows = modelRows(r)
    const views = r.scopes.filter((s) => s.pens.length).map((s) => s.name)
    const rest = left.join(". ")
    const ask = model.call({ system: MODEL_SYSTEM, user: `Day: ${r.date}\nRows:\n${rows.text}\n\nCorrection: ${rest}`, schema: modelSchema(rows.refs, views), maxTokens: 400 })
    const late = new Promise<"late">((ok) => setTimeout(() => ok("late"), waitMs))
    const out = await Promise.race([ask, late])
    if (out === "late") return byCode()
    const read = fromModel(r, out as { ops?: ModelOp[] } | null, rest, model.name)
    if (!read.ops.length && !read.questions.length) return byCode()
    return { ops: [...kept.ops, ...read.ops], questions: read.questions, by: kept.ops.length ? `code + ${model.name}` : model.name }
  } catch {
    return byCode()
  }
}

function saidOf(recap: Recap, read: RecapReading, plan: ReturnType<typeof planOf>, now: Date): RecapSaid {
  const n = plan?.effects.length ?? 0
  const alsoToday = read.ops.some((op) => op.op === "note" && op.date && op.date !== recap.date)
  const when = dayWords(recap.date, now).split(",")[0]!.toLowerCase()
  const head = n ? `${n} change${n === 1 ? "" : "s"} to ${when}${alsoToday ? " and today" : ""} on the card. Nothing is saved until you accept.` : ""
  const asks = read.questions.map((q, i) => `${read.questions.length > 1 ? `${i + 1}. ` : ""}${q.text}`)
  const choices = read.questions.find((q) => q.choices.length)?.choices
  return {
    text: [read.summary, head, ...asks].filter(Boolean).join("\n\n"),
    route: `RECAP · correct · ${read.by === "code" ? "code" : read.by.startsWith("code + ") ? `code + model ${read.by.slice(7)}` : `model ${read.by}`}${read.questions.length ? ` · ${read.questions.length} ask` : ""}`,
    ...(plan ? { reportId: plan.id } : {}),
    ...(choices?.length ? { choices } : {}),
  }
}

/** A told day with no recap open. Yesterday, unless the words name a day. The card is the filing; nothing is logged first. */
function toldDay(text: string, now: Date): RecapSaid | null {
  const date = storyDay(text, now, null)
  const recap = buildRecap(readRecapSources(date))
  const read = readStory(recap, text, now)
  if (!read?.ops.length) return null
  const plan = planOf(recap, text, read.ops, read.by, now)
  if (plan) useReportStore.getState().put(plan)
  save({ recap, at: now.getTime(), lastAt: now.getTime(), questions: read.questions })
  return saidOf(recap, read, plan, now)
}

/** Words that make even one short clause a correction: "no", "actually", "I didn't …", "also …", "remove …". */
const PLAIN_CORRECTION =
  /^(?:no\b|nope|nah\b|actually|wrong|that'?s (?:wrong|not)|not quite|also|i also|you missed|missing|forgot|i forgot|remove|delete|drop|change|move|fix|i didn'?t|i did not|i never|didn'?t)|\b(?:didn'?t happen|never happened|wasn'?t real|wrong row)\b/i

/**
 * A line in an open recap's thread. Taken when it names a ref, answers a question BIM asked, or reads as a
 * correction ("no, …", "actually …", "I didn't …", "I also …"). A told day is taken even when no recap is
 * open, so it is not logged as one thought. Null leaves it to the other lanes.
 */
export async function tryRecapReply(text: string, now: Date, opts: { llm: boolean; model?: { call: RecapModel; name: string } | null }): Promise<RecapSaid | null> {
  // A pasted page is never a correction or a told day, even with a recap open.
  if (looksLikePage(text)) return null
  // A new idea is never a correction or a told day (2026-12-21), unless it names a ref.
  if (looksLikeIdea(text) && !/\b[EHT]\d/.test(text)) return null
  const o = load()
  const fresh = o && now.getTime() - o.lastAt < RECAP_OPEN_MS ? o : null
  // "woke up around 1 … then …" with no day named is today since the wake: the Report BIMBY places it with the sleep.
  if (!fresh) return isDayStory(text) && !(parseReport(text).wake && !readDay(text, now)) ? toldDay(text, now) : null
  let line = text.trim()
  const ord = ORDINAL.exec(line)
  if (ord && fresh.questions[0]?.choices.length) {
    const pick = fresh.questions[0].choices[ORD_INDEX[ord[1]!.toLowerCase()]!]
    if (pick) line = pick.text
  }
  const picked = fresh.questions.some((q) => q.choices.some((c) => c.text === line))
  const named = readDay(line, now)
  if (named && named !== fresh.recap.date && !/\b[EHT]\d/.test(line)) return null
  // A question about the day just said back is answered from its rows, before any lane reads it as a
  // correction or a fact. "recap today" and a ref stay with their own lanes.
  if (!picked && !/\b[EHT]\d/.test(line) && !readRecapAsk(line, now)) {
    const answered = answerRecapQuestion(fresh.recap, line, now)
    if (answered) {
      save({ ...fresh, lastAt: now.getTime() })
      return { text: answered.text, route: `RECAP · ${answered.kind} · code` }
    }
  }
  // One clause with no ref, clock, amount, habit or To Do, and no plain correction word, is a message
  // (2026-12-21): "had a coffee", "it was a nice walk" became correction cards.
  // A clause that names one of the day's habits or To Dos ("i think i did stretching yesterday") is still read.
  if (!picked && !/\b[EHT]\d/.test(line) && !/\d/.test(line) && clauses(line).length <= 1 && !PLAIN_CORRECTION.test(line.trim()) && !readByRules(fresh.recap, line).ops.some((o) => o.op === "habit" || o.op === "todo")) return null
  // A told day is taken whole while a recap is open, like when none is (it is not one food line or one fact).
  if (!picked && !soundsLikeCorrection(line) && !isDayStory(line)) {
    // Not shaped like a correction: take it only when code finds a real change to a row, habit or To Do in it.
    const quick = readByRules(fresh.recap, line)
    if (!actionable(quick) || clauses(line).length > 6) return null
  }
  const model = opts.llm ? (opts.model !== undefined ? opts.model : await liveModel()) : null
  const read = await readCorrection(fresh.recap, line, model, MODEL_WAIT_MS, now)
  if (!read.ops.length && !read.questions.length) return null
  const plan = planOf(fresh.recap, line, read.ops, read.by, now)
  if (plan) useReportStore.getState().put(plan)
  save({ ...fresh, lastAt: now.getTime(), questions: read.questions })
  return saidOf(fresh.recap, read, plan, now)
}
