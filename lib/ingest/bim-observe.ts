/**
 * lib/ingest/bim-observe.ts — every line read by every code reader, kept as one observation (the Observe step)
 *
 * The lane ladder (`bim-lanes.ts`) picks one lane to reply and file. Fan-out (`bim-fanout.ts`) reads a mixed line
 * with several readers, but only the few long lines its lane takes. This step reads EVERY BIM chat line with the
 * same code readers, after the reply is sent, and keeps what they found as one typed `LineObservation`, linked to
 * the chat line. It files nothing: lanes still decide the reply and the main filing. The observation keeps what
 * they skip ("just ate 4 mini snickers and some goat cheese, about to have water" → two intakes had, one soon,
 * and three items).
 *
 * Readers, all code, no model:
 * - time: a clock or range (`readTimes`), and another day ("yesterday", "a week ago", `daysBack`).
 * - activity: the day-stream grammar's starts, stops and habits; "about to make a latte"; "I was scrolling", "now
 *   working on brain2" (`doingIn`); activities said in passing with a length (`readPassing`).
 * - mood: the Passing BIMBY's mood words ("feeling so tired").
 * - company and place: "with Ada and Carl", "Ada's been over", "in the bedroom", "at the laundromat".
 * - intake: the grammar's drinks, pills and smokes; foods eaten (`looksLikeFoodLog` + `readMealsInCode`, clause by
 *   clause); "about to have water" as an intake soon.
 * - money: "$12", "spent 40 bucks".
 * - items: what was eaten, drunk, wanted or named for the grocery list, plus vault items the line names (`link`).
 * - wants, to-dos and wishes; thought patterns (`readPatterns`); force (`forceOf`).
 *
 * Pure: the vault link reader is passed in. `bim-chat-observe.ts` runs it off the turn and saves the row.
 */

import { looksLikeFoodLog, readMealsInCode } from "@/lib/food-bimby/read"
import { readPassing } from "@/lib/passing-bimby/parse"
import { readTimes } from "@/lib/recap-bimby/read"
import { readPatterns, type PatternHit } from "@/lib/thought-patterns/patterns"
import type { IntakeClass } from "@/lib/time-entries"
import { FAN_READERS, splitClauses } from "./bim-fanout"
import { doingIn, forceOf, peopleIn, placeIn, readWish } from "./bim-gather"
import { activityName, readDayStream } from "./bim-grammar"
import { daysBack } from "./log-relative-day"

export type ObservedActivityState = "start" | "stop" | "soon" | "doing" | "did" | "habit"
export type ObservedItemFrom = "food" | "intake" | "want" | "grocery" | "vault"

export interface ObservedActivity {
  what: string
  state: ObservedActivityState
  /** Minutes said for it ("a few hrs"). */
  minutes?: number
  /** "this morning", "before", "now". */
  when?: string
}

export interface ObservedIntake {
  what: string
  /** Drink, drug or food, when a reader says. */
  cls?: IntakeClass
  /** Had already, or about to. */
  state: "had" | "soon"
}

export interface ObservedItem {
  name: string
  from: ObservedItemFrom
  /** The vault item id, for a `vault` mention. */
  id?: string
}

/** What every code reader found in one chat line. Empty arrays when a reader found nothing; the row is still kept. */
export interface LineObservation {
  /** `obs-<lineId>`. */
  id: string
  /** The chat line of yours it reads (`BimLine.id`); the Trace id when the line has none. */
  lineId: string
  traceId?: string
  /** ISO: when the line was sent. */
  at: string
  /** The route chip of BIM's reply: which lane took the line. */
  route?: string
  clauses: string[]
  time: { startMin?: number; endMin?: number; daysBack?: number } | null
  activities: ObservedActivity[]
  mood: string[]
  company: string[]
  places: string[]
  intake: ObservedIntake[]
  money: { amount: number; said: string }[]
  items: ObservedItem[]
  wants: string[]
  todos: string[]
  wishes: string[]
  patterns: PatternHit[]
  /** 0 to 3: stretched words, "omg", "really really". */
  force: number
  /** The readers that found anything, in reader order. */
  readers: string[]
}

/** A vault mention, as `linkText` gives it (`lib/bim-flow/entity-link.ts`), cut to what this step keeps. */
export interface ObservedLink {
  label: string
  id: string
  sub: string
}

export interface ObserveInput {
  text: string
  lineId: string
  at: Date
  traceId?: string
  route?: string
  /** Vault names in the line: people become company, items become items. Leave out in a pure test. */
  link?: (text: string) => ObservedLink[]
}

/** "about to have water", "gonna grab a coffee": an intake not had yet. */
const SOON_INTAKE = /\b(?:about\s+to|gonna|going\s+to|will|i'?ll)\s+(?:have|eat|drink|grab|sip|take)\s+(?!to\b|a\s+(?:nap|shower|bath|look|break|talk|chat|call|meeting)\b)(?:a\s+|an\s+|some\s+|the\s+|my\s+)?([\p{L}\d][\p{L}\d' -]{0,40}?)(?=\s+(?:and|then|because|cause|bc|so|before|after|now|soon|rn)\b|[.,!?;]|$)/iu
/** "about to make a latte", "gonna hop in shower": the grammar reads a start only once it has begun. */
const SOON_START = /\b(?:about\s+to|gonna|going\s+to)\s+(?:hop\s+in(?:to)?|jump\s+in(?:to)?|start|get\s+started\s+on|go\s+(?:on|for))\s+(?:the\s+|a\s+|an\s+|some\s+|my\s+)?([\p{L}][\p{L}' -]{1,30}?)(?=\s+(?:and|then|because|cause|bc|so)\b|[.,!?;]|$)/iu
/** "spent $12", "$4.50 on coffee", "40 bucks", "paid 30 dollars". */
const MONEY = /(?:\$\s?(\d+(?:\.\d{1,2})?)|\b(\d+(?:\.\d{1,2})?)\s*(?:bucks|dollars|usd)\b)/gi
/** "just ate", "had", "snacked on": stripped before the food reader splits the foods. */
const ATE_HEAD = /^(?:(?:today|yesterday|earlier|so)\s+)?(?:i\s+)?(?:just\s+)?(?:also\s+)?(?:ate|had|eaten|drank|snacked\s+on|munched(?:\s+on)?|devoured|finished)\s+/i
/** A food piece that is a plan, not a food: "about to have water" left in a clause. */
const NOT_FOOD = /\b(?:about\s+to|gonna|going\s+to|need\s+to|have\s+to|want\s+to)\b/i
const PERSON_SUBS = new Set(["person"])
/** "with Carl, feeling so tired" gave "Feeling": a word that reads as a verb or a mood is not a person. */
const NOT_NAME = /^(?:\p{L}+(?:ing|ed)|tired|happy|sad|good|bad|great|so|really|then|now|today|tonight)$/iu
/** The thing taken, without when, who with, or what follows a comma: "a coffee at 9am with Carl, …" → "coffee". */
const cleanWhat = (s: string) =>
  s
    .replace(/[,;].*$/, "")
    .replace(/\s+(?:with|for|at|around|about|by|before|after|since)\s+.*$/i, "")
    .replace(/^(?:a|an|some|the|my|another)\s+/i, "")
    .replace(/[\s.!]+$/, "")
    .trim()

const lower = (s: string) => s.toLowerCase().trim()
const pushOnce = <T>(xs: T[], x: T, key: (v: T) => string) => {
  if (!xs.some((y) => key(y) === key(x))) xs.push(x)
}

/** The food a clause says was eaten, one name per piece. Clause by clause, so "about to have water" is not a food. */
function foodsIn(clause: string): string[] {
  if (!looksLikeFoodLog(clause)) return []
  const body = clause.replace(ATE_HEAD, "")
  const read = readMealsInCode(`ate ${body}`)
  return read.eaten.flatMap((m) => m.parts.map((p) => cleanWhat(p.name))).filter((n) => n.length >= 2 && !NOT_FOOD.test(n))
}

/** Every code reader over one line. Never throws on odd text; an empty line gives an empty row. */
export function observeLine(input: ObserveInput): LineObservation {
  const text = input.text.trim()
  const clauses = text ? splitClauses(text) : []
  const all = clauses.length ? clauses : text ? [text] : []
  const activities: ObservedActivity[] = []
  const mood: string[] = []
  const company: string[] = []
  const places: string[] = []
  const intake: ObservedIntake[] = []
  const money: { amount: number; said: string }[] = []
  const items: ObservedItem[] = []
  const wants: string[] = []
  const todos: string[] = []
  const wishes: string[] = []
  const actKey = (a: ObservedActivity) => `${a.state}:${lower(a.what)}`
  const intakeKey = (i: ObservedIntake) => lower(i.what)
  const itemKey = (i: ObservedItem) => lower(i.name)
  const addItem = (name: string, from: ObservedItemFrom, id?: string) => {
    const n = name.replace(/[\s.,!]+$/, "").trim()
    if (n.length >= 2) pushOnce(items, { name: n, from, ...(id ? { id } : {}) }, itemKey)
  }

  let time: LineObservation["time"] = null
  for (const c of all) {
    const read = readDayStream(c) ?? []
    // The day-stream grammar: to-dos, wants, intakes, starts, stops, habits.
    for (const p of read) {
      if (p.kind === "todo") pushOnce(todos, p.what, lower)
      else if (p.kind === "want") {
        pushOnce(wants, p.what, lower)
        addItem(p.what, "want")
      } else if (p.kind === "intake") {
        const what = cleanWhat(p.what) || p.what
        pushOnce(intake, { what, cls: p.cls, state: "had" }, intakeKey)
        addItem(what, "intake")
      } else if (p.kind === "start") pushOnce(activities, { what: activityName(p.what).replace(/\s+(?:at|around|since|from)\s+\d.*$/i, ""), state: "start" }, actKey)
      else if (p.kind === "stop") pushOnce(activities, { what: p.what, state: "stop" }, actKey)
      else if (p.kind === "habit") pushOnce(activities, { what: p.what, state: "habit" }, actKey)
      else if (p.kind === "did") pushOnce(activities, { what: p.what, state: "did" }, actKey)
    }
    // Food eaten (unless the grammar already read this clause's intake), and food or drink about to be had.
    for (const f of read.some((p) => p.kind === "intake") ? [] : foodsIn(c)) {
      pushOnce(intake, { what: f, cls: "food", state: "had" }, intakeKey)
      addItem(f, "food")
    }
    const soon = SOON_INTAKE.exec(c)
    if (soon) {
      const what = cleanWhat(soon[1]!) || soon[1]!.trim()
      pushOnce(intake, { what, state: "soon" }, intakeKey)
      addItem(what, "intake")
    }
    const start = SOON_START.exec(c)
    if (start) pushOnce(activities, { what: start[1]!.trim(), state: "soon" }, actKey)
    // The grocery list reader from Fan-out names the item.
    const grocery = FAN_READERS.find((r) => r.id === "grocery")!.read(c, 0, all)
    if (grocery?.item) addItem(grocery.item, "grocery")
    // Company, place, what was going on, wishes.
    for (const p of peopleIn(c)) if (!NOT_NAME.test(p)) pushOnce(company, p, lower)
    const place = placeIn(c)
    if (place) pushOnce(places, place, lower)
    for (const d of doingIn(c, company)) pushOnce(activities, { what: d.what, state: "doing", when: d.when }, actKey)
    const wish = readWish(c)
    if (wish) pushOnce(wishes, wish.what, lower)
    // A clock or a range.
    if (!time) {
      const t = readTimes(c)
      if (t && (t.startMin !== undefined || t.endMin !== undefined)) time = { ...t }
    }
    for (const m of c.matchAll(MONEY)) {
      const amount = Number(m[1] ?? m[2])
      if (amount > 0) money.push({ amount, said: m[0].trim() })
    }
  }

  // Said in passing: mood, company, place, an activity with its length.
  for (const n of text ? readPassing(text, input.at) : []) {
    if (n.kind === "mood") pushOnce(mood, n.what, lower)
    else if (n.kind === "company") for (const w of n.what.split(/\s*(?:,|\band\b|&)\s*/)) w && pushOnce(company, w, lower)
    else if (n.kind === "place") pushOnce(places, n.what, lower)
    else if (n.kind === "activity") pushOnce(activities, { what: n.what, state: "did", ...(n.minutes ? { minutes: n.minutes } : {}), ...(n.when ? { when: n.when } : {}) }, actKey)
    for (const w of n.with ?? []) pushOnce(company, w, lower)
  }

  // Vault names: a person is company, an item, list, habit or pen is an item.
  for (const l of text && input.link ? safe(() => input.link!(text), []) : []) {
    if (PERSON_SUBS.has(l.sub)) pushOnce(company, l.label, lower)
    else addItem(l.label, "vault", l.id)
  }

  const back = text ? daysBack(text) : null
  if (back) time = { ...(time ?? {}), daysBack: back.days }

  const patterns = text ? readPatterns(text) : []
  const force = text ? forceOf(text) : 0
  const found: [string, boolean][] = [
    ["time", !!time], ["activity", activities.length > 0], ["mood", mood.length > 0], ["company", company.length > 0],
    ["place", places.length > 0], ["intake", intake.length > 0], ["money", money.length > 0], ["items", items.length > 0],
    ["wants", wants.length > 0], ["todos", todos.length > 0], ["wishes", wishes.length > 0], ["patterns", patterns.length > 0],
  ]
  return {
    id: `obs-${input.lineId}`,
    lineId: input.lineId,
    ...(input.traceId ? { traceId: input.traceId } : {}),
    at: input.at.toISOString(),
    ...(input.route ? { route: input.route } : {}),
    clauses: all,
    time,
    activities,
    mood,
    company,
    places,
    intake,
    money,
    items,
    wants,
    todos,
    wishes,
    patterns,
    force,
    readers: found.filter(([, hit]) => hit).map(([name]) => name),
  }
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}

/** One short line for the Trace: what each reader found. "nothing read" when none did. */
export function observationNote(o: LineObservation): string {
  const bits: string[] = []
  if (o.intake.length) bits.push(`intake ${o.intake.map((i) => (i.state === "soon" ? `${i.what} (soon)` : i.what)).join(", ")}`)
  if (o.items.length) bits.push(`items ${o.items.map((i) => i.name).join(", ")}`)
  if (o.activities.length) bits.push(`activity ${o.activities.map((a) => `${a.what} (${a.state})`).join(", ")}`)
  if (o.mood.length) bits.push(`mood ${o.mood.join(", ")}`)
  if (o.company.length) bits.push(`with ${o.company.join(", ")}`)
  if (o.places.length) bits.push(`at ${o.places.join(", ")}`)
  if (o.money.length) bits.push(`money ${o.money.map((m) => m.said).join(", ")}`)
  if (o.todos.length) bits.push(`to do ${o.todos.join(", ")}`)
  if (o.wants.length) bits.push(`want ${o.wants.join(", ")}`)
  if (o.wishes.length) bits.push(`wish ${o.wishes.join(", ")}`)
  if (o.time) {
    const clock = [o.time.startMin, o.time.endMin].filter((m): m is number => m !== undefined).map((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`)
    bits.push(["time", clock.join("-"), o.time.daysBack ? `${o.time.daysBack} day(s) back` : ""].filter(Boolean).join(" "))
  }
  if (o.patterns.length) bits.push(`pattern ${o.patterns.map((p) => p.pattern).join(", ")}`)
  return bits.length ? bits.join(" · ") : "nothing read"
}
