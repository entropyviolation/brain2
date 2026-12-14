/**
 * lib/item-expert-bimby/ask.ts — The Item Expert's prompt, its reply shape, and the code answer
 *
 * Pure. The model answers in one JSON shape: a short thought, the answer, and
 * the ids of the facts it used. Anything it says that is not in the facts is
 * general knowledge and must say so. With no model, `scriptAnswer` finds the
 * facts that share the most words with the question and reads them back.
 */

import type { ItemFact } from "./facts"
import { factSheet, factWords as words } from "./facts"
import { isUpdate, PROPOSALS_SCHEMA, type ExpertProposal } from "./propose"

export interface ExpertLine {
  /** Stable id, so the Mac and the iPhone merge one thread (`thread-merge.mjs`). Older lines get one on load. */
  id?: string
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
  /** Changes the expert offers to write on the item (expert lines only). */
  proposals?: ExpertProposal[]
  /** ISO time a proposal on this line was applied or dismissed. The later copy wins a merge. */
  editedAt?: string
}

export interface ExpertReply {
  answer: string
  cites: string[]
  thought: string
  /** The model's raw proposals, checked later by `checkProposals`. */
  proposals?: unknown
  /** The day the news happened, from the E facts; checked later by `checkWhen`. */
  when?: unknown
}

export const EXPERT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    answer: { type: "string", maxLength: 1600 },
    cites: { type: "array", items: { type: "string" }, maxItems: 8 },
    proposals: PROPOSALS_SCHEMA,
    when: { type: "string", maxLength: 10 },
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
    "Fact ids start with a letter for their section: I the item itself (dates, standing note, why, done means), P plan (priority, To Do marks, pushes, reminders, repeats, ratings), S steps (the subtask checklist; the label is the path of parent steps, [done] or [open] starts the text), D needs (what it depends on, waits on, is part of, and what waits on it), W time (estimates, sittings worked, how long it took), L lists it is on, T tags, A attributes, B body text, N dated notes (newest first), R resources (files and web links), K connections to other items in the graph, H edit history (newest first), O other fields.",
    "Questions about what it is connected, linked or related to are answered by the K facts. Questions about steps, subtasks or what is left are answered by the S facts.",
    "If a last line says facts were left out for space, never say something is missing from the notes; say it may be in the part left out.",
    "Put the id of every fact you used in `cites` (for example A2, N1). Cite only ids that appear in the facts.",
    "If you add something from general knowledge (what a book is about, who an author is), say so plainly: \"Not in your notes:\".",
    "If the facts do not answer and you do not know, say that. Never invent the person's notes, dates, or values.",
    "Questions about what is taking long, what is stopping the person, or why it is not done are answered from the X (Holdup) facts with the open S steps and D needs. Name the measured signals (days open, last sitting, open steps, pushes, blockers written down) and the one open step that would move it most. Do not guess at feelings.",
    "When the person tells you news instead of asking (what they did, decided, or still need to do), do not repeat it back. Say in one or two sentences what it changes: what is now done and what is left, in order. Their words are filed as a note by the app, so never propose a note.",
    "With news, fill `proposals`: `step_done` with ref = the S id of an [open] step the news says is finished; `add_step` with text = a short new step (a verb first, under 8 words) for each thing still to do that no step covers, ref = the S id of a parent step or \"\"; `attribute` with ref = an A id and text = the new value, only when the news plainly sets it. Never propose a step that already exists. For a question, `proposals` is [].",
    "E facts (When) are days found in the person's own calendar, trips, places, spends, texts and day logs inside the time the news names. When there are E facts, set `when` to the YYYY-MM-DD of the E day the news most likely happened on, and name that day and the E line that shows it in one short sentence. If no E day fits, set `when` to \"\" and say the day was not found. Never pick a day that is not an E fact.",
    "You never change the item yourself. Only a card the person applies writes anything. Never say that something was changed, added, set, tagged, scheduled or made; say what the card offers, or that the change is not one you can offer.",
    "Plain sentences. No emoji. Keep it short unless asked for more.",
    "`thought` is one or two sentences on how you found the answer.",
  ].join("\n")
  const prior = threadText(thread)
  // The model reads 4,096 tokens in all (`NUM_CTX` in `lib/bim-flow/ollama.ts`); the thread and the question come out of the facts' share.
  // News needs room for proposals in the reply, so its sheet is a little shorter.
  const budget = Math.max(2500, (isUpdate(said) ? 7600 : 8600) - prior.length - said.length)
  const user = [`Facts about "${title}":`, factSheet(facts, budget, said), prior ? `\nConversation so far:\n${prior}` : "", `\n${isUpdate(said) ? "Person (news)" : "Person"}: ${said}`].join("\n")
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
  return { ok: true, value: { answer, cites, thought: typeof r.thought === "string" ? r.thought.trim() : "", proposals: r.proposals, when: r.when } }
}

const STALL_ASK = /(stop|stuck|slow|taking|so long|block|hold|procrastinat|putting.*off|behind|delay|overdue)/i
const OPEN_ASK = /(unfinished|open step|steps? (are |is )?(left|open|remaining)|incomplete|not done)/i

/** Code answer: the facts that share the most words with the question, or a short summary. */
export function scriptAnswer(title: string, facts: readonly ItemFact[], said: string): ExpertReply {
  const stall = facts.filter((f) => f.section === "Holdup")
  if (stall.length && STALL_ASK.test(said)) {
    return {
      answer: stall.map((f) => `${f.label}: ${f.text}`).join("\n"),
      cites: stall.map((f) => f.id),
      thought: "The local model is off, so these are the measured holdup signals.",
    }
  }
  const steps = facts.find((f) => f.label === "All steps")
  if (steps && OPEN_ASK.test(said)) return { answer: steps.text, cites: [steps.id], thought: "The local model is off, so this is the step summary." }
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
  const head = [...facts.filter((f) => f.section === "Item" || f.section === "Lists").slice(0, 4), ...facts.filter((f) => f.label === "All steps")]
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
  if (has("Steps")) out.push("What steps are still open?")
  if (has("Holdup")) out.push("What is holding this up?")
  if (has("Attributes")) out.push("What do the attributes say?")
  if (has("Notes")) out.push("What have I noted about it?")
  if (has("Links")) out.push("What is it connected to?")
  if (has("History")) out.push("What changed lately?")
  out.push("What should I do with it next?")
  return out.slice(0, 4)
}
