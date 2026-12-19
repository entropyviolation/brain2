/**
 * lib/operation-bimby/ask.ts — The Operation BIMBY's prompt, reply shape and checks
 *
 * Pure. The model reads the whole operation (`worldSheet`), the last turns, and
 * what code already wrote this turn. It answers in one JSON shape: a thought,
 * the answer, the refs it used, and `done`, to-dos the person's words say are
 * finished that code did not place. `checkReply` keeps only open to-dos that
 * share a word with what was said, so a guess cannot tick something unnamed.
 */

import type { PlanBreakdown } from "@/lib/plan-paste-bimby/extract"
import { stem, tokens } from "./read"
import { worldSheet, type OpWorld } from "./world"

export interface OpLine {
  id: string
  who: "you" | "bimby"
  text: string
  at: string
  cites?: string[]
  thought?: string
  by?: "model" | "code"
  model?: string
  ms?: number
  /** What this turn wrote, one line each, said by code. */
  wrote?: string[]
  /** The undo step this turn pushed. */
  undoLabel?: string
  undone?: boolean
  /** Tap answers to a question the BIMBY asked. */
  choices?: { label: string; text: string }[]
  /** A pasted plan, broken into items (`lib/plan-paste-bimby/`). Nothing is filed until File. */
  plan?: PlanBreakdown
  /** Item ids ticked on the plan card. */
  planPicked?: string[]
  /** `filed` or `dismissed` once the card is answered. */
  planState?: "filed" | "dismissed"
}

export const OP_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    answer: { type: "string", maxLength: 1400 },
    cites: { type: "array", items: { type: "string" }, maxItems: 10 },
    done: { type: "array", items: { type: "string" }, maxItems: 40 },
  },
  required: ["thought", "answer", "cites", "done"],
}

export function threadText(lines: readonly OpLine[], keep = 6): string {
  return lines
    .slice(-keep)
    .map((l) => `${l.who === "you" ? "Person" : "BIMBY"}: ${l.text.length > 400 ? `${l.text.slice(0, 399)}…` : l.text}`)
    .join("\n")
}

export function opPrompt(w: OpWorld, thread: readonly OpLine[], said: string, wrote: readonly string[]): { system: string; user: string } {
  const system = [
    `You are the Operation BIMBY, a small helper that knows one operation (a project) in the person's second brain: "${w.title}".`,
    "You read its phases, parts, to-dos, work log and notes below. They are the person's own data. Refs: P phase, R part, T to-do, W work sitting, N note.",
    "For a factual question (what's next, how much is spent, what's left, status, time), answer from these lines only. Count, do not guess. If the lines do not say, say so.",
    "For an idea, plan, intention, or update the person shares, be a partner, not a gatekeeper: engage with it warmly and concretely, reflect what they want, note anything the lines show that helps or blocks it, and ask what is next. Never refuse because the data does not already hold the idea — new intentions are the point.",
    "When the person says some work is finished, put the T refs of the [open] to-dos it finishes in `done`. Only to-dos the words plainly name. A part named with no stage is not enough: leave it out and say which stages are open.",
    "The app already wrote the changes listed under 'Written this turn'. Do not list them again and do not put their to-dos in `done`.",
    "Never say you changed anything beyond those lines and your `done` refs. Plain sentences, no emoji, short.",
    "`cites` holds the refs you used. `thought` is one or two sentences on how you found it.",
  ].join("\n")
  const prior = threadText(thread)
  const budget = Math.max(2500, 8200 - prior.length - said.length)
  const user = [
    worldSheet(w, budget),
    prior ? `\nConversation so far:\n${prior}` : "",
    wrote.length ? `\nWritten this turn by the app:\n${wrote.map((l) => `- ${l}`).join("\n")}` : "",
    `\nPerson: ${said}`,
  ].join("\n")
  return { system, user }
}

export interface OpReply {
  answer: string
  cites: string[]
  thought: string
  /** To-do ids (not refs) the model says are done, checked. */
  done: string[]
}

/** The model's JSON, checked. Unknown refs are dropped; a `done` ref must be open and share a word with `said`. */
export function checkReply(raw: unknown, w: OpWorld, said: string, skip: ReadonlySet<string>): { ok: true; value: OpReply } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "not an object" }
  const r = raw as Record<string, unknown>
  const answer = typeof r.answer === "string" ? r.answer.trim() : ""
  if (!answer) return { ok: false, why: "empty answer" }
  const known = new Set([...w.todos.map((t) => t.ref), ...w.phases.map((p) => p.ref), ...w.parts.map((p) => p.ref), ...w.work.map((x) => x.ref), ...w.notes.map((n) => n.ref)])
  const refs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === "string").map((c) => c.trim().toUpperCase()))] : [])
  const cites = refs(r.cites).filter((c) => known.has(c))
  const own = new Set(tokens(w.title).map(stem))
  const saidStems = new Set(tokens(said).map(stem).filter((s) => !own.has(s)))
  const done = refs(r.done)
    .map((ref) => w.todos.find((t) => t.ref === ref))
    .filter((t): t is NonNullable<typeof t> => !!t && !t.done && !skip.has(t.id) && !skip.has(t.partId ?? ""))
    .filter((t) => tokens(t.title).some((x) => saidStems.has(stem(x))))
    .map((t) => t.id)
  return { ok: true, value: { answer, cites, thought: typeof r.thought === "string" ? r.thought.trim() : "", done } }
}

/**
 * Sentences where the model says it changed something. Why (2026-12-18): asked to rename the operation, a
 * small model answered "Operation name changed to Holiday Reel" and nothing was renamed. Only code writes,
 * and the Written list says what it wrote, so these sentences are dropped from the model's answer.
 */
const WRITE_CLAIM =
  /\b(?:(?:i|i've|i have|we've|bimby)\s+(?:just\s+)?(?:changed|renamed|updated|marked|added|logged|set|created|moved|deleted|removed|started|stopped|ticked|filed|saved|completed)|(?:has|have)\s+(?:now\s+)?been\s+(?:changed|renamed|updated|marked|added|logged|set|created|moved|deleted|removed|started|stopped|ticked|filed|saved)|(?:is|are)\s+now\s+(?:changed|renamed|updated|marked|set|done)|(?:was|were)\s+(?:just\s+)?(?:changed|renamed|updated|marked|added|logged|created|moved|deleted|removed|ticked|filed)|(?:name|title)\s+(?:is\s+now|changed|updated|set)|(?:changed|renamed|updated)\s+(?:it\s+)?to\b|now\s+(?:called|named))\b/i

export function dropWriteClaims(answer: string): { text: string; dropped: string[] } {
  const parts = answer.split(/(?<=[.!?])\s+/)
  const dropped = parts.filter((s) => WRITE_CLAIM.test(s))
  return { text: parts.filter((s) => !WRITE_CLAIM.test(s)).join(" ").trim(), dropped }
}
