/**
 * lib/recall-bimby/parse.ts — Is this line a "what were all the X I ever thought of for Y" question?
 *
 * Pure. A recall question asks back every X you ever said, across all of Brain2: "what were all the merch pieces
 * I was ever thinking about making for Moth Parade?", "list every merch idea", "what are all my Moth Parade merch ideas?".
 * It needs three things: a question or list lead, a recall word (all, every, ever, any, or a thinking / wanting
 * verb), and a known kind (`kinds.ts`). The topic is optional ("for Moth Parade", "Moth Parade merch").
 */

import { kindAsked, type RecallKind } from "./kinds"

export interface RecallAsk {
  kind: RecallKind
  /** "Moth Parade", as typed. Null when the question names no topic. */
  topic: string | null
}

const LEAD = /^(?:(?:so|ok(?:ay)?|hey|bim|um+|and|also)[,\s]+)*(?:what|which|whats|what's|wat|list|show(?:\s+me)?|tell\s+me|give\s+me|find(?:\s+me)?|pull\s+up|gather|compile|remind\s+me(?:\s+of)?|can\s+you\s+(?:list|find|show|tell\s+me|gather|pull\s+up)|do\s+(?:you\s+)?(?:remember|know))\b/i
const RECALL = /\b(?:all|every|ever|any|each|everything)\b|\b(?:thinking|thought|wanted|wanting|want|planning|planned|considering|considered|dreaming|dreamed|dreamt|talked|talking|mentioned|meant|meaning|hoping|hoped|brainstorm(?:ed|ing)?|came\s+up\s+with|had\s+in\s+mind|ideas?)\b/i
/** "for Moth Parade", "about the Lighthouse Film", at the end of the line. */
const FOR_TOPIC = /^.*\b(?:for|about|with|on|of)\s+(?:the\s+)?([\p{L}\p{N}][\p{L}\p{N}' &-]{1,40}?)\s*[?.!]*\s*$/iu
const NOT_TOPIC = /^(?:it|that|this|them|me|us|you|him|her|making|doing|selling|ever|now|later|today|sale|real|sure|myself|ourselves|merch(?:andise)?|swag)$/i

function tidy(s: string): string {
  return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim()
}

export function readRecallAsk(raw: string): RecallAsk | null {
  const text = tidy(raw)
  if (!text || text.length > 200 || text.includes("\n")) return null
  // "merch: hoodie" is a filing, not a question.
  if (/^[^?]{1,30}:\s/.test(text)) return null
  if (!LEAD.test(text) && !/\?\s*$/.test(text)) return null
  if (!RECALL.test(text)) return null
  const kind = kindAsked(text)
  if (!kind) return null
  return { kind, topic: topicIn(text, kind) }
}

/** The topic after "for", else the word right before the kind word ("all my Moth Parade merch ideas"). */
function topicIn(text: string, kind: RecallKind): string | null {
  const after = FOR_TOPIC.exec(text)?.[1]?.trim()
  if (after && !NOT_TOPIC.test(after) && !kind.asked.test(after)) return after.replace(/['\s-]+$/, "")
  const before = new RegExp(`\\b([\\p{L}\\p{N}][\\p{L}\\p{N}'-]+)\\s+(?:${kind.asked.source})`, "iu").exec(text)?.[1]
  if (before && !/^(?:the|my|all|any|every|of|those|these|some|what|which|new|old|band|our|your)$/i.test(before)) return before
  return null
}
