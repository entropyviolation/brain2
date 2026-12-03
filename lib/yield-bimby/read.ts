/**
 * lib/yield-bimby/read.ts — One chat line, read into every fact it carries (pure)
 *
 * Most lanes keep the first shape they see and drop the rest. These lines carry several:
 * a thing to do now, a claim about it, days it was already done, a countdown, what you are
 * doing instead, how badly you want that, and a meal that was the only thing consumed.
 * `readYield` names each one. It does not write. A line that is only a to-do stays null,
 * so the day-stream grammar still files it.
 */

import { factTokens, parseDuration, type Fact } from "@/lib/ingest/bim-facts"
import { readPrice, type TodoPrice } from "@/lib/ingest/todo-amend"

export interface YieldSubject {
  /** The thing the claim is about, as a short name ("kelp"). */
  name: string
  /** The claim, in the person's words, spelling kept. */
  quote: string
}

export interface YieldHabit {
  /** Words to match a daily habit ("kelp"). */
  query: string
  /** How many recent past days were said to be done. Never today. */
  days: number
  /** "at least": the count is a floor. */
  atLeast: boolean
}

export interface YieldInstant {
  draft: Omit<Fact, "id" | "toldAt">
  approx: boolean
}

export interface YieldIntake {
  cls: "food" | "drink" | "drug"
  /** "2 cups of holiday coffee". */
  title: string
  /** "mostly black", when a parenthesis said so. */
  detail?: string
  /** Who made or provided it, as spoken. */
  madeBy?: string
  /**
   * The line said this was everything consumed from the start of the day until the message.
   * The intake note carries `exclusive-intake:` so a later gap pass can trust the empty stretch.
   */
  exclusive: boolean
}

export interface YieldSentiment {
  person: string
  /** The warm words, as said. */
  words: string
}

export interface YieldRead {
  quote: string
  /** A to-do for today, when the line opens as one. */
  todo?: string
  /** When omitted or "today", the to-do is for today. "later" is still a to-do, not pinned to a day. */
  todoWhen?: "today" | "later"
  /** A marked cost with a cadence ($99/year) said with the to-do. */
  price?: TodoPrice
  /** A list to put that to-do on. Recurring costs go on "expenses" when you have that list. */
  listName?: string
  /** The same to-do, said as something to do now. */
  imminent?: string
  subject?: YieldSubject
  habit?: YieldHabit
  instant?: YieldInstant
  /** Waiting on `gate` before `thenWhat`. */
  waiting?: { gate: string; thenWhat: string }
  /** Someone expects this work of you. */
  expectedBy?: { person: string; what: string }
  /** Pull toward a thing. 4 is the top of the follow-through scale. */
  motivation?: { about: string; level: 3 | 4; words: string }
  /** What the line says is happening now. */
  nowDoing?: string
  intake?: YieldIntake
  sentiment?: YieldSentiment
}

const DRINK = /\b(?:coffee|espresso|latte|tea|yerba|mate|water|beer|wine|soda|juice|smoothie|kombucha)\b/i
const DRUG = /\b(?:pill|pills|meds|medication|vitamin|ibuprofen|melatonin)\b/i

const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

function tidyName(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim()
  let prev = ""
  while (s !== prev) {
    prev = s
    s = s.replace(/^(?:that|this|the|a|an|my|particular)\s+/i, "")
  }
  return sentence(s)
}

function workOf(raw: string): string {
  return raw
    .replace(/^(?:working|work)\s+on\s+/i, "")
    .replace(/^(?:his|her|their|the|my|some)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** "at least 2 or 3" is 2. "other days" with no number is the two most recent past days. */
function pastDays(text: string): { days: number; atLeast: boolean } | null {
  const atLeast = /\bat least\b/i.test(text)
  const n = /\bat least\s+(\d+)/i.exec(text)
  if (n) return { days: Math.min(6, Math.max(1, Number(n[1]))), atLeast: true }
  if (/\bother days\b|\brecently\b|\bconsistently\b/i.test(text) && /\b(?:been|taking|taken|did|done)\b/i.test(text))
    return { days: 2, atLeast: true }
  if (/\byesterday\b/i.test(text) && /\bday before\b/i.test(text)) return { days: 2, atLeast }
  if (/\byesterday\b/i.test(text)) return { days: 1, atLeast }
  return null
}

function takeLine(text: string): YieldRead | null {
  const m = /^(?:i\s+)?(?:really\s+|still\s+)?(?:need to|have to|gotta|got to|must)\s+take\s+(?:my\s+|the\s+|some\s+)?([a-z][\w'-]*)\b/i.exec(text)
  if (!m) return null
  const name = m[1]!.toLowerCase()
  const claimAt = text.search(/\bit\b(?:(?!\bit\b)[\s\S]){0,40}\bworks+/i)
  const quote = claimAt >= 0 ? text.slice(claimAt).replace(/[\s.!,]+$/g, "") : ""
  const days = pastDays(text)
  const been = /\b(?:been taking|taking it|have been|i've been|ive been)\b/i.test(text)
  if (!quote && !(been && days)) return null
  const what = `take ${name}`
  return {
    quote: text,
    todo: what,
    imminent: what,
    ...(quote ? { subject: { name, quote } } : {}),
    ...(been && days ? { habit: { query: name, days: days.days, atLeast: days.atLeast } } : {}),
  }
}

function countdown(text: string, now: Date): { instant: YieldInstant; gate: string } | null {
  const m = /\b(?:about\s+|around\s+|roughly\s+)?(an?|one|\d+)\s+(hours?|hrs?|minutes?|mins?)\s+out\s+from\s+(.+?)(?=\s+(?:i'm|im|i am)\b|[,.]|$)/i.exec(text)
  if (!m) return null
  const span = parseDuration(`${m[1]} ${m[2]}`)
  if (!span) return null
  const gate = tidyName(m[3]!.replace(/\s+(?:particular)\b/gi, " "))
  if (gate.length < 3) return null
  const approx = /\b(?:about|around|roughly)\b/i.test(m[0])
  return {
    gate,
    instant: {
      approx,
      draft: { kind: "instant", label: gate, tokens: factTokens(gate), at: now.getTime() + span },
    },
  }
}

function excuse(text: string, gate: string): Pick<YieldRead, "waiting" | "expectedBy" | "motivation" | "nowDoing"> | null {
  const desire = /\b(?:overwhelming|uncontrollable|burning|desperate|intense)\s+desire to\s+(?:just\s+)?(?:keep\s+)?(.+?)(?=\s+even though\b|$)/i.exec(text)
  const even = /\beven though\s+([a-z][\p{L}'-]{1,40})\s+has\s+(?:believed|thought|wanted|expected|assumed)\s+(?:that\s+)?i(?:'ve|ve| have)?\s+been\s+(.+?)\s+for\b/iu.exec(text)
  if (!desire && !even) return null
  const doing = desire ? desire[1]!.replace(/\s+/g, " ").trim() : ""
  const level = desire && /\b(?:overwhelming|uncontrollable|burning|desperate)\b/i.test(desire[0]) ? 4 : 3
  const believed = even ? workOf(even[2]!) : ""
  const person = even ? sentence(even[1]!.toLowerCase()) : ""
  return {
    ...(doing ? { nowDoing: doing, motivation: { about: doing, level, words: desire![0].trim() } } : {}),
    ...(believed && gate ? { waiting: { gate, thenWhat: `work on ${believed}` } } : {}),
    ...(person && believed ? { expectedBy: { person, what: believed } } : {}),
  }
}

function intakeOf(text: string): Pick<YieldRead, "intake" | "sentiment"> | null {
  const m = /\ball\s+i(?:\s+have|'ve|ve)\s+((?:eaten|drank|drunk|had|consumed)(?:\s+or\s+(?:eaten|drank|drunk|had|consumed))*)\s+(?:today\s+|so far\s+)?(?:is|was)\s+([\s\S]+)$/i.exec(text)
  if (!m) return null
  let body = m[2]!.trim()
  const maker = /\b(?:provided|made|given)\s+by\s+([a-z][\p{L}'-]{1,40})\b/iu.exec(text)
  const madeBy = maker ? sentence(maker[1]!.toLowerCase()) : undefined
  const warm = /\(([^)]*\b(?:cute|love|adore|happy|sweet)\b[^)]*)\)/i.exec(text)?.[1]?.trim()
  body = body.replace(/\b(?:provided|made|given)\s+by\s+[a-z][\p{L}'-]{1,40}\b/iu, " ")
  const detail = [...body.matchAll(/\(([^)]+)\)/g)].map((p) => p[1]!.trim()).find((p) => !/\b(?:cute|love|adore|happy|sweet)\b/i.test(p))
  body = body.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().replace(/[,.\s]+$/g, "")
  if (body.length < 2) return null
  const verbs = m[1]!.toLowerCase()
  const cls: YieldIntake["cls"] = DRUG.test(body) ? "drug" : DRINK.test(body) || /\b(?:drank|drunk)\b/.test(verbs) ? "drink" : "food"
  return {
    intake: { cls, title: body, ...(detail ? { detail } : {}), ...(madeBy ? { madeBy } : {}), exclusive: true },
    ...(warm && madeBy ? { sentiment: { person: madeBy, words: warm } } : {}),
  }
}

function rich(y: YieldRead): boolean {
  return !!(y.subject || y.habit || y.instant || y.waiting || y.expectedBy || y.motivation || y.nowDoing || y.intake || y.sentiment || y.price || y.todoWhen === "later")
}

const NEED =
  /^(?:i\s+)?(?:really\s+|still\s+)?(?:need to|have to|gotta|got to|must)\s+(.+)$/i
const TODAY_WORD = /\b(?:today|tonight|asap|tn|later today)\b/i
/** A line that is stuck is the Overcome BIMBY's, not a filing. */
const STUCK = /\b(?:stuck|overwhelm(?:ed)?|can'?t start|cannot start|resistance)\b/i
const BOOK = /\b(?:book|booking|reserve|reserving)\b/i
const TRAVEL =
  /\b(?:flights?|planes?|trains?|buses|bus\b|coaches?|ferrys?|ferries|tickets?|hotels?|airbnb|travel|trip|rail|amtrak)\b/i
const FEE = /\b(?:enroll|enrol|renew|subscribe|subscription)\b/i

/** A to-do that will cost money later: a yearly price, booking travel, or enrolling / renewing. */
function isFutureSpend(what: string, full: string): boolean {
  if (readPrice(full)) return true
  if (BOOK.test(what) && TRAVEL.test(what)) return true
  if (BOOK.test(what) && /\b(?:nyc|new york)\b/i.test(what)) return true
  if (FEE.test(what)) return true
  return false
}

/** "Need to enroll … ($99/year)", "need to book the train tickets": a to-do, not for today unless the line says so. */
function costlyTodo(text: string): YieldRead | null {
  if (!NEED.test(text) || STUCK.test(text)) return null
  const m = NEED.exec(text)
  let what = (m?.[1] ?? text).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim()
  what = what.replace(/\s*(?:\$\s?\d[\d,]*(?:\.\d{1,2})?k?|\d[\d,]*(?:\.\d{1,2})?k?\s?\$)\s*(?:\/|per\s+|a\s+|each\s+)?(?:years?|yrs?|months?|mos?|weeks?|wks?|days?)?\s*$/i, "").trim()
  if (what.length < 3 || !isFutureSpend(what, text)) return null
  const price = readPrice(text) ?? undefined
  const later = !TODAY_WORD.test(text)
  return {
    quote: text,
    todo: what,
    todoWhen: later ? "later" : "today",
    ...(price ? { price } : {}),
    listName: "expenses",
  }
}

/** The facts in one line, or null when another lane should have it. */
export function readYield(raw: string, now: Date): YieldRead | null {
  const quote = raw.replace(/\s+/g, " ").trim()
  if (!quote || quote.length > 800 || /[?]/.test(quote) || /\n/.test(raw.trim())) return null
  const text = quote.replace(/^(?:ok\s+|and\s+)?(?:now|so)\s+/i, "")
  const take = takeLine(text)
  const cost = take ? null : costlyTodo(text)
  const when = countdown(text, now)
  const held = when ? excuse(text, when.gate) : null
  const eaten = intakeOf(text)
  const out: YieldRead = {
    quote,
    ...(take ?? cost ?? {}),
    ...(when ? { instant: when.instant } : {}),
    ...(held ?? {}),
    ...(eaten ?? {}),
  }
  return rich(out) ? out : null
}
