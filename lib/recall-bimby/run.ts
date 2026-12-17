/**
 * lib/recall-bimby/run.ts — The Recall BIMBY in BIM chat: read every source, gather, say it back
 *
 * Sources, all read in code: every item, to-do, log, thought and doc in the task store (title, words, notes,
 * dated notes, doc body, the line it came in as), the lists each sits on, and every line you typed in any BIM
 * chat. Left out: BIM's own replies, the question itself, and the Day and Week Logs, which only repeat the rest.
 * Secrets stay out unless shown (`visibleTasks`, `allBimLines`).
 */

import type { Task } from "@/lib/types"
import { gatherRecall, type Mention, type RecallResult, type RecallSource } from "./gather"
import type { RecallKind } from "./kinds"
import { gatherMentions, readMentionAsk, type MentionAsk } from "./mentions"
import { readRecallAsk, type RecallAsk } from "./parse"

export interface RecallDeps {
  tasks: () => readonly Task[]
  lists: () => readonly { id: string; name: string }[]
  /** Lines you typed in BIM chat, every chat. */
  chat: () => readonly { id: string; at: string; text: string }[]
}

export interface RecallReply {
  text: string
  route: string
  evidence: string[]
}

const DERIVED_DOC = /^doc_(?:daylog|weeklog)_/
/** A page kept word for word by the Notes BIMBY, or a long paste in chat: someone else's words. */
const PASTED_DOC = /^doc_note_/
const PASTE_CHARS = 1200

const WHERE: Record<string, string> = {
  task: "to-do",
  log: "log",
  "thought-process": "thought",
  note: "doc",
  action: "action",
  operation: "operation",
}

function asDate(d: unknown): Date | null {
  if (!d) return null
  const t = d instanceof Date ? d : new Date(String(d))
  return Number.isNaN(t.getTime()) ? null : t
}

/** Every task-store record as one plain source. */
export function taskSources(tasks: readonly Task[], lists: readonly { id: string; name: string }[]): RecallSource[] {
  const names = new Map(lists.map((l) => [l.id, l.name]))
  const out: RecallSource[] = []
  for (const t of tasks) {
    if (DERIVED_DOC.test(t.id)) continue
    const title = (t.title ?? t.description ?? "").trim()
    const parts = [title]
    if (t.description && t.description.trim() !== title) parts.push(t.description)
    const origin = t.captureOrigin?.detail
    if (origin && !origin.includes(title)) parts.push(origin)
    if (t.notes) parts.push(t.notes)
    for (const n of t.noteLog ?? []) if (n.text) parts.push(n.text)
    if (t.body) parts.push(t.body)
    const type = t.type ?? "item"
    out.push({
      id: t.id,
      where: WHERE[type] ?? type,
      ...(type === "note" || title.length > 0 ? { title } : {}),
      at: asDate(t.createdAt),
      text: parts.join("\n"),
      lists: (t.lists ?? []).map((id) => names.get(id)).filter((n): n is string => !!n),
      ...(PASTED_DOC.test(t.id) ? { pasted: true } : {}),
    })
  }
  return out
}

/** Lines you typed in BIM chat; the recall questions themselves are left out. */
export function chatSources(lines: readonly { id: string; at: string; text: string }[]): RecallSource[] {
  return lines
    .filter((l) => l.text && !readRecallAsk(l.text) && !readMentionAsk(l.text, new Date()))
    .map((l) => ({ id: l.id, where: "BIM chat", at: asDate(l.at), text: l.text, ...(l.text.length > PASTE_CHARS ? { pasted: true } : {}) }))
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function day(d: Date | null, now: Date): string {
  if (!d) return "undated"
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === now.getFullYear() ? "" : `, ${d.getFullYear()}`}`
}

function place(m: Mention): string {
  if (m.where === "doc" && m.title) return `doc “${m.title.length > 40 ? `${m.title.slice(0, 38)}…` : m.title}”`
  return m.where
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

function span(ms: Mention[], now: Date): string {
  const first = day(ms[0]!.at, now)
  const last = day(ms[ms.length - 1]!.at, now)
  return ms.length === 1 || first === last ? first : `${first} – ${last}`
}

/** At most this many source refs after a piece; the rest are in the fold. */
const REFS = 3

export function recallText(ask: RecallAsk, found: RecallResult, now: Date): string {
  const topic = ask.topic ? cap(ask.topic) : null
  if (!found.pieces.length && !found.notes.length) {
    return topic && !found.topicSources
      ? `I read ${found.read} things in Brain2 and found nothing that names ${topic} or ${ask.kind.label}.`
      : `I read ${found.read} things in Brain2 and found no ${ask.kind.label} pieces${topic ? ` for ${topic}` : ""}.`
  }
  // Each quoted line gets a number once; a piece lists the numbers of the lines that named it.
  const refs = new Map<string, number>()
  const quoted: Mention[] = []
  const ref = (m: Mention) => {
    const k = `${m.sourceId}|${m.line}`
    if (!refs.has(k)) {
      quoted.push(m)
      refs.set(k, quoted.length)
    }
    return refs.get(k)!
  }

  const lines: string[] = []
  const n = found.pieces.length
  lines.push(`${topic ? `${topic} ${ask.kind.label}` : cap(ask.kind.label)} you have thought about making: ${n} piece${n === 1 ? "" : "s"}, from ${found.used} place${found.used === 1 ? "" : "s"} in Brain2.`)
  if (topic && found.pieces.some((p) => !p.mentions.some((m) => m.namesTopic))) {
    lines.push(`Many lines just say “${ask.kind.label}” without naming ${topic}; I counted those too.`)
  }
  let group = ""
  for (const p of found.pieces) {
    if (p.group !== group) {
      group = p.group
      lines.push("", group.toUpperCase())
    }
    const nums = [...new Set(p.mentions.slice(0, REFS).map(ref))]
    const shown = nums.map((x) => `[${x}]`).join("")
    const times = p.mentions.length > 1 ? `${p.mentions.length}×, ` : ""
    lines.push(`• ${p.name} · ${times}${span(p.mentions, now)} ${shown}${p.mentions.length > REFS ? "…" : ""}`)
  }
  if (found.notes.length) {
    lines.push("", `AROUND THE ${ask.kind.label.toUpperCase()}`)
    for (const m of found.notes.slice(0, 6)) lines.push(`• ${m.quote} (${day(m.at, now)}, ${place(m)})`)
    if (found.notes.length > 6) lines.push(`• …and ${found.notes.length - 6} more in the fold.`)
  }
  lines.push("", "WHERE YOU SAID IT")
  quoted.forEach((m, i) => lines.push(`[${i + 1}] ${day(m.at, now)} · ${place(m)}: “${m.quote}”`))
  lines.push("", `Read ${found.read} items, to-dos, logs, docs and BIM chat lines. Every mention is in the fold.`)
  return lines.join("\n")
}

export function recallEvidence(found: RecallResult, now: Date): string[] {
  const out: string[] = []
  for (const p of found.pieces) for (const m of p.mentions) out.push(`${p.name} · ${day(m.at, now)} · ${place(m)} — “${m.quote}”`)
  for (const m of found.notes) out.push(`note · ${day(m.at, now)} · ${place(m)} — “${m.quote}”`)
  return out
}

export function answerRecall(ask: RecallAsk, deps: RecallDeps, now: Date): RecallReply {
  // Chat first: your own words win over the item a line was filed as, when both say the same thing.
  const sources = [...chatSources(deps.chat()), ...taskSources(deps.tasks(), deps.lists())]
  const found = gatherRecall(ask.kind, ask.topic, sources)
  return {
    text: recallText(ask, found, now),
    route: `RECALL · ${ask.kind.id} · ${found.pieces.length} · code`,
    evidence: recallEvidence(found, now),
  }
}

/** At most this many mentions in the reply; every one is in the fold. */
const SHOWN = 8

/** "What did I write about X this week?" (`mentions.ts`): every sentence that names it, newest first. */
export function answerMentions(ask: MentionAsk, deps: RecallDeps, now: Date): RecallReply {
  const sources = [...chatSources(deps.chat()), ...taskSources(deps.tasks(), deps.lists())]
  const { hits, read } = gatherMentions(ask, sources)
  const when = ask.span ? ` ${ask.span}` : ""
  const route = `RECALL · mentions · ${hits.length} · code`
  if (!hits.length) return { text: `I read ${read} things${when} in Brain2 and none names ${ask.topic}.`, route, evidence: [] }
  const where = (h: (typeof hits)[number]) => (h.where === "doc" && h.title ? `doc “${h.title.slice(0, 40)}”` : h.where)
  const lines = hits.slice(0, SHOWN).map((h, i) => `${i + 1}. ${day(h.at, now)} · ${where(h)}: “${h.quote}”`)
  const more = hits.length > SHOWN ? `\n${hits.length - SHOWN} more in the fold.` : ""
  const head = ask.ideas ? `Ideas and notes for ${ask.topic}, ideas first` : `What you wrote about ${ask.topic}${when}`
  return {
    text: `${head} (${hits.length} from ${read} things read):\n${lines.join("\n")}${more}`,
    route,
    evidence: hits.map((h) => `${day(h.at, now)} · ${where(h)} — “${h.quote}”`),
  }
}

/** The lane's entry: null when the line is not a recall question. */
export function tryRecall(text: string, deps: RecallDeps, now: Date): RecallReply | null {
  const ask = readRecallAsk(text)
  if (ask) return answerRecall(ask, deps, now)
  const mention = readMentionAsk(text, now)
  return mention ? answerMentions(mention, deps, now) : null
}

export type { RecallKind }
