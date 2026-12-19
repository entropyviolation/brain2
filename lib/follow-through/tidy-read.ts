/**
 * lib/follow-through/tidy-read.ts — What Tidy up asks about, and what it settles by itself
 *
 * Pure. `sweepTidy` (`tidy.ts`) reads every stale step through these before it puts a card on the board.
 *
 * - `stepNoise`: a step that is not a plan at all (a question, a report of what was done, someone else's plan,
 *   a thought). It leaves the ledger's reading as rejected, never as a dropped plan, so findings stay clean.
 * - `standingRule`: "1 scary thing per day", "a goal to … every week", "I want X to …". A standing want is not
 *   a dated step; it is never proposed as dropped.
 * - `dayBound`: "today", "before 2pm", "(45 minutes)". Asked after one day, and let go quietly after three.
 * - `doneLater`: a later line says it happened ("laundry key obtained"). The card proposes done, with the quote.
 * - `madeExists`: "create an operation “gifts”" and an operation named that exists. The card proposes done.
 * - `sameThread`: two steps that say the same thing (typos allowed). One card carries both.
 *
 * Every rule names a class of line, never one person's sentence.
 */
import { contentWords, overlap } from "./read"
import type { Ledger, Step } from "./types"

/** After this many days a day-bound step leaves Tidy up without a card. */
export const LAPSE_AFTER_DAYS = 3

const FUTURE = /\b(gonna|going to|about to|plan to|planning to|i'll|will|want to|wanna|need to|have to|gotta|must|should)\b/i
const QUESTION = /^(?:what|where|when|which|who|whom|how|why|do i|did i|have i|am i|is there|are there|can i|could i|should i)\b|\?\s*$/i
const LIST_NAME = /^(?:[a-z'/-]+\s+){0,6}(?:list|wishlist|ideas)$/i
/** Starts on a report of the past or of right now: "def danced", "struggling to …", "ive been …", "just did …". */
const REPORT_LEAD = /^(?:def(?:initely)?\s+\w+ed\b|struggl\w*|been\b|was\b|were\b|i\s*'?\s*ve\b|ive\w*|already\b|finally\b|just\s+(?:did|made|got|took|went|finished|ate|had)\b)/i
const DONE_IN = /\b(?:finally\s+)?(?:done|finished|obtained|completed?|sorted)\b/i
const RIGHT_NOW = /\b(?:rn|right now|currently)\b/i
/** "Carl will get home at 2": a named person's (or he/she/they) future, not yours. */
const OTHER_PERSON = /^(?:he|she|they|[A-Z][a-z]+)\s+(?:will|'ll|is going to|gets?|comes?|arrives?|leaves?|lands?)\b/
const THOUGHT = /^(?:in terms of|i think|i feel|i guess|i wonder|it(?:'s| is| will| would)|this (?:will|would)|that (?:will|would)|(?:i\s+)?(?:\w+ly\s+)?(?:should|would|could)\s+be\b)/i
const NOW_REMARK = /^(?:now|ok(?:ay)?|alright|starting|started)\b/i

/** Verbs a plan starts on that end in -ed but are not past tense. */
const ED_PRESENT = new Set(["need", "feed", "speed", "seed", "shed", "bleed", "breed", "embed", "proceed", "succeed", "exceed", "wed", "bed", "shred"])

/** Why a step is not a plan, or null when it is one. */
export function stepNoise(what: string): string | null {
  // "what I need to do before then: clean the house" names a list; the step is after the colon.
  const leadIn = /^(?:what|things?)\b[^:?]{0,80}\b(?:to do|plan\w*|need)\b[^:?]{0,40}:\s*(\S.*)$/i.exec(what.trim())
  const t = (leadIn?.[1] ?? what).trim()
  const lower = t.toLowerCase()
  if ((t.match(/\)/g) ?? []).length > (t.match(/\(/g) ?? []).length) return "A piece of a longer line."
  if (QUESTION.test(lower)) return "A question, not a plan."
  if (LIST_NAME.test(lower) && !/^(?:make|start|finish|write|update|create|do|get)\b/.test(lower)) return "Names a list, not a step."
  if (OTHER_PERSON.test(t) && !/^(?:i|i'll|i'm)\b/i.test(t)) return "Someone else's plan, not yours."
  if (THOUGHT.test(lower)) return "A thought, not a step."
  if (REPORT_LEAD.test(lower)) return "A report of what happened, not a plan."
  const first = lower.match(/^[a-z']+/)?.[0] ?? ""
  if (first.length > 4 && first.endsWith("ed") && !ED_PRESENT.has(first) && !FUTURE.test(lower)) return "A report of what happened, not a plan."
  // "get the shop done" is a plan; "job finally done" is a report.
  if (!FUTURE.test(lower) && ((DONE_IN.test(lower) && !/^(?:get|have|make)\b/.test(lower)) || RIGHT_NOW.test(lower))) return "A report of what happened, not a plan."
  if (/^now\b/.test(lower) || (NOW_REMARK.test(lower) && contentWords(t).length <= 6)) return "A remark about the moment, not a step."
  return null
}

/** A standing want, not a dated step. Never proposed as dropped. */
export function standingRule(what: string): boolean {
  const t = what.toLowerCase()
  if (/\b(?:per|every|each)\s+(?:single\s+)?(?:day|week|month|morning|night|evening)\b|\b(?:daily|weekly|monthly)\b/.test(t)) return true
  if (/^(?:make it a goal|my goal is|goal:)/.test(t)) return true
  // "I want brain2 to …": a want about something, not "want to" do a thing.
  return /^(?:i\s+)?(?:want|wish|hope|would love)\s+(?!to\b)[a-z0-9']+(?:\s+[a-z0-9']+){0,3}\s+to\b/.test(t)
}

const DAY_BOUND = /\b(?:today|tonight|tomorrow|this (?:morning|afternoon|evening)|right now|rn|now|quickly|until|till|before \d{1,2}\s*(?:am|pm)?|by \d{1,2}\s*(?:am|pm)|\d+\s*(?:min|mins|minutes|hrs?|hours)\b|before (?:he|she|they|[a-z]+) (?:wakes|gets|comes|leaves|is back))/i

/** Said for one day only: asked after a day, and let go after `LAPSE_AFTER_DAYS`. */
export const dayBound = (what: string, said?: string, steps = 1): boolean => DAY_BOUND.test(what) || (steps === 1 && !!said && DAY_BOUND.test(said))
/** Said as urgent: asked after a day, but kept on the board. */
export const urgent = (what: string): boolean => /\b(?:asap|right away|immediately|urgent)\b/i.test(what)

// ── Same thing, said twice ─────────────────────────────────────────────

/** Verbs that say nothing about which thing it is: "make a list" and "finish my list" are the same list. */
const GENERIC = new Set("make get finish start create put go take set check work need want have try".split(" "))

/** One edit or one swap apart, for words of five letters or more ("chrsitmas" and "christmas"). */
export function wordsAlike(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1)
    }
  }
  return d[a.length]![b.length]! <= 1
}

const thingWords = (s: string) => contentWords(s).filter((w) => !GENERIC.has(w))

/** Two steps about the same thing: two or more thing-words shared, covering most of the shorter one. */
export function sameThread(a: string, b: string): boolean {
  const wa = thingWords(a)
  const wb = thingWords(b)
  if (wa.length < 2 || wb.length < 2) return false
  const shared = wa.filter((w) => wb.some((v) => wordsAlike(w, v))).length
  return shared >= 2 && shared / Math.min(wa.length, wb.length) >= 0.6
}

// ── Settled since ──────────────────────────────────────────────────────

const DID = /\b(?:done|finished|did|made|got|bought|booked|called|sent|obtained|completed|cleaned|ordered|paid|fixed|measured|showered|cooked|wrapped|submitted|enrolled|packed|texted|emailed|returned|found|wrote|picked up|checked out)\b/i

/** A later line that says the step happened: the clause, and when. Null when nothing later does. */
/** Words that say how or when, never which thing. */
const FILLER = new Set("actually should first also probably definitely asap now today tonight soon quickly finally later still".split(" "))

export function doneLater(step: Step, plannedAt: string, ledger: Ledger): { quote: string; at: string } | null {
  const words = contentWords(step.what).filter((w) => !FILLER.has(w))
  if (!words.length) return null
  const later: { text: string; at: string }[] = [
    ...ledger.intentions.filter((i) => i.at > plannedAt && i.id !== step.intentionId).map((i) => ({ text: i.said, at: i.at })),
    ...ledger.actions.filter((a) => a.at > plannedAt).map((a) => ({ text: a.said ?? a.what, at: a.at })),
  ].sort((x, y) => x.at.localeCompare(y.at))
  for (const l of later) {
    for (const clause of l.text.split(/[.;!\n]|,\s+(?=[a-z])/i)) {
      if (!DID.test(clause) || FUTURE.test(clause)) continue
      const shared = words.filter((w) => contentWords(clause).includes(w))
      if (shared.length / words.length >= 0.5 && shared.some((w) => w.length >= 3)) return { quote: clause.trim().slice(0, 160), at: l.at }
    }
  }
  return null
}

const KINDS = "operation|list|project|goal|module|folder|habit|objective"
const MAKE = new RegExp(`^(?:create|make|start|set up|add|open)\\s+(?:an?\\s+|my\\s+|the\\s+|new\\s+)*(${KINDS})?\\s*(.*)$`, "i")
const KIND_WORD = new RegExp(`^(?:${KINDS})$`, "i")

/** "create an operation “gifts”" or "make a gift list", and a record named that exists: its title. Null otherwise. */
export function madeExists(what: string, titles: readonly string[]): string | null {
  const m = MAKE.exec(what.trim())
  if (!m) return null
  const rest = m[2] ?? ""
  const quoted = /["“']([^"”']{2,80})["”']/.exec(rest)?.[1]
  const kindAtEnd = new RegExp(`\\b(?:${KINDS})$`, "i").test(rest.trim())
  // Only a named record: a quoted name, or a kind word ("operation", "list"). "make bread" is not a record.
  if (!quoted && !m[1] && !kindAtEnd) return null
  const want = contentWords(quoted ?? rest).filter((w) => !KIND_WORD.test(w))
  if (!want.length) return null
  for (const title of titles) {
    const have = contentWords(title).filter((w) => !KIND_WORD.test(w))
    if (want.length === 1 && have.length > 2) continue
    if (want.every((w) => have.some((h) => wordsAlike(w, h)))) return title
  }
  return null
}
