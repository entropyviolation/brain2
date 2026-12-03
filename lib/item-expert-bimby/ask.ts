/**
 * lib/item-expert-bimby/ask.ts — The Item Expert's prompt, its reply shape, and the code answer
 *
 * Pure. The model answers in one JSON shape: a short thought, the answer, and
 * the ids of the facts it used. Anything it says that is not in the facts is
 * general knowledge and must say so. With no model, `scriptAnswer` finds the
 * facts that share the most words with the question and reads them back.
 */

import type { ItemFact } from "./facts"
import { factSheet } from "./facts"

export interface ExpertLine {
  who: "you" | "expert"
  text: string
  /** Fact ids the answer used (expert lines only). */
  cites?: string[]
  /** The model's short reasoning, for the Trace. */
  thought?: string
  /** "model" or "code": who answered. */
  by?: "model" | "code"
  model?: string
  ms?: number
  at: string
}

export interface ExpertReply {
  answer: string
  cites: string[]
  thought: string
}

export const EXPERT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    answer: { type: "string", maxLength: 1600 },
    cites: { type: "array", items: { type: "string" }, maxItems: 8 },
  },
  required: ["thought", "answer", "cites"],
}

/** The last few turns, oldest first, for the prompt. */
export function threadText(lines: readonly ExpertLine[], keep = 6): string {
  return lines
    .slice(-keep)
    .map((l) => `${l.who === "you" ? "Person" : "Expert"}: ${l.text.length > 500 ? `${l.text.slice(0, 499)}…` : l.text}`)
    .join("\n")
}

export function expertPrompt(title: string, facts: readonly ItemFact[], thread: readonly ExpertLine[], said: string): { system: string; user: string } {
  const system = [
    `You are the Item Expert, a small helper that knows one item in the person's second brain: "${title}".`,
    "Answer the person's question about this item. Use the numbered facts first; they are the person's own data.",
    "Fact ids start with a letter for their section: I the item itself, L lists it is on, T tags, A attributes, B body text, N dated notes (newest first), R resources (files and web links), K connections to other items in the graph, H edit history (newest first).",
    "Questions about what it is connected, linked or related to are answered by the K facts.",
    "Put the id of every fact you used in `cites` (for example A2, N1). Cite only ids that appear in the facts.",
    "If you add something from general knowledge (what a book is about, who an author is), say so plainly: \"Not in your notes:\".",
    "If the facts do not answer and you do not know, say that. Never invent the person's notes, dates, or values.",
    "Plain sentences. No emoji. Keep it short unless asked for more.",
    "`thought` is one or two sentences on how you found the answer.",
  ].join("\n")
  const prior = threadText(thread)
  const user = [`Facts about "${title}":`, factSheet(facts), prior ? `\nConversation so far:\n${prior}` : "", `\nPerson: ${said}`].join("\n")
  return { system, user }
}

/** The model's JSON, checked. Unknown ids are dropped, not fatal. */
export function checkReply(raw: unknown, facts: readonly ItemFact[]): { ok: true; value: ExpertReply } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "not an object" }
  const r = raw as Record<string, unknown>
  const answer = typeof r.answer === "string" ? r.answer.trim() : ""
  if (!answer) return { ok: false, why: "empty answer" }
  const known = new Set(facts.map((f) => f.id))
  const cites = Array.isArray(r.cites) ? [...new Set(r.cites.filter((c): c is string => typeof c === "string").map((c) => c.trim().toUpperCase()))].filter((c) => known.has(c)) : []
  return { ok: true, value: { answer, cites, thought: typeof r.thought === "string" ? r.thought.trim() : "" } }
}

const STOP = new Set("a an and are as at be by can did do does for from has have how i in is it its me my of on or so tell that the this to was what when where which who why with you about item".split(" "))

const words = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.replace(/s$/, ""))

/** Code answer: the facts that share the most words with the question, or a short summary. */
export function scriptAnswer(title: string, facts: readonly ItemFact[], said: string): ExpertReply {
  const q = new Set(words(said))
  const scored = facts
    .map((f) => ({ f, n: words(`${f.section} ${f.label} ${f.text}`).filter((w) => q.has(w)).length }))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
  if (scored.length) {
    const hits = scored.map((s) => s.f)
    return {
      answer: hits.map((f) => `${f.label}: ${f.text}`).join("\n"),
      cites: hits.map((f) => f.id),
      thought: "The local model is off, so these are the facts that share words with your question.",
    }
  }
  const set = facts.filter((f) => f.section === "Attributes" && f.text !== "(empty)").slice(0, 6)
  const head = facts.filter((f) => f.section === "Item" || f.section === "Lists").slice(0, 4)
  const pick = [...head, ...set]
  return {
    answer: [`Here is what I have on ${title}:`, ...pick.map((f) => `${f.label}: ${f.text}`)].join("\n"),
    cites: pick.map((f) => f.id),
    thought: "The local model is off and no fact matched your words, so this is the item at a glance.",
  }
}

/** Questions to start with, from what the item has. */
export function starterQuestions(facts: readonly ItemFact[]): string[] {
  const has = (s: string) => facts.some((f) => f.section === s && f.text !== "(empty)")
  const out = ["Sum up everything about this item."]
  if (has("Attributes")) out.push("What do the attributes say?")
  if (has("Notes")) out.push("What have I noted about it?")
  if (has("Links")) out.push("What is it connected to?")
  if (has("History")) out.push("What changed lately?")
  out.push("What should I do with it next?")
  return out.slice(0, 4)
}
