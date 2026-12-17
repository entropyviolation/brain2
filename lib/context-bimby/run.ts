/**
 * lib/context-bimby/run.ts — The Context BIMBY: a line that points back at the chat, made whole
 *
 * "log that", "add the first one to groceries", "what about the other one?", "like you said earlier" meant nothing
 * on their own: every lane after the thread reads one line alone. This BIMBY runs before them. Code decides whether
 * the line points back and how far (the last few fresh turns, or the whole chat when it says "earlier" or "you
 * said"). One small model rewrites it as a whole line, and code keeps the rewrite only when every word it adds is
 * already in the chat, so nothing is invented. The reply shows `read as: …`.
 */
import { escalate, type Crew } from "@/lib/bim-flow/crew"
import { earlierBlock } from "./brief"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { contentWords } from "@/lib/bim-flow/vault-search"

export interface ContextTurn {
  who: "you" | "bim"
  text: string
  at?: string
}

/** A near read: this many turns, from the last half hour. */
export const NEAR_TURNS = 8
export const NEAR_FRESH_MS = 30 * 60 * 1000
/** A chat-wide read: this many turns, however old. */
export const WIDE_TURNS = 40
/** Longer lines say what they mean. */
const MAX_LINE = 160

/** Words that stand in for something said before. */
const POINTER = /\b(that|this|those|these|it|them|same|again|which one|the (?:first|second|third|fourth|last|other|next|previous|former|latter) (?:one|ones|thing|things|idea|option)?|what you said|you said|you mentioned|i mentioned|we talked|earlier|before|above)\b|^(?:and|also|but|so|then|or|what about|how about|why|ok so)\b/i
/** Words that reach past the last few turns. */
const REACH_BACK = /\b(earlier|before|you said|you mentioned|i mentioned|we talked|we were talking|in this chat|back when|at the start|the other day|remember when)\b/i
/** "it" in a whole line about the weather, time or a feeling needs no chat. */
const IMPERSONAL = /^\s*(?:it'?s|it is|it was|it will be|is it)\b(?!.*\b(?:that|this|those|same|again|earlier|before)\b)/i
/** The pointer words themselves, dropped before checking the rewrite kept the line's own words. */
const POINTER_WORDS = new Set(["that", "this", "those", "these", "them", "same", "again", "first", "second", "third", "fourth", "last", "other", "next", "previous", "former", "latter", "one", "ones", "thing", "things", "said", "mentioned", "talked", "earlier", "before", "above", "about", "how", "why", "what", "which"])

export type ContextScope = "near" | "wide"

/** Null when the line stands alone. Pure. */
export function contextScope(text: string): ContextScope | null {
  const line = text.trim()
  if (!line || line.length > MAX_LINE || line.includes("\n")) return null
  if (IMPERSONAL.test(line)) return null
  if (!POINTER.test(line)) return null
  return REACH_BACK.test(line) ? "wide" : "near"
}

/** The turns a scope reads, oldest first. Pure. */
export function turnsFor(scope: ContextScope, turns: ContextTurn[], now: Date): ContextTurn[] {
  if (scope === "wide") return turns.slice(-WIDE_TURNS)
  return turns.filter((t) => !t.at || now.getTime() - new Date(t.at).getTime() <= NEAR_FRESH_MS).slice(-NEAR_TURNS)
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, "")

/**
 * Why a rewrite is refused, or null when it is kept. It must be one line, keep the line's own words, and add only
 * words the chat already holds (so a model cannot slip in a new item, person or amount). Pure.
 */
export function rewriteFault(rewrite: string, text: string, turns: ContextTurn[]): string | null {
  const out = rewrite.trim()
  if (!out) return "empty"
  if (out.includes("\n")) return "more than one line"
  if (out.length > Math.max(240, text.length * 4)) return "too long"
  if (same(out, text)) return "unchanged"
  const have = new Set([...contentWords(text), ...turns.flatMap((t) => contentWords(t.text))].map(stem))
  const added = contentWords(out).filter((w) => !have.has(stem(w)))
  if (added.length) return `invented: ${added.slice(0, 3).join(", ")}`
  const kept = new Set(contentWords(out).map(stem))
  const lost = contentWords(text).filter((w) => !POINTER_WORDS.has(w) && !kept.has(stem(w)))
  if (lost.length) return `dropped: ${lost.slice(0, 3).join(", ")}`
  return null
}

export const CONTEXT_SYSTEM = [
  "You read one new LINE from the user in a chat with BIM, their notes assistant, and the CHAT before it.",
  "If the LINE points at something said before (that, it, the first one, again, what you said, and ...), rewrite it as one whole line that makes sense alone.",
  "Keep the user's own words, voice and verb. Replace only the pointing words with what they point at, copied from the CHAT.",
  "Do not answer it, add nothing new, and keep it one line. A command stays a command, a question stays a question.",
  'If the LINE already makes sense alone, or you cannot tell what it points at, set "same" to true.',
].join(" ")

const SCHEMA = { type: "object", properties: { same: { type: "boolean" }, line: { type: "string" } }, required: ["same", "line"] }

export interface ContextRead {
  text: string
  scope: ContextScope
  /** How many turns the read saw. */
  turns: number
  models: string[]
  /** Earlier turns left out of the prompt. Absent when the chat was short enough to read whole. */
  leftOut?: number
}

/**
 * The line made whole from the chat, or null when it stands alone, no turn is in scope, the model says it is the
 * same, or every rewrite was refused. Never throws.
 */
export async function readInContext(
  text: string,
  turns: ContextTurn[],
  now: Date,
  model: { call: ModelCall; crew: Pick<Crew, "route" | "main"> },
): Promise<ContextRead | null> {
  try {
    const scope = contextScope(text)
    if (!scope) return null
    const seen = turnsFor(scope, turns, now)
    if (!seen.length) return null
    const packed = seen.length > NEAR_TURNS ? earlierBlock(seen, { you: "USER", bim: "BIM", title: "CHAT", clip: scope === "wide" ? 240 : 400 }) : null
    const user = packed
      ? `${packed.block}\n\nLINE: ${text}`
      : `CHAT:\n${seen.map((t) => `${t.who === "you" ? "USER" : "BIM"}: ${t.text.slice(0, scope === "wide" ? 240 : 400)}`).join("\n")}\n\nLINE: ${text}`
    const ladder = [...new Set([...model.crew.route, model.crew.main])]
    const { out, hops } = await escalate<{ same?: boolean; line?: string }>(model.call, ladder, { system: CONTEXT_SYSTEM, user, schema: SCHEMA, maxTokens: 120 }, (r) => (r?.same ? null : rewriteFault(String(r?.line ?? ""), text, seen)))
    if (!out || out.same) return null
    const line = String(out.line ?? "").trim()
    if (rewriteFault(line, text, seen)) return null
    return { text: line, scope, turns: seen.length, models: hops.map((h) => h.model), ...(packed && packed.dropped ? { leftOut: packed.dropped } : {}) }
  } catch {
    return null
  }
}
