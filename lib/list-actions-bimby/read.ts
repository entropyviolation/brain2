/**
 * lib/list-actions-bimby/read.ts — Which button request a BIM line is (pure)
 *
 * Only a line that says "button" or "buttons" is read. Five asks:
 * - add: "add a mark as owned button to books i want to own", "give this list an add to christmas list button
 *   until christmas", "add a button called "Got it" that moves them to books i own", "add done and tag gift buttons".
 * - remove: "remove the christmas button", "delete all buttons from this list", "remove the old buttons".
 * - rename: "rename the owned button to Got it".
 * - until: "keep the christmas button until jan 6", "make the owned button permanent".
 * - show: "what buttons does this list have?".
 * Where a line names the list and where it names the action can trade places, so `add` returns every reading in
 * the order to try; `run.ts` keeps the first whose list and action both resolve.
 */

import { forSpan, untilDay } from "./until"

/** The words for how long a button shows. `permanent` clears an `until`. */
export type UntilAsk = { day: string } | { seasonal: true } | { permanent: true }

/** One way to read an add: the action words, the list words (null: the list BIM just showed), and a quoted name. */
export interface AddReading {
  action: string
  list: string | null
}

export type ButtonsAsk =
  | { op: "add"; readings: AddReading[]; label?: string; plural: boolean; until?: UntilAsk; said: string }
  | { op: "remove"; which: string; list: string | null; all?: boolean; expired?: boolean }
  | { op: "rename"; which: string; list: string | null; to: string }
  | { op: "until"; which: string; list: string | null; until: UntilAsk }
  | { op: "show"; list: string | null }

const BUTTON = /\bbuttons?\b/i
const LEAD = /^(?:(?:hey |ok |okay )?bim[,:]?\s+)?(?:(?:can|could|would|will) you\s+|please\s+|pls\s+|i(?:'d| would) like (?:you )?to\s+|i want (?:you )?to\s+|let'?s\s+|go ahead and\s+)*/i
const ARTICLE = /^(?:(?:a|an|the|some|new|little|small|tiny|quick|one|my)\s+)+/i
/** Words that point at the list BIM just showed. */
export const THIS_LIST = /^(?:this|that|the|it|here|list|my list|this one|that one|the list|this list|that list|the same list|these|these items|this card)$/i

const TODOISH = /\b(?:to[\s-]?dos?|todos?)\b/
const CLEAN_Q = /\b__Q__\b|_Q_/g

/** "that to do list", "my to do", "this week's to do": the standing To Do, not a list by that title. */
export function readTodoGrain(said: string): "day" | "week" | "month" | null {
  const s = said
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(CLEAN_Q, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!s || !TODOISH.test(s)) return null
  const rest = s
    .replace(/\b(?:this|that|the|my|our|todays?|daily|every|days?)\b/g, " ")
    .replace(TODOISH, " ")
    .replace(/\b(?:list|lists|item|items|task|tasks)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (/\bweeks?\b/.test(s) && !/\bmonths?\b/.test(rest.replace(/\bweeks?\b/g, " "))) return "week"
  if (/\bmonths?\b/.test(s)) return "month"
  if (!rest || /^(?:for|on|of|to|in)$/.test(rest)) return "day"
  return null
}

/** A name in double or curly quotes, or in single quotes standing alone. */
function quoted(text: string): { label?: string; rest: string } {
  const m = /["“”]([^"“”]{1,40})["“”]|(?:^|\s)['‘]([^'’]{1,40})['’](?=\s|$|[,.!?])/.exec(text)
  if (!m) return { rest: text }
  return { label: (m[1] ?? m[2])!.trim(), rest: (text.slice(0, m.index) + " __Q__ " + text.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim() }
}

/** Pulls "until christmas", "for two weeks", "seasonal", "permanent" off the line. */
export function readUntil(text: string, now: Date): { until?: UntilAsk; rest: string } {
  let rest = text
  let until: UntilAsk | undefined
  const perm = /\s*\b(?:permanent(?:ly)?|forever|for good|always|year[- ]round|never expires?|no end date)\b/i
  if (perm.test(rest)) {
    until = { permanent: true }
    rest = rest.replace(perm, "")
  }
  const by = /\s*\b(?:until|till|til|thru|through|up (?:un)?til|ending|that ends|which ends|expiring|that expires|which expires|to expire|and expire|lasting until|for the rest of)\s+(?:on\s+|after\s+|at\s+)?(.+?)(?=$|[,.;!?]|\s+(?:on|to|for|in|from)\s+(?:this|that|the|my)\b)/i.exec(rest)
  if (by) {
    const day = untilDay(by[1]!, now)
    if (day) {
      until = { day }
      rest = rest.slice(0, by.index) + rest.slice(by.index + by[0].length)
    }
  }
  const span = /\s*\bfor\s+(?:the next\s+)?((?:\d+|a|an|one|two|three|four|five|six|a couple|a few)(?: of)? (?:day|week|month)s?)\b/i.exec(rest)
  if (!until && span) {
    const day = forSpan(span[1]!.replace(/^a (couple|few)/i, "$1"), now)
    if (day) {
      until = { day }
      rest = rest.slice(0, span.index) + rest.slice(span.index + span[0].length)
    }
  }
  const named = /\s*\bfor (?:the )?(christmas|xmas|holidays|holiday season|halloween|thanksgiving|valentines?(?: day)?|new years?)\b(?!\s+list)/i.exec(rest)
  if (!until && named) {
    const day = untilDay(named[1]!, now)
    if (day) {
      until = { day }
      rest = rest.slice(0, named.index) + rest.slice(named.index + named[0].length)
    }
  }
  const season = /\s*\b(?:seasonal|temporary|temp|for now|for a while|for the season|this season|limited)\b/i
  if (season.test(rest)) {
    if (!until) until = { seasonal: true }
    rest = rest.replace(season, "")
  }
  return { until, rest: rest.replace(/\s+/g, " ").trim() }
}

const strip = (s: string) =>
  s
    .replace(ARTICLE, "")
    .replace(/[.!?,;]+$/, "")
    .replace(/\s+/g, " ")
    .trim()

/** "from/on/for <list>" at the end of a remove or rename. */
function listTail(s: string): { head: string; list: string | null } {
  const m = /^(.*?)\s*\b(?:from|on|off(?: of)?|for|in|of)\s+(?:the\s+|my\s+)?(.+)$/i.exec(s)
  if (!m) return { head: s, list: null }
  const list = strip(m[2]!).replace(CLEAN_Q, " ").replace(/\s+/g, " ").trim()
  return { head: m[1]!.trim(), list: THIS_LIST.test(list) ? null : list }
}

function which(s: string): string {
  return strip(s.replace(/^(?:the|that|this|my|those|these)\s+/i, "")).replace(/^(?:the|that|this)\s+/i, "")
}

export function readButtons(raw: string, now: Date): ButtonsAsk | null {
  if (!BUTTON.test(raw)) return null
  const text = raw.replace(LEAD, "").replace(/\s+/g, " ").trim()
  const plural = /\bbuttons\b/i.test(text)

  // Show: "what buttons does this list have?", "which buttons are on books i own", "list buttons".
  if (/^(?:what|which|show(?: me)?|list|see|any)\b/i.test(text) && !/^(?:what|which)\b.*\b(?:should|could|can) (?:i|we|you) (?:add|make)\b/i.test(text)) {
    const m = /\bbuttons?\b\s*(?:(?:does|do|did|are|is|on|for|in|of|has|have)\s+)*(?:the\s+|my\s+)?(.*?)(?:\s+(?:have|has|got|show|keep))?\s*\??$/i.exec(text)
    const list = m?.[1] ? strip(m[1]) : ""
    return { op: "show", list: !list || THIS_LIST.test(list) ? null : list }
  }

  // Rename: "rename the owned button to got it", "rename the owned button on books i own to "Got it"", "call the owned button got it".
  const ren = /^(?:rename|relabel)\s+(.+?)\s*\bbutton\b\s*(.*?)\s+(?:to|as)\s+(.+)$/i.exec(text) ?? /^(?:call)\s+(.+?)\s*\bbutton\b\s*()(.+)$/i.exec(text)
  if (ren) {
    const q = quoted(ren[3]!)
    const to = (q.label ?? ren[3]!).replace(/[.!?]+$/, "").trim()
    return { op: "rename", which: which(ren[1]!), list: ren[2] ? listTail(ren[2]).list : null, to }
  }

  // Remove: "remove the christmas button", "delete all the buttons from this list", "get rid of the old buttons".
  const rem = /^(?:remove|delete|drop|get rid of|take (?:off|away|down)|kill|lose|ditch|clear|trash|hide)\s+(.*?)\s*\bbuttons?\b\s*(.*)$/i.exec(text)
  if (rem) {
    const w = which(rem[1]!)
    const tail = listTail(rem[2] ?? "")
    const all = /^(?:all|all of|all the|every|each)\b/i.test(rem[1]!.trim()) || /^(?:all|every)$/i.test(w)
    const expired = /^(?:old|expired|outdated|stale|past|seasonal|finished|dead)(?: ones)?$/i.test(w)
    return { op: "remove", which: all || expired ? "" : w, list: tail.list, ...(all ? { all } : {}), ...(expired ? { expired } : {}) }
  }

  // Until: "keep the christmas button until jan 6", "make the owned button permanent".
  const keep = /^(?:keep|make|let|have|leave)\s+(.+?)\s*\bbutton\b\s*(.*)$/i.exec(text)
  if (keep && !/^make\s+(?:a|an|me a|new|another)\b/i.test(text)) {
    const u = readUntil(keep[2]!, now)
    if (u.until) {
      const tail = listTail(u.rest.replace(/^(?:stay|show|last|go away|around|up)\b\s*/i, ""))
      return { op: "until", which: which(keep[1]!), list: tail.list, until: u.until }
    }
  }

  // Add.
  const q = quoted(text)
  const u = readUntil(q.rest, now)
  let rest = u.rest
  rest = rest.replace(/\s*\b(?:called|named|labeled|labelled|that says|saying)\s+__Q__/i, "").replace(/\b__Q__\b/g, " ").replace(/\s+/g, " ").trim()
  rest = rest.replace(/[.!?]+\s*(?:this|the|that) button should\b.*$/i, "").trim()
  const verb = /^(?:add|make|create|give|put|set up|i want|i need|i'd like|we need|need|new|another|also add|and add|plus)\b\s*/i
  const isAdd = verb.test(rest) || /^(?:a|an)\s+.+\bbutton\b/i.test(rest)
  if (!isAdd) return null
  rest = rest.replace(verb, "").trim()
  // "an X button and a Y button" → "X, Y buttons".
  const joined = rest.replace(/\bbutton\s*,?\s*(?:and|&|plus)\s+(?:(?:a|an|the|one)\s+)?(?=.*\bbutton)/gi, ", ")
  const many = plural || joined !== rest
  rest = joined
  const readings: AddReading[] = []
  const push = (action: string, list: string | null) => {
    const a = strip(action.replace(/__Q__/g, "")).replace(/^(?:to|that|which|for|so (?:it|they)|so|will|can|lets me|lets you)\s+/i, "").trim()
    const l = list === null ? null : strip(list.replace(/__Q__/g, " "))
    if (l !== null && (!l || THIS_LIST.test(l))) return readings.push({ action: a, list: null })
    readings.push({ action: a, list: l })
  }
  const b = /\bbuttons?\b/i.exec(rest)!
  const left = rest.slice(0, b.index).replace(/^(?:(?:a|an|the|some|new|little|small|tiny|quick|one|my)(?:\s+|$))+/i, "").trim()
  const right = rest.slice(b.index + b[0].length).trim()

  // "give this list a done button", "give books i own an add to christmas list button".
  const giveTo = /^(?:to\s+)?(.+?)\s+(?:a|an|the|some)\s+(.+)$/i.exec(left)
  if (giveTo && /^(?:give|giving)/i.test(text.replace(LEAD, ""))) push(giveTo[2]!, giveTo[1]!)

  const rl = /^(?:to|on|onto|for|in|into)\s+(?:the\s+|my\s+)?(.+)$/i.exec(right)
  if (rl) {
    const body = rl[1]!
    // "… button to books i want to own that marks them as owned"
    // Every place the list could end: "books i want to own that moves …" cuts at "to" and at "that"; the cut whose
    // list is real wins in `run.ts`.
    const cuts = [...body.matchAll(/\s+(?:that|which|so (?:it|they)|to|called|named|for|so i can)\s+/gi)].map((m) => [body.slice(0, m.index), body.slice(m.index! + m[0].length)] as const)
    if (left) push(left, body)
    for (const [list, action] of cuts) push(action, list)
    if (left) for (const [list] of cuts) push(left, list)
    // "… button to add to christmas list" (the action, on the list just shown)
    push(body, null)
  } else if (right) {
    // "… button that adds to christmas list", "… button that marks done on books i own"
    const action = right.replace(/^(?:that|which|to|for|so (?:it|they)|so)\s+/i, "")
    const lt = /^(.+)\s+(?:on|for|in)\s+(?:the\s+|my\s+)?(.+)$/i.exec(action)
    if (lt) push(lt[1]!, lt[2]!)
    if (left) push(left, action)
    push(action, null)
    if (left) push(left, null)
  } else if (left) {
    push(left, null)
  }
  const seen = new Set<string>()
  const uniq = readings.filter((r) => {
    const k = `${r.action}|${r.list}`
    if (!r.action || seen.has(k)) return false
    seen.add(k)
    return true
  })
  if (!uniq.length) return null
  return { op: "add", readings: uniq, ...(q.label ? { label: q.label } : {}), plural: many, ...(u.until ? { until: u.until } : {}), said: raw.trim() }
}
