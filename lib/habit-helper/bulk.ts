/**
 * lib/habit-helper/bulk.ts — Mark many habits in one message, read in code
 *
 * "mark all daily habits done today", "mark water and stretch missed yesterday because I was sick",
 * "mark read and clean undone" are one request over many habits. Read in code, never by a model: the target
 * habits come from the same word scoring as a log line, the day from TAG, and each habit becomes an ordinary
 * row through `computeItem`. Nothing is written until Accept, so one wrong habit is one dismissed card.
 *
 * Pure. One day per message. An amount is used only when the message names one habit, since a list has no
 * way to say which amount is whose; the day's goal is the default.
 */

import { dateKey } from "@/lib/tracking-helper/clock"
import { computeItem, unitText } from "./compute"
import { dayWords, pausedOn } from "./history"
import { scoreClause } from "./lexicon"
import { tagText } from "./tags"
import type { BimbyContext, HabitBrief, Proposal } from "./types"
import { displayName } from "./words"

export type BulkStatus = "done" | "missed" | "undone"

export interface BulkAsk {
  status: BulkStatus
  /** The habits the message names; empty when none matched. */
  habitIds: string[]
  /** Parts of the target that named no habit. */
  unmatched: string[]
  /** `YYYY-MM-DD`: the day said, else today. */
  day: string
}

const MARK = /^\s*(?:(?:please|pls|can\s+you|could\s+you|go\s+ahead\s+and|i\s+want\s+(?:you\s+)?to)\s+)*(?:mark|set|tick|check|record|log)\s+/i
const STATUS = /\b(not\s+done|uncompleted|undone|missed|completed?|complete|finished|done)\b/i
const ALL = /^\s*(?:all|every|each|everything)\b/i
const THEM_ALL = /\b(?:them|those)\s+all\b/i
const DAY_WORD = /\b(?:today|tonight|yesterday|this\s+(?:morning|afternoon|evening)|(?:last\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i

const statusOf = (word: string): BulkStatus => {
  const w = word.toLowerCase().replace(/\s+/g, " ")
  if (w === "missed") return "missed"
  if (w === "undone" || w === "not done" || w === "uncompleted") return "undone"
  return "done"
}

/** The target before the status word: "water and stretch" from "mark water and stretch as done today". */
function targetOf(rest: string): string {
  const cut = rest.search(STATUS)
  return rest
    .slice(0, cut)
    .replace(/\b(?:as|to|for|on)\s*$/i, "")
    .replace(DAY_WORD, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** The request, or null when the words are not a bulk mark. */
export function readBulk(text: string, ctx: BimbyContext): BulkAsk | null {
  const t = text.replace(/[‘’]/g, "'").replace(/^[\s"'“”]+|[\s"'“”]+$/g, "")
  const open = MARK.exec(t)
  if (!open) return null
  const rest = t.slice(open[0].length)
  const status = STATUS.exec(rest)
  if (!status) return null
  const tagged = tagText(t, ctx.now)
  const day = tagged.tags.find((x) => x.kind === "day")?.day ?? dateKey(ctx.now)
  const target = targetOf(rest)

  if (ALL.test(target) || THEM_ALL.test(target) || /\b(?:all|every|each)\s+(?:of\s+)?(?:my\s+|the\s+)?(?:daily\s+)?habits?\b/i.test(target)) {
    return { status: statusOf(status[1]!), habitIds: ctx.habits.filter((h) => !pausedOn(h, day)).map((h) => h.id), unmatched: [], day }
  }

  const parts = target
    .split(/\s*,\s*|\s+and\s+|\s*&\s*|\s*\+\s*/i)
    .map((x) => x.replace(/^(?:the|my|daily)\s+/i, "").replace(/\s+habits?$/i, "").trim())
    .filter(Boolean)
  const habitIds: string[] = []
  const unmatched: string[] = []
  for (const part of parts) {
    const top = scoreClause(part, ctx.habits)[0]
    if (!top || top.score < 1) {
      unmatched.push(part)
      continue
    }
    if (!habitIds.includes(top.id)) habitIds.push(top.id)
  }
  return { status: statusOf(status[1]!), habitIds, unmatched, day }
}

export interface BulkResult {
  proposals: Proposal[]
  notes: string[]
}

/** A row that takes a cell back to blank, which `computeItem` does not build. */
function undoneRow(h: HabitBrief, day: string, text: string): Proposal | string {
  const cell = h.days[day]
  if (h.kind === "yesno") {
    if (!cell?.completed) return `${displayName(h)} is already undone on ${day}.`
    return { id: `p-${h.id}-${day}-undone`, kind: "set", habitId: h.id, habit: displayName(h), day, from: "done", to: "undone", write: { completed: false }, words: text, why: "marked undone in one message" }
  }
  if (h.kind === "goal") {
    if (!cell?.value) return `${displayName(h)} is already 0 on ${day}.`
    return { id: `p-${h.id}-${day}-undone`, kind: "set", habitId: h.id, habit: displayName(h), day, from: unitText(cell.value, h.unit), to: unitText(0, h.unit), write: { value: 0 }, words: text, why: "marked undone in one message" }
  }
  if (!cell?.text) return `${displayName(h)} is already empty on ${day}.`
  return { id: `p-${h.id}-${day}-undone`, kind: "set", habitId: h.id, habit: displayName(h), day, from: `“${cell.text}”`, to: "empty", write: { text: "" }, words: text, why: "marked undone in one message" }
}

/** One row per habit named, built by the same `computeItem` a log line uses. */
export function bulkProposals(ask: BulkAsk, text: string, ctx: BimbyContext): BulkResult {
  const out: BulkResult = { proposals: [], notes: [] }
  const tagged = tagText(text, ctx.now)
  const clause = tagged.clauses[0] ?? { id: "C1", text, at: 0, tags: tagged.tags.map((x) => x.id), negated: false, sentence: text }
  const only = ask.habitIds.length === 1
  const amount = only ? (tagged.tags.find((x) => x.kind === "amount")?.id ?? "") : ""
  const because = tagged.tags.find((x) => x.kind === "because")?.id ?? ""
  // The day can sit in a later clause than the first habit ("mark water and stretch missed yesterday"), so it is
  // passed by tag rather than read from the clause.
  const day = tagged.tags.find((x) => x.kind === "day")?.id ?? ""
  for (const id of ask.habitIds) {
    const h = ctx.habits.find((x) => x.id === id)
    if (!h) continue
    if (ask.status === "undone") {
      const row = undoneRow(h, ask.day, text)
      if (typeof row === "string") out.notes.push(row)
      else out.proposals.push(row)
      continue
    }
    // A note habit needs its words; "mark all done" cannot invent them.
    if (h.kind === "text" && ask.status === "done") {
      out.notes.push(`${displayName(h)} is a note, so say what to write, like “${displayName(h)}: my dream was …”.`)
      continue
    }
    const item = { clause: clause.id, habit: id, maybe: "", kind: ask.status === "missed" ? ("missed" as const) : ("done" as const), amount, day, reason: ask.status === "missed" ? because : "" }
    const row = computeItem(item, tagged, ctx)
    if (typeof row === "string") {
      if (row) out.notes.push(row)
      continue
    }
    out.proposals.push({ ...row, words: text, why: `${ask.status === "missed" ? "marked missed" : "marked done"} in one message` })
  }
  return out
}

/** What the rows will do, or which words named no habit. */
export function bulkReply(ask: BulkAsk, result: BulkResult, today: string): string {
  if (!ask.habitIds.length) {
    const said = ask.unmatched.length ? ` I couldn't match ${ask.unmatched.map((x) => `“${x}”`).join(", ")}.` : ""
    return `Which habits?${said} Name one or more, or say “all daily habits”.`
  }
  const n = ask.habitIds.length
  const word = ask.status === "missed" ? "missed" : ask.status === "undone" ? "undone" : "done"
  const head = `${n} ${n === 1 ? "habit" : "habits"} marked ${word} ${dayWords(ask.day, today)}, once you approve.`
  if (result.proposals.length) return [head, ...result.notes].join("\n")
  return ["Nothing changed: they are already in that state.", ...result.notes].join("\n")
}
