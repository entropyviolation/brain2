/**
 * lib/record-summary/read.ts — Whether a line asks for one record's summary, or adds to the one just given (pure)
 *
 * "Summarize Ada Lovelace from the graph" names a record. A list summary ("summarize my cooking ideas list")
 * does not. The line after a summary, when it states something, is an addition to that record.
 */

import { readAboutWords } from "@/lib/memory-graph/about"

const LEAD = /^(?:please\s+)?(?:summari[sz]e|sum up|give me (?:a |the )?(?:short |brief )?(?:summary|rundown) of)\s+/i
const GRAPH = /\s*\b(?:from|on|in)\s+(?:the\s+|my\s+)?(?:memory\s+)?graph\b[.!?]*$/i
const QUESTION =
  /^(?:who|what|when|where|why|how|which|can|could|would|should|do|does|did|is|are|was|were|tell me|show me|summarize|summari[sz]e|sum up|pull up|open|list|give me)\b/i
const ACK = /^(?:thanks|thank you|thx|ok|okay|k|cool|nice|great|got it|yes|yeah|yep|no|nope|nah)[.!]?$/i

/** The record a summary line names, or null when the line is not that ask. */
export function readSummaryAsk(raw: string): { name: string } | null {
  const text = raw.replace(/\s+/g, " ").trim()
  if (!text || text.length > 240) return null
  if (/\blists?\b/i.test(text)) return null
  let name = ""
  if (LEAD.test(text)) name = text.replace(LEAD, "")
  else {
    const about = readAboutWords(text)
    if (!about) return null
    name = about
  }
  name = name.replace(GRAPH, "").replace(/[.!?]+$/, "").replace(/^(?:the|my)\s+/i, "").trim()
  if (name.length < 2 || name.length > 80) return null
  return { name }
}

/**
 * A follow-up that adds to or corrects the record just summarized: a statement, not a new question,
 * a thanks, or a command ("log:", "Tell BIM about …").
 */
export function readsAsRecordEdit(raw: string): boolean {
  const t = raw.trim()
  if (t.length < 8 || t.length > 2000) return false
  if (ACK.test(t)) return false
  if (t.includes("?")) return false
  if (QUESTION.test(t)) return false
  if (/^[a-z]{2,16}:/i.test(t)) return false
  if (/^tell\s+(?:bim\s+)?about\b/i.test(t)) return false
  return true
}
