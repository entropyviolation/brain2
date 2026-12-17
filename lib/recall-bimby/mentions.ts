/**
 * lib/recall-bimby/mentions.ts — "What did I write about the kiln controller this week?": every sentence that names it
 *
 * The other recall shape (`parse.ts`) needs a known kind (merch pieces). This one needs only a topic: "what did I
 * write / say / note about X", "what have I said about X lately", "were there any other ideas I was going to try for
 * X". Every source (`run.ts`: your BIM lines, items, to-dos, logs, docs) is cut into sentences; a sentence that holds
 * every topic word (a plural matches its singular) is a mention. An "ideas … try" question keeps the sentences that
 * sound like an idea first ("maybe", "try", "if there's time", "could", "idea"). Newest first, with the place and day.
 *
 * Pure. Added 2026-12-14: the nightly loop found both questions declined as "needs LLM on".
 */

import { plainText, sentences, type RecallSource } from "./gather"

export interface MentionAsk {
  topic: string
  /** Words the sentence must hold, folded and singular. */
  words: string[]
  /** First moment counted; null for all time. */
  from: Date | null
  span: string | null
  /** The question asks for ideas to try, so idea-like sentences go first. */
  ideas: boolean
}

const WROTE =
  /^(?:(?:so|ok(?:ay)?|hey|bim)[,\s]+)*(?:what|which)\s+(?:did|have|had)\s+i\s+(?:ever\s+)?(?:write|written|wrote|say|said|note|noted|jot(?:ted)?\s+down|log|logged|put\s+down|mention|mentioned|type|typed|tell\s+you|told\s+you)\s+(?:down\s+)?(?:about|on|re|regarding)\s+(.{2,60}?)\s*[?.!]*$/i
const IDEAS =
  /^(?:(?:so|ok(?:ay)?|hey|bim)[,\s]+)*(?:were|are|was)\s+there\s+(?:any\s+)?(?:other\s+|more\s+)?ideas?\s+(?:that\s+)?i\s+(?:was|am|were)\s+(?:going\s+to|gonna|planning\s+to|meaning\s+to|wanting\s+to)\s+(?:try|do|use|make)\s+(?:for|on|with)\s+(.{2,60}?)\s*[?.!]*$/i
const STOP = new Set(["the", "a", "an", "my", "our", "these", "those", "this", "that", "some", "all", "any", "of", "for", "and", "to", "in", "on", "with", "i", "me"])
const IDEA_LIKE = /\b(?:idea|ideas|try|trying|maybe|might|could|if\s+(?:there'?s|i\s+have)\s+(?:extra\s+)?time|option|options|want\s+to|wanna|thinking)\b/i
const WINDOW = /\s+(today|this\s+week|this\s+month|last\s+week|lately|recently|this\s+year)$/i
const INNER_TIME = /\s+if\s+i\s+(?:had|have)\s+(?:the\s+)?time$|\s+(?:later|eventually)$/i

const fold = (w: string) => w.toLowerCase().replace(/[’']s$/, "").replace(/(?<=[a-z]{3})s$/, "")

function windowStart(span: string, now: Date): Date {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const s = span.toLowerCase().replace(/\s+/g, " ")
  if (s === "today") return day
  if (s === "this month") return new Date(now.getFullYear(), now.getMonth(), 1)
  if (s === "this year") return new Date(now.getFullYear(), 0, 1)
  if (s === "last week") return new Date(day.getTime() - 13 * 86_400_000)
  return new Date(day.getTime() - 6 * 86_400_000)
}

export function readMentionAsk(raw: string, now: Date): MentionAsk | null {
  const text = raw.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim()
  if (!text || text.length > 200 || text.includes("\n")) return null
  const m = WROTE.exec(text) ?? IDEAS.exec(text)
  if (!m) return null
  let topic = m[1]!.replace(INNER_TIME, "").trim()
  const w = WINDOW.exec(topic)
  const span = w ? w[1]!.toLowerCase().replace(/\s+/g, " ") : null
  if (w) topic = topic.slice(0, w.index).trim()
  topic = topic.replace(/^(?:the|my|these|those|this|that)\s+/i, "")
  const words = [...new Set((topic.match(/[\p{L}\p{N}]+/gu) ?? []).map(fold).filter((x) => x.length >= 2 && !STOP.has(x)))]
  if (!words.length || /^(?:it|that|this|them|me|you)$/i.test(topic)) return null
  return { topic, words, from: span ? windowStart(span, now) : null, span, ideas: IDEAS.test(text) }
}

export interface MentionHit {
  where: string
  title?: string
  at: Date | null
  quote: string
}

/** Sentences that hold every topic word, newest first, one per sentence said. */
export function gatherMentions(ask: MentionAsk, sources: readonly RecallSource[]): { hits: MentionHit[]; read: number } {
  const seen = new Set<string>()
  const hits: (MentionHit & { idea: boolean })[] = []
  let read = 0
  for (const s of sources) {
    if (ask.from && (!s.at || s.at < ask.from)) continue
    read++
    for (const sent of sentences(plainText(s.text))) {
      const tokens = new Set((sent.match(/[\p{L}\p{N}]+/gu) ?? []).map(fold))
      if (!ask.words.every((w) => tokens.has(w))) continue
      const key = sent.toLowerCase().replace(/\W+/g, " ").trim()
      if (seen.has(key)) continue
      seen.add(key)
      const quote = sent.length > 220 ? `${sent.slice(0, 218)}…` : sent
      hits.push({ where: s.where, ...(s.title ? { title: s.title } : {}), at: s.at, quote, idea: IDEA_LIKE.test(sent) })
    }
  }
  hits.sort((a, b) => (ask.ideas ? Number(b.idea) - Number(a.idea) : 0) || (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
  return { hits: hits.map(({ idea: _, ...h }) => h), read }
}
