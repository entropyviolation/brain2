/**
 * lib/head-list-bimby/read.ts — A list under a "<things> to <verb>:" head, and what is said about it next (pure)
 *
 * Why (2026-12-14, live): "apps to launch: lighthouse film, moth parade site, brain2 (private beta), tide clock" went to the
 * Inbox as one line. The head already says what each thing is for: one To Do per thing, "Launch lighthouse film". The
 * next lines were about the same list: "make sure all of those have associated operations", and "goal: launch all
 * apps before my flight home for christmas" (a due date for each, and a list of what must be done before it).
 *
 * Classes of line, never one person's words:
 * - `readHeadList`: "<noun> to <verb>: a, b, and c" (two things or more). "Things to do:" keeps each thing as said.
 *   Buying is left to the grocery and list lanes.
 * - `readOpsForThose`: a line that asks for operations for "those", "them", "each", "all of them".
 * - `readGoalBefore`: "goal: <verb> all <noun> before <event>" (also "by", "ahead of").
 */

export interface HeadList {
  noun: string
  verb: string
  things: string[]
}

/**
 * Heads that are not To Dos: a shopping list is the grocery and list lanes'; "movies to watch", "places to go" and
 * "books to read" are lists of things to keep; "notes to self" and "things to remember" are notes.
 */
const OWNED_VERBS = new Set(["buy", "get", "grab", "pick", "order", "eat", "cook", "watch", "read", "listen", "hear", "see", "visit", "go", "try", "self", "me", "you", "us", "remember", "know", "consider", "think", "keep", "note"])
const HEAD = /^\s*(?:(?:my|the|all|some|more)\s+)?([a-z][a-z0-9 '’-]{1,30}?)\s+(?:i\s+(?:need|want|have|still\s+need)\s+)?to\s+([a-z]+)(?:\s+(?:soon|next|still|eventually|this\s+(?:week|month|year)))?\s*:\s*([\s\S]+)$/i

/** Split at commas, semicolons and new lines outside brackets; a last "and c" after a comma is its own thing. */
export function splitThings(body: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (const ch of body) {
    if (ch === "(" || ch === "[") depth++
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1)
    if (depth === 0 && (ch === "," || ch === ";" || ch === "\n")) {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out
    .map((s) => s.replace(/^\s*(?:and|&|\+|[-*•])\s+/i, "").replace(/\s+/g, " ").replace(/[\s.!]+$/g, "").trim())
    .filter((s) => s.length >= 2 && s.length <= 90)
}

export function readHeadList(text: string): HeadList | null {
  const t = text.trim()
  if (!t || t.length > 800 || /\?\s*$/.test(t)) return null
  const m = HEAD.exec(t)
  if (!m) return null
  const noun = m[1]!.trim().toLowerCase()
  const verb = m[2]!.toLowerCase()
  if (OWNED_VERBS.has(verb) || /^(?:remember|note|goal|status|update|todo|to do)$/i.test(noun)) return null
  const things = splitThings(m[3]!)
  if (things.length < 2) return null
  return { noun, verb, things }
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/** The To Do for a thing: "Launch lighthouse film"; "things to do" keeps the thing as said. */
export function todoTitle(verb: string, thing: string): string {
  const t = thing.trim()
  if (verb === "do" || new RegExp(`^${verb}\\b`, "i").test(t)) return cap(t)
  return `${cap(verb)} ${t}`
}

/** The thing's own name, without what is in brackets: "brain2 (private beta)" → "brain2". */
export function coreName(thing: string): string {
  return thing.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim()
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()
const squash = (s: string) => key(s).replace(/ /g, "")
const GENERIC = new Set(["app", "apps", "ios", "the", "a", "an", "and", "my", "new", "project", "site", "website", "game", "games", "fun", "cute", "with"])

/**
 * The operation a thing names: the same name with or without spaces ("tideclock", "Tide Clock"), or every word of
 * the operation's name in the thing ("tide clock ios app" for "Tide Clock"), or every real word of the
 * thing in the operation's name. The longest name wins; two equal is no answer.
 */
export function opForThing<T>(thing: string, ops: readonly T[], title: (t: T) => string): T | null {
  const core = coreName(thing)
  const words = key(core).split(" ").filter((w) => w && !GENERIC.has(w))
  if (!words.length) return null
  let best: { op: T; score: number } | null = null
  let tie = false
  for (const op of ops) {
    const name = title(op)
    const nameWords = key(name).split(" ").filter((w) => w && !GENERIC.has(w))
    if (!nameWords.length || squash(name).length < 4) continue
    const thingWords = new Set(key(core).split(" "))
    const opWords = new Set(key(name).split(" "))
    const score =
      squash(name) === squash(core) ? 100 : nameWords.every((w) => thingWords.has(w)) ? 50 + nameWords.length : words.every((w) => opWords.has(w)) && words.join("").length >= 4 ? 40 + words.length : 0
    if (!score) continue
    if (!best || score > best.score) {
      best = { op, score }
      tie = false
    } else if (score === best.score) tie = true
  }
  return best && !tie ? best.op : null
}

const THOSE = /\b(?:those|these|them|they|each(?:\s+one)?|every(?:\s+one)?|all(?:\s+of\s+(?:them|those|these))?)\b/i
const OPS = /\b(?:operations?|ops|projects?)\b/i
const MAKE = /\b(?:make|create|have|has|get|set\s*up|add|associated?|link(?:ed)?|sure|give|need|want|yes|ok(?:ay)?)\b/i

/** "Make sure all of those have associated operations", "create projects for them", "yes make the operations". */
export function readOpsForThose(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 200) return false
  return OPS.test(t) && MAKE.test(t) && (THOSE.test(t) || /^\s*(?:yes|ok(?:ay)?|sure|do it)\b/i.test(t))
}

export interface GoalBefore {
  /** "launch all apps". */
  what: string
  /** The verb that leads it ("launch"). */
  verb: string
  /** "flight home for christmas". */
  event: string
}

/** "goal: launch all apps before flight home for christmas", "goal - finish the forms by my trip". */
export function readGoalBefore(text: string): GoalBefore | null {
  const m = /^\s*(?:my\s+|the\s+)?goal\s*[:\-–]\s*(.+?)\s+(?:before|by|ahead\s+of|prior\s+to)\s+(?:i\s+(?:leave|fly|go)\s+(?:for\s+|on\s+)?|my\s+|the\s+|our\s+)?(.+?)[\s.!]*$/i.exec(text.trim())
  if (!m) return null
  const what = m[1]!.trim()
  const verb = /^([a-z]+)/i.exec(what)?.[1]?.toLowerCase() ?? ""
  const event = m[2]!.trim()
  if (!verb || event.length < 3) return null
  return { what, verb, event }
}

/** A short line that is only a day ("the 23rd", "dec 23", "on the 23rd"). */
export function bareDay(text: string): boolean {
  return text.trim().length <= 30 && /^\s*(?:it'?s\s+|on\s+)?(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)|[a-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}\/\d{1,2}|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b[\s.!]*$/i.test(text)
}
