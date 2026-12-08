/**
 * lib/ingest/bim-fanout.ts — one line, several readers, one merge (the Fan-out step)
 *
 * The lane ladder (`bim-lanes.ts`) gives a line to the first lane that claims it. A long line with several kinds of
 * thing in it ("the iOS app is slow, about to make a latte, I need to add cinnamon to the grocery list, really need
 * to start cleaning") then loses every part but the one that lane reads. Fan-out reads the line with several
 * readers at once instead, merges what they claim, and hands each part to the lane that files it.
 *
 * 1. `splitClauses`: the line cut into clauses (sentences, "also", "then", "AND", bullets, and before "need to",
 *    "about to", "gonna"). Nothing inside brackets or quotes is cut.
 * 2. `readClaims`: every reader in `FAN_READERS` reads every clause. A reader is the gate an existing lane already
 *    uses (`looksLikeFoodLog`, `looksLikeReport`, `readDayStream`, the kitchen and mark shapes), so a part is
 *    claimed only when the lane that will file it would take it. Each claim says why.
 * 3. `mergeClaims`: one owner per clause. The more specific reader wins a contested clause (grocery beats a plain
 *    to-do), a few pairs may share one (a list and a note about the same thing), and the Report BIMBY keeps the
 *    meals and blocks it reads itself, so the Food BIMBY does not file them twice. Claims of one reader are joined
 *    by its rule, sends that come out the same are kept once, and every loser is kept with the reason it lost.
 * 4. Clauses nobody claimed are kept as one `log:` line, so no words are dropped.
 *
 * `planFanout` returns null unless the line really has more than one kind of thing in it: parts from two different
 * readers (a to-do and a want count as one kind). A line of one kind goes down the ladder whole, as before. Pure: no stores, no models. `bim-chat.ts` (lane `fanout`) runs the parts.
 */

import { looksLikeFoodLog } from "@/lib/food-bimby/read"
import { looksLikeReport } from "@/lib/report-bimby/parse"
import { readDayStream, type GrammarPiece } from "./bim-grammar"
import { gatherContext, readWish, type GatherContext } from "./bim-gather"
import { readPatterns, type PatternHit } from "@/lib/thought-patterns/patterns"

/** What a part is. The grammar kinds keep their own names so a trace says "todo", not "grammar". */
export type FanAspect = "grocery" | "list" | "note" | "brain2" | "ask" | "wait" | "timed" | "wish" | "money" | "report" | "food" | "todo" | "want" | "intake" | "activity" | "habit"

/** Where a part goes: one lane's body (falling back to the whole ladder), the ladder itself, or one executor command. */
export type FanVia = { lane: "kitchen" | "food" | "report" | "grammar" | "mark" | "money" | "remind" } | { ladder: true } | { command: true }

export interface FanClaim {
  reader: FanAspect
  /** The clauses this reader owns (indices into the clause list). */
  clauses: number[]
  /** Clauses read only as context ("add this to …" needs the line before it). Never contested, never left over. */
  context: number[]
  /** What the reader pulled out (a grocery item), when it is not the clause itself. */
  item?: string
  /**
   * The claim reaches over unclaimed neighbours once the merge knows who owns what: `back` for "add to christmas
   * list" (the thing is the lines before), `forward` for "FLAG BRAIN2:" (the flag runs on).
   */
  extend?: "back" | "forward"
  score: number
  why: string
}

export interface FanPart {
  aspect: FanAspect
  clauses: number[]
  /** The words sent on: a clause, clauses joined, or a command such as `add to grocery list: cinnamon`. */
  send: string
  via: FanVia
  /** Every reason behind the part, one per claim merged into it. */
  why: string[]
}

export interface FanDrop {
  reader: FanAspect
  clause: number
  lostTo: FanAspect | "same"
  why: string
}

export interface FanPlan {
  clauses: string[]
  claims: FanClaim[]
  parts: FanPart[]
  /** The clauses nobody claimed, as one `log:` command; null when nothing is left. */
  rest: string | null
  dropped: FanDrop[]
  /** Who, where, what was going on, wishes and force: what no lane files (`bim-gather.ts`). */
  context: GatherContext
  /** Thought patterns read from the whole line, for the ledger. */
  patterns: PatternHit[]
}

// ---------------------------------------------------------------- 1. clauses

/** Where a clause may start inside a sentence: a new intention ("I need to", "really really need to", "about to", "gonna"). */
const STARTER =
  /(?<!\b(?:stuff|things?|what|everything|anything|something|all|that|which|who|me|you|us|them|him|her|it|i|i'm|im|guess|suppose|spose|figure|think)\s)\b(?:(?:i|i'm|im|i am)\s+)?(?:(?:really|rea+l+y+|so|just|still|def(?:initely)?|prob(?:ably)?)\s+)*(?:needs?\s+to|have\s+to|gotta|about\s+to|gonna|going\s+to)(?=\s+[a-z])/gi
const CONNECTOR = /\s+(?:and\s+then|and\s+also|also+|plus|then|aa+nd)\s+/gi
const SUBJECT = String.raw`(?:i|i've|ive|i'm|im|we|we've|they|he|she|\p{L}{2,}'s)\s+\p{L}`
/** ", and I've been …", ", we all …": a comma before a new subject. */
const NEW_SUBJECT = new RegExp(String.raw`,\s+(?:(?:and|but|so)\s+)?(?=${SUBJECT})`, "giu")
/** "(Ada's been over for a while …": an aside that is a sentence of its own. "($99/year)" is not cut. */
const ASIDE = new RegExp(String.raw`\s*\((?=(?:i|i've|ive|we|they|he|she|\p{L}{2,}'s)\s+\p{L}+\s+\p{L}+\s+\p{L}+)`, "giu")
/** "(Ada give me the login)": an aside that asks someone for a thing is a clause of its own (`readAskOf`). */
const ASK_ASIDE = /\s*\((?=\p{L}{2,}\s+(?:pls\s+|please\s+)?(?:give|send)\s+me\b)/giu
/** "… I was scrolling now working on brain2": a mid-line "now" before what is going on now. */
const NOW_DOING = /(?<=\S\s+\S+)\s+(?=now\s+(?:working|\p{L}+ing)\b)/giu
/** "… and a i had a snack": "and" before a new subject with a done verb. */
const AND_SUBJECT = /\s+and\s+(?:a\s+)?(?=(?:i|we)\s+(?:had|ate|got|was|were|went|did|made|took|smoked|drank|just|also)\b)/gi
const LEAD_WORD = /^(?:(?:also+|plus|and|but|then|aa+nd|ok(?:ay)?|anyway)\b[\s,:-]*)+/i

/** Index ranges inside a matched (…) or "…" pair. An unclosed bracket guards nothing. */
function guardedAt(text: string): boolean[] {
  const guard = new Array<boolean>(text.length + 1).fill(false)
  const mark = (a: number, b: number) => {
    for (let i = a + 1; i <= b; i++) guard[i] = true
  }
  const open: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") open.push(i)
    else if (text[i] === ")" && open.length) mark(open.pop()!, i)
  }
  for (const m of text.matchAll(/["“][^"”\n]{1,400}["”]/g)) mark(m.index!, m.index! + m[0].length - 1)
  return guard
}

/** The line cut into clauses, in order. Empty clauses and bare connectors are left out. */
export function splitClauses(raw: string): string[] {
  const text = raw.replace(/[ \t]+/g, " ").replace(/\r/g, "").trim()
  if (!text) return []
  const guard = guardedAt(text)
  const cuts: { at: number; skip: number }[] = []
  const add = (at: number, skip: number) => {
    if (at > 0 && at < text.length && !guard[at]) cuts.push({ at, skip })
  }
  for (const m of text.matchAll(/\s*\n+\s*/g)) add(m.index!, m[0].length)
  for (const m of text.matchAll(/[.!?]+(?=\s)/g)) add(m.index! + m[0].length, 0)
  for (const m of text.matchAll(/;\s*/g)) add(m.index!, m[0].length)
  for (const m of text.matchAll(/\s[*•^]\s*|\s\d{1,2}[.)]\s/g)) add(m.index!, m[0].length)
  for (const m of text.matchAll(CONNECTOR)) add(m.index!, m[0].length)
  for (const m of text.matchAll(/\s+AND\s+/g)) add(m.index!, m[0].length)
  for (const m of text.matchAll(STARTER)) add(m.index!, 0)
  // A told line runs on with commas and asides: "(Ada's been over a while, and I've been in the bedroom (they're
  // working) I was scrolling now working on brain2, we all smoked … and a i had a snack". Each new subject is a cut.
  for (const m of text.matchAll(NEW_SUBJECT)) add(m.index!, m[0].length)
  for (const m of text.matchAll(ASIDE)) add(m.index!, m[0].length)
  for (const m of text.matchAll(ASK_ASIDE)) add(m.index!, m[0].length)
  // "finished to a stopping point, wait for ada to pick one, export those": the wait is a step of its own.
  for (const m of text.matchAll(/,\s+(?=(?:then\s+|so\s+)?wait(?:ing)?\s+(?:for|on|till|until)\s)/gi)) add(m.index!, m[0].length)
  for (const m of text.matchAll(/\)\s+(?=I\s)/g)) add(m.index! + 1, m[0].length - 1)
  for (const m of text.matchAll(NOW_DOING)) add(m.index!, m[0].length)
  for (const m of text.matchAll(AND_SUBJECT)) add(m.index!, m[0].length)
  cuts.sort((a, b) => a.at - b.at)
  const out: string[] = []
  let from = 0
  for (const c of cuts) {
    if (c.at < from) {
      from = Math.max(from, c.at + c.skip)
      continue
    }
    out.push(text.slice(from, c.at))
    from = c.at + c.skip
  }
  out.push(text.slice(from))
  return out.map(tidy).filter((c) => /[\p{L}\d]/u.test(c))
}

function tidy(clause: string): string {
  const opens = (clause.match(/\(/g) ?? []).length
  const closes = (clause.match(/\)/g) ?? []).length
  if (opens > closes) clause = clause.replace(/^\s*\(/, "")
  if (closes > opens) clause = clause.replace(/\)\s*$/, "")
  return clause
    .replace(/^[\s*•^,;:-]+/, "")
    .replace(/^\d{1,2}[.)]\s+/, "")
    .replace(LEAD_WORD, "")
    .replace(/[\s,;:-]+$/, "")
    // "… no prob with entropy but" / "i also want to": a cut before "also" or a new subject leaves the joining word behind.
    .replace(/[\s,]+(?:but|and|so|or)$/i, "")
    .trim()
}

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length
/** A clause with nothing to keep: "ugh", "lol", "idk", "ok". */
const FILLER = /^(?:u+g+h+|lo+l+|idk|ok(?:a+y+)?|k|yay+|wo+w+|oo+p+s?|hmm+|whatever|anyway|lmao+|haha+)[\s!.?]*$/i

// ---------------------------------------------------------------- 2. readers

/** "add this to …", "ate it": the clause needs the one before it to be read. */
const POINTS_BACK = /^(?:(?:add|put)\s+(?:(?:this|that|it|these|those|them)\s+)?(?:to|on)\b|.*\b(?:ate|eat|had|loved?)\s+(?:it|them|this|that)\b)/i

const GROCERY = /\b(?:add|put|get)\s+(.+?)\s+(?:to|on)\s+(?:the\s+|my\s+)?groc(?:ery|eries|s)?(?:\s+list)?\b/i
const LIST = /\b(?:add|put)\s+(?:(.+?)\s+)?(?:to|on)\s+(?:the\s+|my\s+|a\s+)?([\p{L}\d'’ ]{2,40}?)\s+list\b/iu
const PRONOUN = /^(?:this|that|it|these|those|them)$/i
const NOTE = /^(?:(?:pls|please)\s+)?(?:note|mark|jot)\s+(?:it\s+)?(?:down\s+)?(?:that|this)\s+\S/i
const SPENT = /\b(?:spent|paid|bought\b.*\bfor|cost\s+me|was)\s+\$?\d+(?:\.\d{1,2})?\b|\$\d+(?:\.\d{1,2})?\s+(?:on|for)\b/i
/** The app itself, and a bug or a wish about it. Both are needed unless Brain2 is flagged by name. */
const APP = /\b(?:brain2|bim(?:\s+chat)?|ios\s+app|iphone\s+app|the\s+app|keyboard|keypad|autoscroll|auto\s+scroll|scroll\s*bar|ui|interface|menu|settings|font|button)\b/i
const ISSUE =
  /\b(?:bug|crash\w*|collaps\w*|glitch\w*|flicker\w*|lag\w*|slow|unresponsive|broken|gone|missing|not\s+working|is\s*n'?t\s+(?:really\s+)?working|does\s*n'?t\s+work|fix|should|maybe\s+make|wish|annoying|jank\w*|redesign)\b/i
const FLAGGED = /\bflag\s+brain2\b|^brain2\b/i

/** A past-tense verb: a clause that could be part of a told day. */
const PAST = /\b(?:[a-z]{3,}ed|went|got|ate|had|woke|fell|slept|took|came|left|made|saw|met|did|drove|ran|bought|sat|chilled|showered)\b/i
const stories = new WeakMap<readonly string[], boolean>()
/** The whole line, read as one report. Kept per clause list so every clause asks once. */
function storyOf(all: readonly string[]): boolean {
  let hit = stories.get(all)
  if (hit === undefined) stories.set(all, (hit = looksLikeReport(all.join(". "))))
  return hit
}

/** "gonna hop in shower", "about to make a latte": a start the day-stream grammar only reads once it has begun. */
const SOON = /\b(?:about\s+to|gonna|going\s+to)\s+(hop|get|jump|make|making|cook|cooking|bake|baking|start)\s+(?:in(?:to)?\s+)?(?:the\s+|a\s+|an\s+|some\s+)?(.+)/i
function readSoon(c: string): { score: number; item: string; why: string } | null {
  const m = SOON.exec(c)
  if (!m) return null
  const cooks = /^(?:make|making|cook|cooking|bake|baking)$/i.test(m[1]!)
  const what = cooks ? "cooking" : m[2]!.split(/\s+(?:because|cause|bc|cuz|and|then|so|for)\b/i)[0]!.replace(/[\s.!,]+$/, "")
  if (!what || what.split(/\s+/).length > 4) return null
  return { score: 0.7, item: `starting ${what}`, why: `about to start (“${m[0].trim().slice(0, 40)}”)` }
}

// ---------------------------------------------------------------- status-line readers (2026-12-05)
// A work update says what waits on whom and when: "(ada give me the login)", "wait for ada to pick one, export it",
// "waiting for 5:30 to update the build". Each was left in one "Logged" blob; now each is a To Do or a reminder.

const NOT_ASKER = /^(?:pls|please|just|can|could|would|will|you|u|they|he|she|someone|somebody|nobody|it|that|this|then|and|but|so|or|to|i|we|me|lemme|let)$/i
const ASK_OF = /^\(?\s*(\p{L}{2,})\s+(?:pls\s+|please\s+)?(?:give|send)\s+me\s+(?:the\s+|my\s+|a\s+|an\s+|your\s+|their\s+|our\s+)?([^()?!.]{2,60}?)[\s)?!.]*$/iu

/** "ada give me the wifi password": a thing to get from someone. Null when the first word is not a name. */
export function readAskOf(clause: string): { who: string; what: string } | null {
  const m = ASK_OF.exec(clause.trim())
  if (!m || NOT_ASKER.test(m[1]!)) return null
  const who = m[1]!.toLowerCase()
  return { who: who[0]!.toUpperCase() + who.slice(1), what: m[2]!.trim() }
}

const WAIT_THEN = /\bwait(?:ing)?\s+(?:for|on)\s+(\p{L}.{1,59}?)\s+to\s+(.{3,80}?)\s*[,;]\s*(?:then\s+|and\s+(?:then\s+)?)?(\p{L}.{2,59}?)[\s.!]*$/iu

/** "wait for ada or all of them to tell me which they like best, export those": the step, and what it waits on. */
export function readWaitThen(clause: string): { who: string; until: string; then: string } | null {
  const m = WAIT_THEN.exec(clause.trim())
  if (!m || /^\d/.test(m[1]!)) return null
  const then = m[3]!.trim()
  if (then.split(/\s+/).length > 10 || /^(?:i|we|they|he|she|it)\b/i.test(then)) return null
  return { who: m[1]!.trim(), until: m[2]!.trim(), then }
}

const CLOCK_AT = String.raw`\d{1,2}(?::\d{2})?\s*(?:am|pm)?`
const WAIT_CLOCK = new RegExp(String.raw`\b(?:wait(?:ing)?\s+(?:for|till|until|til)|at)\s+(${CLOCK_AT})\s+(?:to|then)\s+(\p{L}.{2,79}?)(?:\s+so\s+(?:that\s+)?(?:i|we)\b.*)?[\s.!]*$`, "iu")

/** "more waiting for 5:30 to update 3dcd so i can use it": a step that waits on a clock time. */
export function readWaitClock(clause: string): { at: string; what: string } | null {
  const m = WAIT_CLOCK.exec(clause.trim())
  if (!m) return null
  const [h, min = "0"] = m[1]!.replace(/\s*(?:am|pm)$/i, "").split(":")
  if (Number(h) > 23 || Number(min) > 59) return null
  return { at: m[1]!.replace(/\s+/g, ""), what: m[2]!.trim() }
}

/** "and also add texture to the rails": a bare step right after a wish is more of the same wish. */
const WISH_STEP = /^(?:maybe\s+)?(?:add|try|make|fix|redo|change|tweak|put|use|finish|test)\b/i
const ASIDE_NOW = /\s*\([^()]*\b(?:btw|currently|rn|right now)\b[^()]*\)/gi
function wishGoesOn(c: string, i: number, all: readonly string[]): { what: string } | null {
  if (i === 0 || !WISH_STEP.test(c) || !readWish(all[i - 1]!)) return null
  const what = c.replace(ASIDE_NOW, "").replace(/[\s.!]+$/, "").trim()
  return what.split(/\s+/).length >= 2 ? { what } : null
}

/**
 * "need to make the mockups and submit also submit cds": a bare step right after a To Do is another To Do, on the same
 * day as the one before. Not a clause with its own subject ("it was fun"), a gerund, or a past tense.
 */
const NOT_STEP = /^(?:i|i'?m|im|i'?ve|ive|we|you|u|he|she|they|it|it'?s|its|this|that|there|the|a|an|my|our|so|but|or|and|then|was|were|is|are|been|had|just|maybe|lol|ok(?:ay)?|yes|no|not|\p{L}+ing|\p{L}+ed|\p{L}+'s)$/iu
export function todoGoesOn(c: string, i: number, all: readonly string[]): { what: string } | null {
  if (i === 0 || /\?\s*$/.test(c) || readDayStream(c)) return null
  const first = c.trim().split(/\s+/)[0] ?? ""
  if (!/^\p{L}{2,}$/u.test(first) || NOT_STEP.test(first) || words(c) < 2 || words(c) > 14) return null
  const before = readDayStream(all[i - 1]!)?.find((p) => p.kind === "todo")
  if (!before || before.kind !== "todo") return null
  const read = readDayStream(`need to ${c}`)?.[0]
  if (!read || read.kind !== "todo") return null
  const day = before.dayOffset === 1 ? " tomorrow" : before.dayOffset === 0 ? " today" : ""
  return { what: `need to ${c.replace(/[\s.!]+$/, "")}${day}` }
}

const GRAMMAR_ASPECT: Partial<Record<GrammarPiece["kind"], FanAspect>> = { todo: "todo", want: "want", intake: "intake", start: "activity", stop: "activity", habit: "habit" }

interface Reader {
  id: FanAspect
  /** How claims of this reader become parts: all into one, neighbours into one, or each its own. */
  join: "all" | "adjacent" | "never"
  via: FanVia
  read(clause: string, i: number, all: readonly string[]): Omit<FanClaim, "reader" | "clauses" | "context"> & { context?: number[] } | null
  /** The words a part of this reader sends on. */
  build(texts: string[], items: string[]): string
}

const joined = (texts: string[]) => texts.map((t) => t.replace(/[\s.]+$/, "")).join(". ")
const backTo = (clause: string, i: number) => (i > 0 && POINTS_BACK.test(clause) ? [i - 1] : [])
const withContext = (clause: string, i: number, all: readonly string[]) => backTo(clause, i).map((j) => all[j]!).concat(clause).join(". ")

/**
 * The readers, most specific first. A score is how sure a reader is that a clause is its kind and no other's; on
 * a contested clause the higher score wins, and on a tie the reader higher in this list.
 */
export const FAN_READERS: readonly Reader[] = [
  {
    id: "grocery",
    join: "all",
    via: { lane: "kitchen" },
    read: (c) => {
      const m = GROCERY.exec(c)
      const item = m?.[1]?.replace(/^(?:some|more|a|an)\s+/i, "").trim()
      return item && !PRONOUN.test(item) ? { item, score: 0.95, why: `names the grocery list (“${item}”)` } : null
    },
    build: (_t, items) => `add to grocery list: ${[...new Set(items)].join(", ")}`,
  },
  {
    id: "list",
    join: "never",
    via: { ladder: true },
    read: (c, i) => {
      const m = LIST.exec(c)
      if (!m || /^(?:the\s+)?groc/i.test(m[2]!.trim())) return null
      const back = !m[1] || PRONOUN.test(m[1].trim())
      if (back && i === 0) return null
      return { score: 0.9, why: `names a list (“${m[2]!.trim()} list”)${back ? ", and the thing is in the lines before" : ""}`, ...(back ? { extend: "back" as const } : {}) }
    },
    build: (texts) => joined(texts),
  },
  {
    id: "note",
    join: "never",
    via: { lane: "mark" },
    read: (c) => (NOTE.test(c) ? { score: 0.9, why: "starts “note that”" } : null),
    build: (texts) => texts.join(" "),
  },
  {
    id: "brain2",
    join: "adjacent",
    via: { command: true },
    read: (c) => {
      if (FLAGGED.test(c)) return { score: 0.95, why: "flags Brain2 by name, and the flag runs on", extend: "forward" }
      const app = APP.exec(c)
      const issue = ISSUE.exec(c)
      return app && issue ? { score: 0.85, why: `about the app (“${app[0]}”) and a bug or wish (“${issue[0]}”)` } : null
    },
    build: (texts) => `brain2: ${joined(texts.map((t) => t.replace(/^.*?\bflag\s+brain2\b\s*:?\s*/i, "")))}`,
  },
  {
    id: "ask",
    join: "never",
    via: { command: true },
    read: (c) => {
      const a = readAskOf(c)
      return a ? { score: 0.85, item: `get ${a.what} from ${a.who}`, why: `asks ${a.who} for something (“${a.what}”)` } : null
    },
    build: (_t, items) => `todo today: ${items[0] ?? ""}`,
  },
  {
    id: "wait",
    join: "never",
    via: { command: true },
    read: (c) => {
      const w = readWaitThen(c)
      return w ? { score: 0.8, item: `${w.then} once ${w.who} ${w.until}`, why: `a step that waits on ${w.who} (“${w.then}”)` } : null
    },
    build: (_t, items) => `todo today: ${items[0] ?? ""}`,
  },
  {
    id: "timed",
    join: "never",
    via: { lane: "remind" },
    read: (c) => {
      const t = readWaitClock(c)
      return t ? { score: 0.85, item: `remind me at ${t.at} to ${t.what}`, why: `waits for ${t.at} (“${t.what}”)` } : null
    },
    build: (_t, items) => items[0] ?? "",
  },
  {
    // "would really really like to go get ice cream with Ada": a wish to do something, kept as a plan so the
    // follow-through can ask how it went. A thing to buy stays the grammar's want.
    id: "wish",
    join: "never",
    via: { command: true },
    read: (c, i, all) => {
      const w = readWish(c)
      if (w) return { score: 0.8, item: w.what, why: `a wish to do something (“${w.what}”)` }
      const more = wishGoesOn(c, i, all)
      return more ? { score: 0.75, item: more.what, why: `more of the wish before it (“${more.what.slice(0, 40)}”)` } : null
    },
    build: (_t, items) => `note: planned: ${items[0] ?? ""}`,
  },
  {
    id: "money",
    join: "never",
    via: { lane: "money" },
    read: (c) => {
      const m = SPENT.exec(c)
      return m ? { score: 0.85, why: `a spend (“${m[0].trim()}”)` } : null
    },
    build: (texts) => joined(texts),
  },
  {
    id: "report",
    join: "all",
    via: { lane: "report" },
    // The whole story first: "showered and then fell asleep and then woke up around 1 … got fish around 2" is one
    // report, and its plain clauses ("showered") are part of it. A clause that reads as a report alone is surer.
    read: (c, _i, all) => {
      if (words(c) < 2 || /\?\s*$/.test(c)) return null
      if (looksLikeReport(c)) return { score: 0.8, why: "tells what was done, and when (the Report BIMBY's reading)" }
      if (!PAST.test(c) || !storyOf(all)) return null
      return { score: 0.6, why: "part of a told day the Report BIMBY reads whole" }
    },
    build: (texts) => joined(texts),
  },
  {
    id: "food",
    join: "all",
    via: { lane: "food" },
    read: (c, i, all) => {
      const read = withContext(c, i, all)
      if (!looksLikeFoodLog(read)) return null
      return { score: 0.75, why: "names eating and foods (the Food BIMBY's reading)", context: backTo(c, i) }
    },
    build: (texts) => joined(texts),
  },
  // The day-stream grammar, one clause at a time: to-dos, wants, intakes, starts and stops, habits done.
  ...(["todo", "want", "intake", "activity", "habit"] as const).map(
    (id): Reader => ({
      id,
      join: "never",
      via: { lane: "grammar" },
      read: (c, i, all) => {
        const pieces = readDayStream(c)
        const hit = pieces?.find((p) => GRAMMAR_ASPECT[p.kind] === id)
        if (hit) return { score: 0.7, why: `day-stream grammar: ${hit.kind} “${hit.what}”` }
        if (id === "todo") {
          const more = todoGoesOn(c, i, all)
          return more ? { score: 0.65, item: more.what, why: `a bare step right after a To Do, so another To Do (“${c.slice(0, 40)}”)` } : null
        }
        return id === "activity" ? readSoon(c) : null
      },
      build: (texts, items) => items[0] ?? texts.join(" "),
    }),
  ),
]

const READER = new Map(FAN_READERS.map((r) => [r.id, r]))

/** Every reader over every clause. One claim per reader per clause at most. */
export function readClaims(clauses: readonly string[]): FanClaim[] {
  const out: FanClaim[] = []
  clauses.forEach((clause, i) => {
    if (FILLER.test(clause)) return
    for (const r of FAN_READERS) {
      const hit = r.read(clause, i, clauses)
      if (hit) out.push({ reader: r.id, clauses: [i], context: hit.context ?? [], score: hit.score, why: hit.why, ...(hit.item ? { item: hit.item } : {}), ...(hit.extend ? { extend: hit.extend } : {}) })
    }
  })
  return out
}

// ---------------------------------------------------------------- 3. merge

/** Two readers that may both keep a clause, because they file different things from it. */
const SHARES = new Set(["list+note", "money+food", "money+intake", "money+list"])
const shares = (a: FanAspect, b: FanAspect) => SHARES.has(`${a}+${b}`) || SHARES.has(`${b}+${a}`)
/** The Report BIMBY reads meals, drinks and blocks into its own card; a second filing of them would double them. */
const REPORT_KEEPS = new Set<FanAspect>(["food", "intake", "activity", "habit"])

/**
 * Where a reader's filing lands. Two readers on one clause only compete when they file into the same home: a meal
 * and its spend both stay, a beer read by the Food BIMBY and by the grammar is one intake. Different homes need no
 * merge: each keeps its own reading of the clause.
 */
const HOME: Record<FanAspect, string> = {
  grocery: "keep", list: "keep", note: "keep", brain2: "keep", ask: "keep", wait: "keep", timed: "remind", wish: "keep", todo: "keep", want: "keep",
  money: "money", report: "report", food: "intake", intake: "intake", activity: "time", habit: "time",
}
const sameHome = (a: FanAspect, b: FanAspect) => HOME[a] === HOME[b] && !shares(a, b)

/** Kinds that count as one when deciding whether a line has more than one thing in it. */
const FAMILY: Partial<Record<FanAspect, string>> = { want: "todo", ask: "todo", wait: "todo", intake: "food", habit: "activity" }
/** How many unclaimed neighbours a reaching claim takes. */
const REACH = 4
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim()

/** One owner per clause (or a pair that shares), claims joined into parts, duplicates dropped, every loss kept. */
export function mergeClaims(claims: readonly FanClaim[], clauses: readonly string[]): { parts: FanPart[]; dropped: FanDrop[]; covered: Set<number> } {
  const order = (r: FanAspect) => FAN_READERS.findIndex((x) => x.id === r)
  const dropped: FanDrop[] = []
  const live = claims.map((c) => ({ ...c, clauses: [...c.clauses] }))
  for (let i = 0; i < clauses.length; i++) {
    const here = live.filter((c) => c.clauses.includes(i))
    if (here.length < 2) continue
    const lose = (c: (typeof here)[number], lostTo: FanAspect, why: string) => {
      c.clauses = c.clauses.filter((x) => x !== i)
      dropped.push({ reader: c.reader, clause: i, lostTo, why })
    }
    const beats = (a: FanClaim, b: FanClaim) => a.score > b.score || (a.score === b.score && order(a.reader) < order(b.reader))
    // The Report BIMBY keeps the meals and blocks it reads, but only where it holds the clause itself.
    const report = here.find((c) => c.reader === "report")
    if (report) {
      const rival = here.filter((c) => c !== report && !REPORT_KEEPS.has(c.reader) && !shares(report.reader, c.reader) && !beats(report, c))
      if (rival.length) lose(report, rival[0]!.reader, `${rival[0]!.reader} is more specific (${rival[0]!.score} over ${report.score})`)
      else for (const c of here) if (REPORT_KEEPS.has(c.reader)) lose(c, "report", `the Report BIMBY reads this ${c.reader} into its own card, so a second filing would double it`)
    }
    const left = here.filter((c) => c.clauses.includes(i)).sort((a, b) => (beats(a, b) ? -1 : beats(b, a) ? 1 : 0))
    if (left.length < 2) continue
    // Strongest first; a claim loses only to a kept one with the same home.
    const held: FanClaim[] = []
    for (const c of left) {
      const over = held.find((k) => sameHome(k.reader, c.reader))
      if (over) lose(c, over.reader, `${over.reader} is more specific (${over.score} over ${c.score})`)
      else held.push(c)
    }
  }
  const kept = live.filter((c) => c.clauses.length)

  // A claim that reaches back or on takes its unclaimed neighbours, up to `REACH` of them.
  // Reaching back, a to-do or a want is the thing the list line adds ("need to help Carl … add this to the to do
  // today list"): the list takes it, so it is filed once, where it was asked to go.
  const owners = (i: number) => kept.filter((c) => c.clauses.includes(i) || c.context.includes(i))
  for (const c of kept) {
    if (!c.extend) continue
    const step = c.extend === "back" ? -1 : 1
    let i = (step < 0 ? Math.min(...c.clauses, ...c.context) : Math.max(...c.clauses)) + step
    for (let n = 0; n < REACH && i >= 0 && i < clauses.length; n++, i += step) {
      const held = owners(i)
      const object = step < 0 && held.length > 0 && held.every((o) => FAMILY[o.reader] === "todo" || o.reader === "todo")
      if (held.length && !object) break
      for (const o of held) {
        o.clauses = o.clauses.filter((x) => x !== i)
        dropped.push({ reader: o.reader, clause: i, lostTo: c.reader, why: `is the thing the ${c.reader} line adds` })
      }
      if (FILLER.test(clauses[i]!)) continue
      if (step < 0) c.context.unshift(i)
      else c.clauses.push(i)
    }
  }
  for (let n = kept.length - 1; n >= 0; n--) if (!kept[n]!.clauses.length) kept.splice(n, 1)

  // Claims of one reader become parts by its join rule.
  const groups: { reader: Reader; claims: typeof kept }[] = []
  for (const c of [...kept].sort((a, b) => a.clauses[0]! - b.clauses[0]!)) {
    const r = READER.get(c.reader)!
    const last = [...groups].reverse().find((g) => g.reader.id === c.reader)
    const lastAt = last ? Math.max(...last.claims.flatMap((x) => x.clauses)) : -9
    if (last && (r.join === "all" || (r.join === "adjacent" && c.clauses[0]! - lastAt === 1))) last.claims.push(c)
    else groups.push({ reader: r, claims: [c] })
  }
  const parts: FanPart[] = []
  const covered = new Set<number>()
  const sent = new Map<string, FanAspect>()
  for (const g of groups) {
    const owned = [...new Set(g.claims.flatMap((c) => c.clauses))].sort((a, b) => a - b)
    const read = [...new Set(g.claims.flatMap((c) => [...c.context, ...c.clauses]))].sort((a, b) => a - b)
    const send = g.reader.build(read.map((i) => clauses[i]!), g.claims.map((c) => c.item ?? "").filter(Boolean))
    // Same words to the same place: the second is dropped. A spend and a meal read from one clause go to two lanes.
    const key = `${JSON.stringify(g.reader.via)}:${norm(send)}`
    const twin = sent.get(key)
    if (twin) {
      for (const i of owned) dropped.push({ reader: g.reader.id, clause: i, lostTo: "same", why: `sends the same words as the ${twin} part` })
      owned.forEach((i) => covered.add(i))
      continue
    }
    sent.set(key, g.reader.id)
    read.forEach((i) => covered.add(i))
    parts.push({ aspect: g.reader.id, clauses: owned, send, via: g.reader.via, why: g.claims.map((c) => `${c.reader}: ${c.why}`) })
  }
  return { parts, dropped, covered }
}

// ---------------------------------------------------------------- 4. the plan

/** A list or a paste, not a mixed line: "cooking: …", "stuff to get at the store: …", a recipe, a quoted article, a link. */
function isOneThing(text: string): boolean {
  if (/^[\p{L}\d][\p{L}\d '’/-]{0,40}:\s*\S/u.test(text)) return true
  if (/^(?:(?:today'?s|my|the)\s+)?plan\b/i.test(text)) return true
  if (/•|https?:\/\//.test(text)) return true
  if (/["“][^"”]{100,}/.test(text)) return true
  return false
}

const MIN_LENGTH = 50
const MAX_LENGTH = 2000

/** The clauses of a line long enough and mixed enough to be worth a swarm's nomination, or null (same gates as `planFanout`). */
export function fanoutClauses(raw: string): string[] | null {
  const text = raw.trim()
  if (text.length < MIN_LENGTH || text.length > MAX_LENGTH || isOneThing(text)) return null
  const clauses = splitClauses(text)
  return clauses.length < 2 ? null : clauses
}

/**
 * The fan-out plan for a line, or null when the ladder should have it whole: the line is short, a list or a paste,
 * or only one reader has anything in it and the rest is too small to be a second thing.
 */
export function planFanout(raw: string): FanPlan | null {
  const text = raw.trim()
  if (text.length < MIN_LENGTH || text.length > MAX_LENGTH || isOneThing(text)) return null
  const clauses = splitClauses(text)
  if (clauses.length < 2) return null
  const claims = readClaims(clauses)
  const { parts, dropped, covered } = mergeClaims(claims, clauses)
  if (!parts.length) return null
  const restClauses = clauses.filter((c, i) => !covered.has(i) && !FILLER.test(c))
  const restWords = restClauses.reduce((n, c) => n + words(c), 0)
  // Two different kinds of thing, or the ladder keeps the line whole, as before. A to-do and a want are one kind.
  if (new Set(parts.map((p) => FAMILY[p.aspect] ?? p.aspect)).size < 2) return null
  return { clauses, claims, parts, rest: restWords ? `log: ${joined(restClauses)}` : null, dropped, context: gatherContext(clauses, text), patterns: readPatterns(text) }
}

/** One line per reason, for the fold under the reply and the Trace. */
export function fanoutReasons(plan: FanPlan): string[] {
  const q = (i: number) => {
    const c = plan.clauses[i] ?? ""
    return `“${c.length > 60 ? `${c.slice(0, 60)}…` : c}”`
  }
  const out: string[] = [`${plan.clauses.length} clauses, ${plan.claims.length} claims, ${plan.parts.length} part${plan.parts.length === 1 ? "" : "s"}`]
  plan.parts.forEach((p, n) => {
    out.push(`part ${n + 1} · ${p.aspect.toUpperCase()} · ${p.clauses.map(q).join(" + ")}`)
    for (const w of p.why) out.push(`  ${w}`)
  })
  for (const d of plan.dropped) out.push(`dropped ${d.reader} on ${q(d.clause)}: ${d.why}`)
  if (plan.rest) out.push(`left over, kept as a log line: ${plan.rest.slice(5, 125)}`)
  const g = plan.context
  if (g.people.length) out.push(`people: ${g.people.join(", ")}`)
  if (g.places.length) out.push(`place: ${g.places.join(", ")}`)
  for (const d of g.doing) out.push(`doing (${d.when}): ${d.what}`)
  if (g.force) out.push(`force: ${g.force} of 3 (stretched words, “omg”, “really really”)`)
  for (const p of plan.patterns) out.push(`thought pattern: ${p.pattern} · “${p.quote.slice(0, 60)}”`)
  return out
}
