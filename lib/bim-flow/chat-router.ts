/**
 * lib/bim-flow/chat-router.ts — Which lane a BIM chat line goes to
 *
 * Only lines the grammar ladder would file as a plain capture get here. Code
 * rules first; then the smallest model picks one label from a closed list and
 * climbs to the next model when it says it is unsure or fights a code hint.
 * Plan: `docs/archive/BIM_CHAT_SWITCHBOARD_PLAN.md` §3 L1.
 */

import { escalate, type Hop } from "./crew"
import type { ModelCall } from "./ollama"
import { asksAboutSelf, stripStrayTail } from "@/lib/ingest/question-shape"

export const CHAT_INTENTS = ["ask", "log", "tell", "build", "correct", "chat", "unclear"] as const
export type ChatIntent = (typeof CHAT_INTENTS)[number]

export interface ChatRoute {
  intent: ChatIntent
  /** A second lane, when the line is two things ("back from Alan's, when did I last see Jo?"). */
  second?: ChatIntent
  sure: boolean
  answeredBy: "code" | "model"
  why: string
  hops: Hop[]
}

const WH = /^(when|what|how|who|where|which|why|did|do|does|have|has|was|were|is|am|are|can|could|should)\b/i

/**
 * A request with no question mark: "give me a rundown of yesterday", "list all my complete recipes", "what's the
 * plan for the day". Each was logged (2026-12-04 review). A request is asked, never filed.
 */
export const REQUEST_OPENER = /^(please\s+|can you\s+|could you\s+)?(give me|list all|list my|show me|show my|show all|pull up|rundown|run down|a rundown|what'?s the plan|whats the plan|what is the plan)\b/i

/** True when the words can be a question: a question mark, or a question opener ("when…", "how many…", "tell me…"). */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim()
  if (/\?/.test(t) || WH.test(t) || REQUEST_OPENER.test(t) || /^(tell me|show me|remind me (when|what|how)|i wonder|wondering)\b/i.test(t)) return true
  // A question after a comma or "and/but/also": "back from Alan's, did I take my meds".
  return /(,|;|\band\b|\bbut\b|\balso\b)\s*(when|what|how|who|where|which|did i|do i|have i|was i|is it|can you|could you)\b/i.test(t)
}

/** A sure label from the words alone, or a hint the model must agree with, or nothing. */
export function routeByCode(text: string): { intent: ChatIntent; sure: boolean; why: string } | null {
  // "what does my health data say? a": a stray key after the `?` hid the question mark and the line was logged.
  const t = stripStrayTail(text)
  const lower = t.toLowerCase()
  if (/\?\s*$/.test(t) && WH.test(lower)) return { intent: "ask", sure: true, why: "a question word and a question mark" }
  if (REQUEST_OPENER.test(lower)) return { intent: "ask", sure: true, why: "a request (give me, list all, show, pull up)" }
  if (/^(how many|how much|how long|how often|when was the last|when did i last)\b/.test(lower)) return { intent: "ask", sure: true, why: "a counting or last-time question" }
  // A question about yourself with no "?" ("who do I think about when …", "did I take my meds"): the models called
  // it unclear and it was logged. A question opener plus "I" is asked, so Ask (with secrets, when on) answers it.
  if (/^((who|what|when|where|why|how|which)\s+)?(do|did|does|am|was|have|had|should|would|will|can|could)\s+i\b/.test(lower)) {
    return { intent: "ask", sure: true, why: "a question about you" }
  }
  // "what time do i shower on average" had no "?" and a word between "what" and "do i"; the models called it a log
  // line (2026-12-03). One word after the opener ("what time", "which day") still asks about you.
  if (/^(what|which|when|how)\s+\w+\s+(do|did|does|am|was|have|had)\s+i\b/.test(lower)) return { intent: "ask", sure: true, why: "a question about you" }
  if (WH.test(lower) && /\b(on average|average|usually|typically|normally|how often)\b/.test(lower)) return { intent: "ask", sure: true, why: "an average or usual question" }
  // "what is the cmd for running stem sampler" had no "?"; the model called it a correction and it was logged.
  if (/^(what|whats|what's|where|which)\s+(is|are|was|were)\b/.test(lower)) return { intent: "ask", sure: true, why: "a what or where question" }
  // "what does my recent health data say": a question word, a helper verb and you. The models were not reachable and
  // it was logged; code alone can tell it is asked.
  if (asksAboutSelf(lower)) return { intent: "ask", sure: true, why: "a question about you" }
  if (/^(make|create|add|build|set up)\s+(me\s+)?(a|an|new)\s+.*\b(habit|list|widget|countdown|folder|rule|tracker)\b/.test(lower)) {
    return { intent: "build", sure: true, why: "asks to make a habit, list, or widget" }
  }
  if (/\?\s*$/.test(t)) return { intent: "ask", sure: false, why: "ends in a question mark" }
  return null
}

const SYSTEM =
  "You sort one chat line a person sent to BIM, the assistant inside their personal tracking app. " +
  "Pick exactly one label. " +
  "ask: they want a fact from their own tracked data or notes (when, how many, how long, what did I). " +
  "log: something that happened, is happening, or they did. " +
  "tell: a fact about a person, date, or thing to remember. " +
  "build: they want a habit, list, widget, or rule made. " +
  "correct: they are fixing what BIM just said or did. " +
  "chat: talking, feelings, opinions, or a general question not about their data. " +
  "unclear: too short or vague to tell. " +
  "second is only for a line that is clearly two things; otherwise leave it as none. " +
  "sure is low when two labels fit. JSON only."

const SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string", enum: [...CHAT_INTENTS] },
    second: { type: "string", enum: [...CHAT_INTENTS, "none"] },
    sure: { type: "string", enum: ["high", "low"] },
    why: { type: "string", maxLength: 80 },
  },
  required: ["intent", "second", "sure", "why"],
}

type Raw = { intent?: string; second?: string; sure?: string; why?: string }

const isIntent = (x: unknown): x is ChatIntent => typeof x === "string" && (CHAT_INTENTS as readonly string[]).includes(x)

/** Route one line. `ladder` is the crew's `route` rungs; empty means code only. `taught` is `taughtExamples()`. */
export async function routeChat(text: string, call: ModelCall | null, ladder: string[], lastBim?: string, taught: string[] = []): Promise<ChatRoute> {
  const hint = routeByCode(text)
  if (hint?.sure) return { ...hint, answeredBy: "code", hops: [] }
  if (!call || !ladder.length) {
    return hint ? { ...hint, answeredBy: "code", hops: [] } : { intent: "log", sure: false, answeredBy: "code", why: "no model", hops: [] }
  }
  // Lines the person corrected before (`route-verdicts.ts`): their label is the right one for lines like them.
  const examples = taught.length ? `LINES THIS PERSON CORRECTED BEFORE (the label after the arrow is right):\n${taught.join("\n")}\n\n` : ""
  const user = `${examples}${lastBim ? `BIM's last reply: ${lastBim.slice(0, 200)}\n` : ""}LINE: ${text}`
  const { out, hops } = await escalate<Raw>(call, ladder, { system: SYSTEM, user, schema: SCHEMA, maxTokens: 80 }, (r) => {
    if (!isIntent(r.intent)) return "label off the list"
    // A climb that ends in "log" files the same line later (2026-12-04 review, when the next rung was the 14B). An unsure "log" with
    // no code hint against it is taken: the executor files it either way.
    if (r.intent === "log" && !hint) return null
    if (r.sure !== "high") return "unsure"
    if (hint && r.intent !== hint.intent) return `code saw ${hint.intent}`
    return null
  })
  if (!out || !isIntent(out.intent)) {
    return hint ? { ...hint, answeredBy: "code", hops } : { intent: "log", sure: false, answeredBy: "code", why: "model gave no label", hops }
  }
  // A statement is not a question, whatever the model says: "spent $80 on …" went to Ask (5 calls, 45 s, "I don't
  // know"; `docs/BIM_CHAT_USAGE.md` §9). Ask needs a question mark or a question opener.
  const asks = looksLikeQuestion(text)
  const intent: ChatIntent = out.intent === "ask" && !asks ? "log" : out.intent
  const second = isIntent(out.second) && out.second !== intent && !(out.second === "ask" && !asks) ? out.second : undefined
  return {
    intent,
    ...(second ? { second } : {}),
    sure: out.sure === "high",
    answeredBy: "model",
    why: String(out.why ?? "").slice(0, 80),
    hops,
  }
}
