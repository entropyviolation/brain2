/**
 * lib/self-ask/read.ts — Which question about yourself is this line? (pure, no model)
 *
 * The first piece of compiled questions (`docs/BRAIN_MODEL_PLAN.md` §13, slice S0). A line is read into a small
 * plan code can run: `important` (rank open To Dos), `putting-off` (what keeps getting pushed), or `when` (a plan
 * of yours: "when am I going home for Christmas"). Only question-shaped lines are read. "I keep putting off X" is a
 * statement and stays with the Overcome BIMBY.
 */

import { asksAboutSelf, stripStrayTail } from "@/lib/ingest/question-shape"
import { PERIOD } from "@/lib/selves/when"
import { templateFor, type QuestionId } from "@/lib/questions/compile"

export type SelfAsk =
  | { kind: "important"; period: "today" | "any" }
  | { kind: "putting-off" }
  /** What you said you would do and has gone quiet. `about` narrows it: "for Ada", "about the merch". */
  | { kind: "forgetting"; about?: string }
  /** Who and what you are waiting on, and what people asked of you. */
  | { kind: "waiting" }
  /** How your expectations came out, by how sure you said you were. */
  | { kind: "predictions" }
  /** "What was I like last December?" (S13): `period` as said, read to a month with `now`. */
  | { kind: "was-like"; period: string }
  /** "What changed since spring?" (S13). */
  | { kind: "changed-since"; period: string }
  /** `verb` as said ("going"), `rest` the words after it ("home for christmas"). */
  | { kind: "when"; verb: string; rest: string }
  /** A compiled question (S5, `lib/questions/`): gifts, forgotten projects, neglected people, lived values. */
  | { kind: "compiled"; id: QuestionId }
  /** The self-sheet (S6, `lib/running-self/`): "what am I like (with Ada)?", "what does my self-sheet say?". */
  | { kind: "sheet"; me?: string }
  /** "What was I just about to do?", "where was I?": the plans in your last few lines, then today's To Do. */
  | { kind: "about-to" }

const OPENER = /^(what|whats|what's|which|show|list|tell me|give me|name|any|anything|where)\b/i

/** A question in any spelling: a `?`, a question word with a helper verb about you, or an asking opener. */
export function questionShaped(text: string): boolean {
  const t = stripStrayTail(text).trim()
  return /\?\s*$/.test(t) || asksAboutSelf(t) || OPENER.test(t)
}

const IMPORTANT = /\b(most important|important|most urgent|urgent|pressing|top priorit\w*|priorit(?:y|ies)|matters? most|biggest)\b/i
const TASKISH = /\b(to ?-?dos?|tasks?|things?|priorit(?:y|ies)|work|do first|should i (?:do|start|work on)|today|right now|this week)\b/i
const PUTTING_OFF = /\b(putting (?:it )?off|put off|been avoiding|am i avoiding|avoiding|procrastinat\w*|pushing off|keep pushing|kept pushing|keep delaying|been delaying|keep skipping|been skipping|keep moving|rolled over|carried over)\b/i
const WHEN = /^(?:when|what day|what date|which day)\s+(?:am i|do i|i'?m|im|will i|are we|do we|is my|am i supposed to)\s+(going|go|leaving|leave|flying|fly|heading|head|travel(?:l?ing)?|driving|drive|coming back|back|visiting|visit|seeing|moving|move)\b\s*(.*)$/i

const FORGETTING = /\b(am i forgetting|have i forgotten|did i forget|i'?m forgetting|i forgot about|slipped my mind|dropped the ball on|let slide|went quiet)\b/i
const SAID_DO = /^what (?:did|have) i (?:say|said|tell you|told you|promise|promised|mention|mentioned) i(?:'d| would| was gonna| was going to| need(?:ed)? to| should| wanted to)(?: do)?\b\s*(.*)$/i
const WAITING = /\b(what am i waiting (?:on|for)|who am i waiting (?:on|for)|who (?:do i owe|owes me)|what do i owe|what (?:did|have) (?:people|others|they|ppl) asked? (?:me|of me)|who asked me)\b/i
const PREDICTIONS = /\b((?:how good are my|how accurate are my|how are my|how often are my) (?:predictions?|guesses|forecasts?|expectations?|hunches|bets)|was i right|am i usually right|how often am i right|how (?:good|accurate) (?:am i|are my guesses))\b/i
// "Who am I?" stays with the Coach BIMBY's notes (`lib/coach-bimby/read.ts`).
const SHEET = /^(?:what am i like|describe me|sum me up|what(?:'s| is| does)\s+(?:on\s+)?my\s+self[- ]?sheets?(?:\s+say)?|(?:show|read)(?: me)? my self[- ]?sheets?)(?:\s+(?:about|for|with|around|on)\s+(.+?))?\s*\??$/i
const ABOUT = /^(?:for|about|with|to|re|regarding)\s+(.+)$/i
// "what was i just about to do?" fell to the executor and was declined as a question (2026-12-05 loop).
const ABOUT_TO = /^(?:so\s+|wait\s+|ok\s+|um+\s+)?(?:(?:what|where)\s+(?:was|were)\s+i\s+(?:just\s+)?(?:about\s+to(?:\s+do)?|going\s+to\s+do|gonna\s+do|doing|up\s+to|at)|where\s+was\s+i|what\s+(?:was|is)\s+(?:i\s+)?next|what\s+was\s+next)\b[\s?!.]*$/i

const WAS_LIKE = /^(?:what|who|how) was i(?: like)?\s+(.+)$/i
const CHANGED = /^(?:what(?:'s| has| have)? changed|what'?s different|how (?:have|did) i change[d]?|how am i different|how have things changed)(?: (?:about|in|with) me)?(?: since| from)\s+(.+)$/i

function aboutOf(rest: string): string | undefined {
  const m = ABOUT.exec(rest.replace(/\?+\s*$/, "").trim())
  return m ? m[1]!.trim() : undefined
}

export function readSelfAsk(text: string): SelfAsk | null {
  const t = stripStrayTail(text).trim().replace(/\s+/g, " ")
  if (!t || t.length > 160 || t.includes("\n")) return null
  // Compiled questions first: "what projects am I forgetting" is a plan over projects, not the loops answer.
  const compiled = questionShaped(t) ? templateFor(t) : null
  if (compiled) return { kind: "compiled", id: compiled }
  const bare = t.replace(/\?+\s*$/, "").trim()
  const was = WAS_LIKE.exec(bare)
  if (was && PERIOD.test(was[1]!.trim().toLowerCase())) return { kind: "was-like", period: was[1]!.trim() }
  const changed = CHANGED.exec(bare)
  if (changed && PERIOD.test(changed[1]!.trim().toLowerCase())) return { kind: "changed-since", period: changed[1]!.trim() }
  const when = WHEN.exec(t.replace(/\?+\s*$/, ""))
  if (when) return { kind: "when", verb: when[1]!.toLowerCase(), rest: when[2]!.trim() }
  if (ABOUT_TO.test(t)) return { kind: "about-to" }
  const sheet = SHEET.exec(t)
  if (sheet) return { kind: "sheet", ...(sheet[1]?.trim() ? { me: sheet[1].trim() } : {}) }
  const saidDo = SAID_DO.exec(t)
  if (saidDo) return { kind: "forgetting", ...(aboutOf(saidDo[1]!) ? { about: aboutOf(saidDo[1]!) } : {}) }
  // Both read as questions with or without a "?": "how good are my predictions", "what am i waiting on".
  if (PREDICTIONS.test(t)) return { kind: "predictions" }
  if (WAITING.test(t)) return { kind: "waiting" }
  if (!questionShaped(t)) return null
  if (FORGETTING.test(t)) {
    const tail = /\b(?:forgetting|forgotten|forget|slide|quiet)\s+(.*)$/i.exec(t)
    const about = tail ? aboutOf(tail[1]!) : undefined
    return { kind: "forgetting", ...(about ? { about } : {}) }
  }
  if (PUTTING_OFF.test(t)) return { kind: "putting-off" }
  if (IMPORTANT.test(t) && TASKISH.test(t)) return { kind: "important", period: /\btoday|right now|this morning|tonight\b/i.test(t) ? "today" : "any" }
  return null
}
