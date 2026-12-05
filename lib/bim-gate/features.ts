/**
 * lib/bim-gate/features.ts — What the gate reads in one BIM chat line
 *
 * Pure. Every feature is a name and a value. The model hashes names into buckets (`model.ts`), so no word list
 * lives in code and a new word needs no change here. Words are cut from the line as given: the caller passes the
 * line with `\secret` spans already removed, as every BIM reader gets it.
 *
 * G1 (`docs/BIM_LEARNED_GATE_PLAN.md` §10) reads the line and the hour only. Lane bids (G2) and the rest of the
 * context (an open question, the last lane) join later as more named features.
 */

export type Feature = readonly [name: string, value: number]

export interface LineContext {
  /** Local hour the line was sent, 0–23, when known. */
  hour?: number
  /**
   * The lane today's first-come order gave the line, when known. A preview of G2's bids: at run time a lane's
   * `claim` will say this without acting. Off unless asked for.
   */
  orderLane?: string
}

const QUESTION_LEAD = /^(what|whats|what's|when|where|who|whos|who's|why|how|which|is|are|am|do|does|did|can|could|should|would|will|have|has)\b/
const URL = /\bhttps?:\/\/\S+|\bwww\.\S+/gi
const MONEY = /\$\s?\d|\b\d+(\.\d+)?\s?(dollars|bucks|usd)\b/i
const CLOCK = /\b\d{1,2}(:\d{2})\s?(am|pm)?\b|\b\d{1,2}\s?(am|pm)\b/i
const DAY_WORD = /\b(today|tonight|yesterday|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|week|weekend)\b/i
const HEADER = /^[a-z0-9][a-z0-9 '&-]{0,24}:\s*\S/i
const AGO = /\b(ago|earlier|just now|rn|right now)\b/i

/** Lowercase words, links and numbers folded to one token each. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(URL, " zzurl ")
    .replace(/\d+([.:,]\d+)*/g, " zznum ")
    .replace(/[’`]/g, "'")
    .split(/[^a-z0-9'$]+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean)
}

function lengthBucket(n: number): string {
  if (n <= 1) return "1"
  if (n <= 3) return "2-3"
  if (n <= 7) return "4-7"
  if (n <= 15) return "8-15"
  if (n <= 40) return "16-40"
  return "41+"
}

function hourBucket(h: number): string {
  if (h < 5) return "night"
  if (h < 12) return "morning"
  if (h < 17) return "afternoon"
  if (h < 22) return "evening"
  return "night"
}

/**
 * The features of one line. Word features: each word, each two-word pair, the first word and first pair, and the
 * first four letters of each word (so "groc" and "grocery" share one). Shape features: length, a question, a link,
 * money, a clock, a day word, a header, more than one sentence. Context: the hour, and the order's lane when given.
 */
export function featuresOf(text: string, ctx: LineContext = {}): Feature[] {
  const out: Feature[] = [["bias", 1]]
  const raw = text.trim()
  const words = wordsOf(raw)
  const seen = new Set<string>()
  const add = (name: string, value = 1) => {
    if (seen.has(name)) return
    seen.add(name)
    out.push([name, value])
  }

  for (const w of words) {
    add(`w:${w}`)
    if (w.length > 4) add(`p:${w.slice(0, 4)}`, 0.5)
  }
  for (let i = 0; i + 1 < words.length; i++) add(`b:${words[i]} ${words[i + 1]}`)
  if (words[0]) add(`^:${words[0]}`)
  if (words[1]) add(`^^:${words[0]} ${words[1]}`)

  add(`len:${lengthBucket(words.length)}`)
  const lower = raw.toLowerCase()
  if (/\?\s*$/.test(raw)) add("s:ends-?")
  else if (raw.includes("?")) add("s:has-?")
  if (QUESTION_LEAD.test(lower)) add("s:question-lead")
  if (raw.match(URL)) add(words.length <= 2 ? "s:bare-link" : "s:link")
  if (MONEY.test(raw)) add("s:money")
  if (CLOCK.test(raw)) add("s:clock")
  if (DAY_WORD.test(raw)) add("s:day-word")
  if (AGO.test(raw)) add("s:ago")
  if (HEADER.test(raw) && !raw.match(/^https?:/i)) add("s:header")
  if (/[.!?]\s+\S/.test(raw) || raw.includes("\n")) add("s:many-sentences")
  if (/^[A-Z0-9 ]{4,}$/.test(raw)) add("s:all-caps")

  if (ctx.hour !== undefined && Number.isFinite(ctx.hour)) add(`h:${hourBucket(ctx.hour)}`)
  if (ctx.orderLane) add(`o:${ctx.orderLane}`, 2)
  return out
}
