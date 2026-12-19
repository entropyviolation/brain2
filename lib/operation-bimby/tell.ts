/**
 * lib/operation-bimby/tell.ts — Conversational tells code reads: add to-dos and correct the budget
 *
 * Pure. Two shapes the model used to refuse, now read by code so they work with
 * the model off, in the person's own words:
 * - **To-dos.** "add an anthropic key to the to-do", "next: get stills and turn
 *   them into videos", "gotta set up a meta account and get ads running". The
 *   body is split on sentence ends, "then", and an " and " that joins two verbs.
 *   A "by …" deadline is lifted out; the whole line is kept as the note.
 * - **Budget.** "the domain was like $12", "I already spent $20 on fal". A row
 *   on the Budget list the line names is corrected; a name with no row makes
 *   one. Only an amount said in dollars counts. The money question is left to
 *   the code answer in `answer.ts`.
 */
import { nameKey } from "@/lib/ops-bimby/read"
import { readQuestion, readWhen } from "./read"
import { words } from "./status-update"
import type { OpCost, OpWorld } from "./world"

export interface TodoTell {
  /** Each to-do to add, in the order said, capitalised. */
  todos: string[]
  /** The line as said, kept whole on the operation's Notes. */
  note: string
  /** A "by …" deadline said in the line, when it reads as a real day. */
  target?: TargetTell
}

export interface TargetTell {
  name: string
  date: string
  said: string
}
export interface BudgetUpdate {
  /** The budget row this line corrects, or null to make a new row. */
  row: OpCost | null
  /** The row name to write (`row.name`, or a new name from the words). */
  name: string
  amount: string
  low?: number
  high?: number
  status: "paid" | "expected" | "free"
  /** The clause that said it, for the note. */
  said: string
}

// ---------------------------------------------------------------- words

/** A leading verb that names finishing work already tracked, not new work. */
const FINISH_LEAD = /^\s*(?:finish|complete|wrap(?:\s+up)?|finalize|polish|clean\s+up)\b/i

/** Verbs that can start a to-do; used to split "A and B" between two actions. */
const ACTION = /\b(?:set\s+up|turn\s+on|turn\s+off|switch|get|turn|make|create|add|post|launch|build|write|buy|order|call|email|send|fix|check|pick|confirm|deploy|run|fill|move|remove|update|test|verify|ask|decide|generate|shoot|record|edit|render|upload|publish|schedule|book|design|draw|film|mix|master|aim|lock|exclude|recheck|re-check|do)\b/i
const clip = (text: string, max = 110): string => {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1).replace(/[\s,;:]+\S*$/, "")}…`
}

/** Strip trailing filler ("asappppp", "lol"), end stops, articles, and a leftover lead word or modal. */
function cleanTitle(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim()
  s = s.replace(/^(?:and|then|also|so|plus|&|,|;|\s)+/i, "")
  s = s.replace(/^(?:a|an|the)\s+/i, "")
  s = s.replace(/^(?:(?:i|we)\s+)?(?:really\s+|just\s+|so\s+|definitely\s+|also\s+|then\s+|next\s+)*(?:should|need\s+to|have\s+to|gotta|gonna|going\s+to|will|must|want\s+to|wanna|(?:am|'m)\s+going\s+to)\s+/i, "")
  s = s.replace(/^(?:really|just|so|definitely|also|then|next)\s+/i, "")
  s = s.replace(/(?:,\s*)?\b(?:asap+|lol|hella|rn|pls|please|thx|thanks)\s*$/i, "")
  s = s.replace(/[\s.!?]+$/g, "")
  s = s.trim()
  if (!s) return ""
  return clip(s[0]!.toUpperCase() + s.slice(1))
}

/** Split one body into to-do titles, on sentence ends, "then", and an " and " that joins two verbs. */
export function splitTodoBody(body: string): string[] {
  const s = body
    .replace(/\s+/g, " ")
    .replace(/\s+and\s+(?:also|then)\s+/gi, " · ")
    .replace(/\s+then\s+/gi, " · ")
    .replace(/;\s*/g, " · ")
    .replace(/[.!?]+\s+/g, " · ")
  const out: string[] = []
  for (const part of s.split(" · ")) {
    if (!part.trim()) continue
    const pieces = splitOnConjunction(part)
    for (const p of pieces) {
      const title = cleanTitle(p)
      if (title) out.push(title)
    }
  }
  return out
}

/** Split on " and " / " & " / " + " / " , " / " so " / " also " only where the next word is a verb. */
function splitOnConjunction(part: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  const re = /([()])|(\s+and\s+|\s*&\s*|\s*\+\s*|\s*,\s*|\s+so\s+|\s+also\s+)/gi
  for (let m = re.exec(part); m; m = re.exec(part)) {
    if (m[1] === "(") {
      depth++
      continue
    }
    if (m[1] === ")") {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (depth > 0) continue
    const sep = m[2]!
    const next = part.slice(m.index + sep.length).match(/^[^\s,;:.]+/)?.[0] ?? ""
    if (ACTION.test(next)) {
      out.push(part.slice(start, m.index))
      start = m.index + sep.length
    }
  }
  out.push(part.slice(start))
  return out.filter(Boolean)
}

/** The last thing named after an action verb ("have to add anthropic key so" → "Anthropic key"). */
function lastNamedThing(before: string): string | null {
  const clean = before.trim().replace(/\s+(?:so|and|also|then|to|that|this)\s*$/i, "")
  const m = /(?:add|adding|do|doing|set\s+up|create|make|launch|buy|get|build|write)\s+((?:(?!\b(?:to|and|also|so|then|that|this)\b)[\w\s'-]){2,60})\s*$/i.exec(clean)
  return m ? cleanTitle(m[1]!) : null
}

/** "add X to the to-do" (plus any "and also Y" after it), resolving "add that/this/it" to the thing named before. */
function readAddToDoList(s: string): string[] | null {
  const anchor = /\s+to\s+(?:the\s+|my\s+|our\s+)?(?:to[- ]?do(?: list)?s?|todo(?: list)?s?)\b/i.exec(s)
  if (!anchor) return null
  const instruction = s.slice(0, anchor.index)
  const after = s.slice(anchor.index + anchor[0].length)
  const adds = [...instruction.matchAll(/\badd(?:ing)?\s+/gi)]
  const lastAdd = adds[adds.length - 1]
  let thing = lastAdd ? instruction.slice(lastAdd.index + lastAdd[0].length).trim() : instruction.trim()
  if (/^(?:that|this|it|them|those|these)$/i.test(thing)) {
    const before = lastAdd ? instruction.slice(0, lastAdd.index) : ""
    thing = lastNamedThing(before) ?? ""
  }
  const items = splitTodoBody(thing)
  // "add X to to-do and also Y": Y is its own to-do.
  const siblings = splitTodoBody(after.replace(/^[\s,;:.]+(?:(?:and|also|then|so|plus)\s+)+/i, ""))
  return [...items, ...siblings].filter(Boolean)
}

/** A "by …" deadline: "want it up and available for sale by bedtime tonight". */
function readTarget(said: string, now: Date): { target: TargetTell; rest: string } | null {
  const m = /\b(?:by|before)\s+([^\s.!?;][^.!?;\n]{0,50}?)[.!]?\s*$/i.exec(said)
  if (!m) return null
  const phrase = m[1]!.trim()
  const when = readWhen(phrase, now)
  if (!when.date) return null
  const before = said.slice(0, m.index)
  const last = before.split(/[.!?]\s+/).filter(Boolean).at(-1) ?? ""
  const name = targetName(last)
  if (!name) return null
  // The target is its own final sentence: keep the rest for to-dos.
  const cut = Math.max(before.lastIndexOf(". "), before.lastIndexOf("? "), before.lastIndexOf("! "))
  const rest = (cut >= 0 ? before.slice(0, cut + 1) : "").trim()
  return { target: { name, date: when.date, said: phrase }, rest }
}

function targetName(before: string): string | null {
  let s = before.replace(/^[\s,:;.-]*(?:and|also|so|ok(?:ay)?|next|definitely|def)\b[,\s]*/i, "")
  s = s.replace(/^(?:(?:i|we)\s+)?(?:(?:really|definitely|just|so|also)\s+)*(?:want\s+(?:it|this|that|to\s+be|for\s+it\s+to\s+be)?|need\s+(?:it\s+)?|gotta|have\s+to|must)\s*/i, "")
  s = s.replace(/^(?:really|definitely|just|so|also|and|then)\s+/i, "")
  s = s.replace(/[\s.!?]+$/g, "").trim()
  if (!s) return null
  return clip(s[0]!.toUpperCase() + s.slice(1))
}

/**
 * A line that adds to-dos. Null for a question, a line about finishing work already tracked, or a line with
 * nothing to add after the lead. `nameKey` is imported so the writer can skip a to-do already there.
 */
export function readTodoTell(said: string, world: OpWorld, now = new Date()): TodoTell | null {
  const s = said.trim()
  if (!s || s.length > 1200 || readQuestion(s)) return null

  let body: string | null = null

  // "add X to to-do and also Y" (pronouns resolved) wins over a lead.
  const add = readAddToDoList(s)
  if (add?.length) body = add.join(" · ")

  if (body == null) {
    const next = /^[\s,:;.-]*(?:next|to[- ]?dos?|todos?|next\s+steps?|to-do\s+list|tasks?)\b(?:\s+(?:for|on|in|about)\s+(?:the\s+|my\s+|our\s+)?[^:.\n]{1,60})?\s*(?::|\s-\s|,\s)\s*([\s\S]+)$/i.exec(s)
    if (next && /\S/.test(next[1]!)) body = next[1]!
  }

  if (body == null) {
    const m = /^[\s,:;.-]*(?:and\s+|also\s+|so\s+|ok(?:ay)?[,\s]+)?(?:next[,\s]+)?(?:i\s+|we\s+)?(?:gotta|gonna|need\s+to|have\s+to|must|should|will|want\s+to|wanna|(?:am|'m)\s+going\s+to|going\s+to|still\s+need\s+to)\s+([\s\S]+)$/i.exec(s)
    if (m && /\S/.test(m[1]!)) body = m[1]!
  }

  if (body == null || FINISH_LEAD.test(body) || /\bdone\s*$|got\s+it\s+done/i.test(body)) return null

  // The deadline clause is a deadline, not a to-do: lift it out and keep the rest.
  const { target, rest } = readTarget(body, now) ?? {}
  if (rest) body = rest

  const todos = splitTodoBody(body)
  if (!todos.length && !target) return null
  const tell: TodoTell = { todos, note: s }
  if (target) tell.target = target
  return tell
}

// ---------------------------------------------------------------- budget

const MONEY = /\$\s*(\d[\d,]*(?:\.\d+)?)(?:\s*[–—-]\s*\$?\s*(\d[\d,]*(?:\.\d+)?))?/i
const BUCKS = /(\d[\d,]*(?:\.\d+)?)\s*(?:bucks?|dollars?)/i

function moneyIn(text: string): { amount: string; low: number; high: number } | null {
  const m = MONEY.exec(text)
  if (m) {
    const low = Number(m[1]!.replace(/,/g, ""))
    const high = m[2] ? Number(m[2].replace(/,/g, "")) : low
    return { amount: m[2] ? `$${m[1]}–$${m[2]}` : `$${m[1]}`, low, high }
  }
  const b = BUCKS.exec(text)
  if (b) {
    const low = Number(b[1]!.replace(/,/g, ""))
    return { amount: `$${b[1]}`, low, high: low }
  }
  return null
}

/** The budget row the clause names: its first word is said, or most of its name is. */
function matchRow(clause: string, budget: readonly OpCost[]): OpCost | null {
  const mine = new Set(words(clause))
  let best: OpCost | null = null
  let bestScore = 0
  for (const row of budget) {
    const ws = words(row.name)
    if (!ws.length) continue
    const shared = ws.filter((w) => mine.has(w)).length
    if (mine.has(ws[0]!) || shared / ws.length >= 0.6) {
      if (shared > bestScore) {
        best = row
        bestScore = shared
      }
    }
  }
  return best
}

const BUDGET_STOP = new Set(
  "no ok okay so and also well right yeah yes i we already just now really got paid bought spent put have had was is cost costs costing like about around roughly let lets say some on for the it that this these those my our a an at to of money amount dollars bucks usd spend spending from were am are be been ive i've we've you've they've weve youve theyve im i'm its it's dont don't cant can't wont won't theres there's thats that's".split(" "),
)

/** A name for a budget row the line makes: the first few significant words, title-cased. */
function deriveName(clause: string): string | null {
  const raw = clause.toLowerCase().replace(/[‘’']/g, "").replace(/\$\d[\d,]*(?:\.\d+)?/g, " ")
  const keep = raw.match(/[a-z][a-z'-]+/g) ?? []
  const significant = keep.filter((w) => !BUDGET_STOP.has(w) && w.length >= 2)
  const name = significant.slice(0, 4).join(" ").trim()
  if (!name) return null
  return name[0]!.toUpperCase() + name.slice(1)
}

function statusOfBudget(clause: string): BudgetUpdate["status"] {
  if (/\bfree\b|\$0\b/i.test(clause)) return "free"
  if (/\b(?:will|gonna|going\s+to|should|budget(?:ing|ed)?|plan(?:ning)?|expect(?:ed)?|estimate|estimated)\b/i.test(clause)) return "expected"
  return "paid"
}

/** Clauses: sentence ends and newlines, plus an "and"/"but" that starts a new item (not one a pronoun refers back to). */
function budgetClauses(s: string): string[] {
  const out: string[] = []
  for (const sentence of s.split(/[.!?]+\s+|\n+/)) {
    const parts: string[] = []
    let depth = 0
    let start = 0
    const re = /([()])|(\s+(?:and|but)\s+)/gi
    for (let m = re.exec(sentence); m; m = re.exec(sentence)) {
      if (m[1] === "(") {
        depth++
        continue
      }
      if (m[1] === ")") {
        depth = Math.max(0, depth - 1)
        continue
      }
      if (depth > 0) continue
      const next = sentence.slice(m.index + m[2]!.length).match(/^\S+/)?.[0] ?? ""
      if (/^(?:it|that|this|they|these|those|he|she|its|their|them)$/i.test(next)) continue
      parts.push(sentence.slice(start, m.index))
      start = m.index + m[2]!.length
    }
    parts.push(sentence.slice(start))
    out.push(...parts.filter((p) => p.trim()))
  }
  return out
}

/**
 * A line that corrects what something cost: each clause with a dollar amount names a budget row (or makes
 * one) and says it is paid, free, or expected. Null for a question or a line with no amount said.
 */
export function readBudgetTell(said: string, world: OpWorld): BudgetUpdate[] | null {
  const s = said.trim()
  if (!s || s.length > 500 || readQuestion(s)) return null
  const updates: BudgetUpdate[] = []
  for (const clause of budgetClauses(s)) {
    const c = clause.trim()
    if (!c) continue
    const money = moneyIn(c)
    if (!money) continue
    // Revenue talk is not a cost correction ("I plan to make $100 a sale").
    if (/\b(?:make|making|earn|profit|revenue|sell(?:ing)?|margin)\b/i.test(c) && !/\b(?:spent|spend|paid|cost|was|got|bought)\b/i.test(c)) continue
    const row = matchRow(c, world.budget)
    const name = row?.name ?? deriveName(c)
    if (!name) continue
    updates.push({ row, name, amount: money.amount, low: money.low, high: money.high, status: statusOfBudget(c), said: c })
  }
  return updates.length ? updates : null
}

/** A to-do title already on the operation's open list, so the writer skips it. */
export function sameTodoKey(title: string): string {
  return nameKey(title)
}
