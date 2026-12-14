/**
 * lib/self-ask/read.ts — Which question about yourself is this line? (pure, no model)
 *
 * The first piece of compiled questions (`docs/BRAIN_MODEL_PLAN.md` §13, slice S0). A line is read into a small
 * plan code can run: `important` (rank open To Dos), `putting-off` (what keeps getting pushed), or `when` (a plan
 * of yours: "when am I going home for Christmas"). Only question-shaped lines are read. "I keep putting off X" is a
 * statement and stays with the Overcome BIMBY.
 */

import { asksAboutSelf, stripStrayTail } from "@/lib/ingest/question-shape"

export type SelfAsk =
  | { kind: "important"; period: "today" | "any" }
  | { kind: "putting-off" }
  /** `verb` as said ("going"), `rest` the words after it ("home for christmas"). */
  | { kind: "when"; verb: string; rest: string }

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

export function readSelfAsk(text: string): SelfAsk | null {
  const t = stripStrayTail(text).trim().replace(/\s+/g, " ")
  if (!t || t.length > 160 || t.includes("\n")) return null
  const when = WHEN.exec(t.replace(/\?+\s*$/, ""))
  if (when) return { kind: "when", verb: when[1]!.toLowerCase(), rest: when[2]!.trim() }
  if (!questionShaped(t)) return null
  if (PUTTING_OFF.test(t)) return { kind: "putting-off" }
  if (IMPORTANT.test(t) && TASKISH.test(t)) return { kind: "important", period: /\btoday|right now|this morning|tonight\b/i.test(t) ? "today" : "any" }
  return null
}
