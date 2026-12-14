/**
 * lib/reference-bimby/read.ts — What a line asks of the Notes BIMBY (pure)
 *
 * Reads five shapes. No stores, no models.
 * - **Keep.** "Remember this: …", "save this for later\n…", "for reference: …", or a pasted page with no words
 *   around it (an answer copied from another chat: several lines, a list or a code block, written to "you").
 * - **Wait.** "Remember this" alone: the next line is the paste.
 * - **Attach.** "Attach that to Brain2", "put this on the Ollama item", "add that to Brain2's notes".
 * - **List / forget.** "What notes have I kept?", "forget the note about ollama".
 * - **Question.** Whether a line asks something, and how well a kept note's words cover it (`coverage`).
 */

import { terms } from "@/lib/doc-ask-bimby/find"

export interface KeepAsk {
  kind: "keep"
  /** The paste, word for word (the lead line taken off). */
  body: string
  /** An item named in the lead ("remember this for brain2:"), to attach to at once. */
  target?: string
  /** True when the line said to keep it; false when it was read as a paste with no words around it. */
  said: boolean
}

export type NotesAsk =
  | KeepAsk
  | { kind: "wait"; target?: string }
  | { kind: "attach"; target: string; source?: string }
  | { kind: "list" }
  | { kind: "forget"; words: string }

const KEEP_VERB = String.raw`(?:please\s+)?(?:can you\s+|could you\s+)?(?:remember|keep|save|store|stash|hold onto|hang onto|file)`
const KEEP_WHAT = String.raw`(?:this|that|the following|all (?:of )?this|these notes?|this info(?:rmation)?|this (?:answer|text|paste|note|convo|conversation|chat|thread))`
const LATER = String.raw`(?:later|reference|future reference|info|a note|notes?|me|now|safekeeping|next time)`

/** "Remember this", "save this for later", "keep this for brain2", "for reference", "fyi". */
const LEAD = new RegExp(
  String.raw`^(?:(?:ok(?:ay)?|hey|hi|bim|so|also)[,\s]+)*(?:${KEEP_VERB}\s+${KEEP_WHAT}(?:\s+(?:for|as|in|on|to|under|with|about)\s+(?:the\s+|my\s+)?(.+?))?|for (?:future )?reference|fyi|reference|info(?:rmation)?|notes? to self|keep in mind)\s*[:\-–—.!]*\s*$`,
  "i",
)

/** "more ideas:", "other options:", "extra notes -": a paste that goes on from one just kept. */
const MORE_LEAD = /^(?:(?:ok(?:ay)?|so|also|and|here(?:'s| are))[,\s]+)*(?:some\s+)?(?:more|other|extra|additional|new)\s+(?:ideas?|notes?|thoughts|options|pitches|episodes?|brainstorm(?:ing)?)\s*[:\-–—.!]*$/i

/** Words after "for" that say when, not which item. */
const NOT_TARGET = new RegExp(String.raw`^${LATER}$`, "i")

function targetOf(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const t = raw
    .replace(/\b(?:for\s+)?(?:later|reference|future reference|next time)\b/gi, " ")
    .replace(/\s+(?:item|project|card|notes?|doc)$/i, "")
    .replace(/^(?:the|my)\s+/i, "")
    .replace(/[\s.,:;!]+$/, "")
    .trim()
  if (!t || NOT_TARGET.test(t) || t.length > 60) return undefined
  return t
}

/** The first line of a message and the rest. A lead may also end at the first colon ("remember this: …"). */
function splitLead(text: string): { lead: string; rest: string } | null {
  const t = text.replace(/^\s+/, "")
  const nl = t.indexOf("\n")
  const colon = t.indexOf(":")
  const cut = colon >= 0 && (nl < 0 || colon < nl) && colon <= 90 ? colon : nl >= 0 && nl <= 140 ? nl : -1
  if (cut < 0) return { lead: t.trim(), rest: "" }
  return { lead: t.slice(0, cut + (cut === colon ? 1 : 0)).trim(), rest: t.slice(cut + 1).trim() }
}

const LINES = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
const FENCE = /```/
const LIST_LINE = /^(?:[-*•]|\d{1,2}[.)])\s+\S/
const HEADISH = /^(?:#{1,4}\s+\S|[A-Z][^.!?]{2,70}:?$|(?:option|step|part)\s+\w{1,3}\b)/i
const RECIPE = /\bingredients?\b[\s\S]*\b(?:steps?|directions|instructions|method)\b/i

/**
 * A long structured page, whoever's voice it is in: 3,000+ characters on 15+ lines with 5+ list lines or 4+
 * headings, and not a run of timed lines. A pitch doc written as "I think …" is still a page. _2026-12-05:_ a 50-item
 * scene list said "I" more than "you", missed `looksLikePaste`, and the recap lane read its "then … after the
 * meeting" as a told day.
 */
export function looksLikePage(text: string): boolean {
  const t = text.trim()
  if (t.length < 3000) return false
  const lines = LINES(t)
  if (lines.length < 15) return false
  const timed = lines.filter((l) => /^(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|^\d{1,2}:\d{2}\b/i.test(l)).length
  if (timed >= 3) return false
  const list = lines.filter((l) => LIST_LINE.test(l)).length
  const heads = lines.filter((l) => HEADISH.test(l) && l.length <= 70).length
  return FENCE.test(t) || list >= 5 || heads >= 4
}

/**
 * A pasted page, not your own words: at least 400 characters on 5 or more lines, with a code block, a list or
 * headings, and written to "you" more than by "I" (an answer copied from another chat or a page). A recipe is left to
 * the kitchen lane, and a run of timed lines ("9am …") is a day told, not a page.
 */
export function looksLikePaste(text: string): boolean {
  const t = text.trim()
  if (t.length < 400) return false
  const lines = LINES(t)
  if (lines.length < 5) return false
  if (RECIPE.test(t)) return false
  const timed = lines.filter((l) => /^(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|^\d{1,2}:\d{2}\b/i.test(l)).length
  if (timed >= 3) return false
  if (looksLikePage(t)) return true
  const shaped = FENCE.test(t) || lines.filter((l) => LIST_LINE.test(l)).length >= 2 || lines.filter((l) => HEADISH.test(l) && l.length <= 70).length >= 2
  if (!shaped) return false
  const you = (t.match(/\byou(?:r|rs|'re|'ll|'d)?\b/gi) ?? []).length
  const me = (t.match(/\b(?:i|i'm|i've|i'll|my|me)\b/gi) ?? []).length
  return you >= 2 && you >= me
}

const ATTACH = new RegExp(
  String.raw`^(?:(?:ok(?:ay)?|yes|yeah|and|also|please|can you|could you)[,\s]+)*(?:attach|add|put|link|pin|save|file|stick)\s+(that|this|it|them|the (?:last )?(?:note|paste|info|doc|answer)|(?:the|my)\s+(.+?)\s+(?:note|paste|info|doc))\s+(?:to|on|onto|under|with|in|into)\s+(?:the\s+|my\s+)?(.+?)\s*[.!]*$`,
  "i",
)

/** A target that is a list, a day or the inbox belongs to the list lanes ("add this to to do today list"). */
const LIST_TARGET = /\b(?:lists?|to ?do|todo|inbox|calendar|today|tomorrow|tonight|groc(?:ery|eries)?|shopping|cart|tracking|log)\b/i

export function readAttach(text: string): { target: string; source?: string } | null {
  const m = ATTACH.exec(text.trim())
  if (!m) return null
  const raw = m[3]!.replace(/(?:'s)?\s+(?:item|project|card|notes?|page|doc)$/i, "").replace(/'s$/i, "").trim()
  if (!raw || raw.length > 60 || LIST_TARGET.test(raw)) return null
  return { target: raw, ...(m[2] ? { source: m[2].trim() } : {}) }
}

const LIST = /^(?:(?:what|which)\s+(?:notes|pastes|things|info)\s+(?:have|did)\s+i\s+(?:kept|saved|pasted|keep|save|paste)|(?:list|show)(?:\s+me)?\s+(?:my\s+)?(?:kept|saved)\s+(?:notes|pastes|info)|(?:my\s+)?(?:kept|saved)\s+notes|bim notes)\s*[?.!]*$/i
const FORGET = /^(?:please\s+)?(?:forget|delete|remove|drop)\s+(?:the|that|my)\s+(?:(?:kept|saved)\s+)?(?:note|paste|info)(?:\s+(?:about|on|for)\s+(.+?))?\s*[.!]*$/i

/** The Notes BIMBY's own shapes, or null. A question about a note is read by `isQuestion` and `coverage` instead. */
export function readNotesAsk(text: string): NotesAsk | null {
  const t = text.trim()
  if (!t) return null
  if (LIST.test(t)) return { kind: "list" }
  const f = FORGET.exec(t)
  if (f) return { kind: "forget", words: (f[1] ?? "").trim() }
  const a = readAttach(t)
  if (a) return { kind: "attach", ...a }

  const split = splitLead(t)
  // "more ideas: <a pasted page>": the rest of a brainstorm already kept. Only a page, so "more ideas: a cameo" goes on.
  if (split && MORE_LEAD.test(split.lead) && (split.rest.length >= 400 || LINES(split.rest).length >= 5)) {
    return { kind: "keep", body: split.rest, said: true }
  }
  if (split) {
    const m = LEAD.exec(split.lead)
    if (m) {
      const target = targetOf(m[1])
      // Only "remember this" / "save this for later" waits for a paste. "info", "fyi" alone are other commands.
      if (!split.rest) return new RegExp(`^(?:\\W*\\w+[,\\s]+)*?${KEEP_VERB}\\s`, "i").test(split.lead) ? { kind: "wait", ...(target ? { target } : {}) } : null
      // "remember this: my gate code is 4412" is a told fact (the `fact` lane); a note here is a page.
      if (split.rest.length >= 80 || LINES(split.rest).length >= 3) return { kind: "keep", body: split.rest, said: true, ...(target ? { target } : {}) }
      return null
    }
  }
  // The pasted page alone, maybe in quotes.
  const bare = t.replace(/^["“'`]\s*/, "").replace(/\s*["”'`]$/, "")
  if (looksLikePaste(bare)) return { kind: "keep", body: bare, said: false }
  return null
}

/**
 * The paste as Markdown for a doc: each line its own paragraph, so a line break typed in chat is not lost
 * ("…when it is shut" and "The catch is …" read as one run-on line). Code blocks and lists stay as they are.
 */
export function pasteMarkdown(body: string): string {
  const out: string[] = []
  let fenced = false
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/\s+$/, "")
    if (/^\s*```/.test(line)) {
      if (!fenced && out.length && out[out.length - 1] !== "") out.push("")
      out.push(line)
      fenced = !fenced
      if (!fenced) out.push("")
      continue
    }
    if (fenced) {
      out.push(line)
      continue
    }
    if (!line.trim()) {
      if (out.length && out[out.length - 1] !== "") out.push("")
      continue
    }
    out.push(line)
    // A list line runs on into the next list line; any other line ends its paragraph.
    if (!LIST_LINE.test(line.trim())) out.push("")
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim()
}

// ---------------------------------------------------------------- the note's title

const QWORD = /^(?:how|what|why|when|where|which|who|whom|whose|can|could|should|would|is|are|do|does|did|will|was|were|any|tell me|explain|help)\b/i

const AUX_LEAD = /^(?:can|could|should|would|is|are|do|does|did|will|was|were)\b/i
const AUX_SUBJECT =
  /^\S+\s+(?:(?:i|you|u|we|they|he|she|it|there|my|your|our|the|a|an|this|that|these|those|any|anything|anyone|someone|something|ollama)\b|\p{Lu})/u

const sentence = (s: string) => {
  const t = s.replace(/^#+\s*/, "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim().replace(/\bi\b/g, "I")
  return t ? t[0]!.toUpperCase() + t.slice(1) : t
}

/** The first line when it is the question the paste answers ("how can i make the ollama server run …"). */
export function questionOf(body: string): string | null {
  const first = LINES(body)[0] ?? ""
  if (first.length > 160 || first.length < 8) return null
  return /\?\s*$/.test(first) || QWORD.test(first) ? sentence(first.replace(/\?*\s*$/, "?")) : null
}

/** A title: the question it answers, else a heading or first line, cut to about 80 characters. */
export function titleOf(body: string): string {
  const q = questionOf(body)
  if (q) return q.length <= 90 ? q : `${q.slice(0, 88).replace(/\s+\S*$/, "")}…`
  const first = sentence(LINES(body).find((l) => !FENCE.test(l)) ?? "Kept note")
  if (first.length <= 80) return first.replace(/[:.]$/, "")
  return `${first.slice(0, 78).replace(/\s+\S*$/, "")}…`
}

// ---------------------------------------------------------------- questions about a note

/** The line asks something: a "?", or it opens like a question ("what were the options …", "remind me …"). */
export function isQuestion(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 300 || t.includes("\n")) return false
  if (/\?\s*$/.test(t)) return true
  // "Did take my meds at 2", "was gonna ask": a helper verb with no subject after it is a told thing, not a
  // question. A question names who or what right after it ("did I", "is the", "was Ada"). 2026-12-13.
  if (AUX_LEAD.test(t) && !AUX_SUBJECT.test(t)) return false
  return QWORD.test(t) || /^(?:remind me|tell me|walk me through|summari[sz]e|recap)\b/i.test(t)
}

/** "that note", "the thing I pasted", "what I saved": the question says it is about a kept note. */
export const NAMES_A_NOTE =
  /\b(?:(?:that|the|my)\s+(?:note|paste|info|doc|answer|thing)\s+(?:i|you|about|on)\b|(?:i|you)\s+(?:saved|kept|pasted|stored|remembered)|(?:what|the thing)\s+i\s+(?:sent|pasted|saved|kept)|in my notes|from my notes)\b/i

/** Words that also mean the same thing in a question and a note. Stems, both ways. */
const ALSO: Record<string, string[]> = {
  mac: ["macbook", "laptop", "imac"],
  macbook: ["mac", "laptop"],
  laptop: ["mac", "macbook"],
  "24/7": ["alway"],
  alway: ["24", "clock"],
  shut: ["clos", "lid"],
  clos: ["shut", "lid"],
  awak: ["sleep"],
  sleep: ["awak"],
  llm: ["ollama", "model"],
  ollama: ["llm"],
  option: ["way", "choic"],
  way: ["option"],
  choic: ["option"],
}

/** Stems of a question's topic words, without repeats. */
/**
 * Words a question uses to ask, not to name a topic: "what are all the different aspects of the … project?", "any other
 * ideas I was going to try if I had time?". On 2026-12-05 two such questions about one album's CDs were answered from a
 * kept note of episode ideas for the same band, on "ideas" and "design" alone.
 */
const VAGUE = new Set(["different", "aspect", "project", "idea", "other", "try", "time", "going", "kind", "sort", "stuff", "any", "all", "need", "done", "left", "remain"])

export function questionTerms(question: string): string[] {
  return [...new Set(terms(question))].filter((w) => !VAGUE.has(w))
}

/**
 * How well a note covers a question: `hits` of the question's topic words appear in the note (a word in the title
 * counts twice), out of `of`. A word may match by `ALSO` ("mac" finds "MacBook").
 */
export function coverage(question: string, note: { title: string; text: string }): { hits: number; of: number; score: number; missedShort?: boolean } {
  const q = questionTerms(question)
  if (!q.length) return { hits: 0, of: 0, score: 0 }
  const body = new Set(terms(note.text))
  const head = new Set(terms(note.title))
  let hits = 0
  let score = 0
  let missedShort = false
  for (const w of q) {
    const alts = [w, ...(ALSO[w] ?? [])]
    const inHead = alts.some((a) => head.has(a))
    const inBody = inHead || alts.some((a) => body.has(a))
    // "cd" finds "cds" and "CD's": a short word matches its plural.
    const shortHit = w.length === 2 && /^[a-z]+$/.test(w) && (head.has(`${w}s`) || body.has(`${w}s`))
    if (inBody || shortHit) hits++
    else if (w.length === 2 && /^[a-z]+$/.test(w)) missedShort = true
    score += inHead ? 2 : inBody || shortHit ? 1 : 0
  }
  return { hits, of: q.length, score, ...(missedShort ? { missedShort } : {}) }
}

/**
 * A note answers a question cold (no note just talked about) when two or more topic words hit and they are at least
 * half the question's, or the question says it is about a kept note and one word hits.
 */
export function strongMatch(question: string, c: { hits: number; of: number; missedShort?: boolean }): boolean {
  if (NAMES_A_NOTE.test(question)) return c.hits >= 1
  // A two-letter topic word ("CD", "TV", "UI") is the most specific word a question has: a note without it is about something else.
  if (c.missedShort) return false
  return c.hits >= 2 && c.hits * 2 >= c.of
}

/**
 * "That's not even brain2, that's a different project, the tide clock app": the note BIM just answered from is
 * not about `notAbout`; `about` is what it is about, when said. Null for any other line. (2026-12-14)
 */
export function readNotAbout(text: string): { notAbout: string; about: string | null } | null {
  const t = text.trim().replace(/\s+/g, " ")
  if (!t || t.length > 300 || /\?\s*$/.test(t)) return null
  const m = /^(?:no+[,.!]?\s+|nope[,.!]?\s+|wrong[,.!]?\s+|actually[,]?\s+)*(?:that'?s|that\s+is|this\s+is|it'?s|it\s+is|that\s+note\s+is|that\s+was)\s+not\s+(?:even\s+)?(?:about\s+|for\s+|from\s+|part\s+of\s+)?(?:the\s+|my\s+)?([\p{L}\p{N}][\p{L}\p{N} ._-]{0,40}?)(?=\s*(?:[,.;!—–-]|\s+(?:that'?s|it'?s|its|it\s+is|but|which|,)\b|$))(.*)$/iu.exec(t)
  if (!m) return null
  const notAbout = m[1]!.trim()
  const rest = m[2] ?? ""
  // "…, the tide clock app which is a separate thing", "it's about tideclock", "that's tideclock".
  const named =
    /\b(?:it'?s|its|that'?s|it\s+is|that\s+is)\s+(?:about\s+|for\s+|from\s+)?(?:a\s+(?:different|separate|other)\s+[\p{L}/ ]+?[,:]\s*)?(?:the\s+|my\s+)?([\p{L}\p{N}][\p{L}\p{N} ._-]{1,40}?)(?=\s*(?:[,.;!]|\s+(?:which|that|it|and|but)\b|$))/iu.exec(rest)?.[1] ??
    /,\s*(?:the\s+|my\s+)?([\p{L}\p{N}][\p{L}\p{N} ._-]{1,40}?)(?=\s*(?:[,.;!]|\s+(?:which|that|it|and|but)\b|$))/iu.exec(rest)?.[1] ??
    null
  const about = named && !/^(?:a\s+)?(?:different|separate|other)\b/i.test(named) ? named.trim() : null
  return { notAbout, about }
}
