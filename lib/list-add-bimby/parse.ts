/**
 * lib/list-add-bimby/parse.ts — "add this to X list as well as Y list" (pure)
 *
 * Reads a BIM line that asks to file one thing on one or more lists, by name or as a To Do window:
 *
 *   "I need to help Carl with some paperwork for his lease ASAP. Need to help with 3 documents. so far almost
 *    done with 1 :/ add this to to do today list as well as "Carl asked that i do it" list or whatever it's called."
 *
 * gives the thing ("Help Carl with paperwork for his lease", ASAP), its steps (Document 1–3, the first almost
 * done), and two targets: To Do today, and the list the second name is closest to ("Carl Asked That I Do It").
 * "this" / "it" means the rest of the message. A name is matched to a list you have, never made new, and a To Do
 * window is the scheduled day (the live To Do), not a list called "to do today".
 */

export type AddTarget =
  | { kind: "todo"; offset: number; label: string; said: string }
  | { kind: "list"; ids: string[]; name: string; said: string }
  | { kind: "missing"; said: string }

export interface AddStep {
  label: string
  done: boolean
  /** "almost done with 1": the step is started, not finished. */
  almost?: boolean
}

export interface AddAsk {
  /** The thing as a To Do title, in your words with the lead ("I need to") and "ASAP" taken off. */
  title: string
  /** Everything else you said about it, word for word ("Need to help with 3 documents. so far almost done with 1 :/"). */
  detail: string
  urgent: boolean
  steps: AddStep[]
  targets: AddTarget[]
  /** "or whatever it's called": you were unsure of a list's name. */
  hedged: boolean
}

export interface NamedList {
  id: string
  name: string
}

/** The ask itself. "this" / "that" / "it" mean the rest of the message. The target words run to the end. */
const ADD =
  /\b(?:add|put|file|stick|throw|pop|save)\s+(this(?: one)?|that|it|these|them|all (?:of )?(?:this|that)|(.{2,90}?))\s+(?:to|on|onto|in|into|under)\s+(?:both\s+)?(.+)$/i

/** A name you were unsure of. */
const HEDGE =
  /[\s,]*(?:\(\s*)?(?:or\s+(?:whatever|something|smth|w\/e|wtv)(?:\s+(?:it'?s|its|it is|that'?s|thats|the list is|the list'?s|its)\s+(?:called|named))?|whatever\s+(?:it'?s|its|it is)\s+(?:called|named)|i think it'?s called|(?:i )?forget what it'?s called)(?:\s*\))?[\s.!,:/)(;"“”'-]*$/i

const SEPARATORS = /\s*,\s*(?:and\s+(?:also\s+)?)?(?:to\s+|on\s+)?|\s+(?:as well as|and also|along with|plus|&)\s+(?:to\s+|on\s+|in\s+)?(?:the\s+|my\s+)?|\s+and\s+(?:to|on|in)\s+(?:the\s+|my\s+)?|\s+and\s+(?:the|my)\s+/i

const DAY_WORDS: [RegExp, number, string][] = [
  [/\b(?:today|tonight|todays|today's)\b/i, 0, "today"],
  [/\b(?:tomorrow|tmrw|tmr|tomorrows|tomorrow's)\b/i, 1, "tomorrow"],
]
const TODO_WORDS = /\b(?:to[\s-]?dos?|todos?|do list)\b/i

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, a: 1, first: 1 }
/** Countable parts of a job. "3 documents" makes Document 1–3 its steps. */
const PARTS =
  "document|doc|form|page|paper|application|file|letter|email|chapter|part|step|section|question|essay|assignment|worksheet|statement|receipt|report|slide|song|video|design|load|room|box|bag|call"
const COUNT = new RegExp(`\\b(\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+(?:more\\s+|different\\s+|separate\\s+|of (?:the|his|her|their|my)\\s+)?(${PARTS})s?\\b`, "i")

const LEAD =
  /^(?:(?:so|ok|okay|um|uh|also|and|but|oh|yeah|ugh|hey bim|bim)[\s,]+)*(?:i\s+)?(?:really\s+|still\s+|def(?:initely)?\s+|prob(?:ably)?\s+)?(?:need to|needa|have to|hafta|gotta|got to|should|must|want to|wanna|gonna|am going to|'m going to|have got to|will|'ll)\s+/i
const URGENT = /\b(?:asap|a\.s\.a\.p\.?|amap|urgent(?:ly)?|right away|right now|immediately|stat)\b/i

const pad = (n: number) => String(n).padStart(2, "0")
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const singular = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)
export const nameTokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(singular)
    .filter((w) => w !== "list")
/** Edit distance, stopping once it passes `max`. */
function editWithin(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (Math.min(...row) > max) return false
    prev = row
  }
  return prev[b.length]! <= max
}
/** The same word, a longer form of it ("ask" / "asked", not "good" / "goodwill"), or a typo ("askd", "grocerys"): one slip from 4 letters, two from 7. */
/** "asks", "asked", "asking" are one word. */
const stem = (w: string) => (w.length >= 5 ? w.replace(/(?:ing|ed|es|s)$/, "") : w)
const same = (a: string, b: string) =>
  a === b ||
  (stem(a).length >= 3 && stem(a) === stem(b)) ||
  (a.length >= 4 && b.length >= 4 && (((a.startsWith(b) || b.startsWith(a)) && Math.min(a.length, b.length) / Math.max(a.length, b.length) >= 0.7) || editWithin(a, b, a.length >= 7 && b.length >= 7 ? 2 : 1)))
/** Words too small to name a list on their own. */
const SMALL = new Set("a an the i me my to do it is of on in for and or that this with while at by be".split(" "))

/** Letter pairs of a name, for the fuzzy fallback. */
function pairs(s: string): string[] {
  const t = s.replace(/\s+/g, " ").trim()
  return Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))
}
/** How alike two names are by letter pairs, 0 to 1 (Dice). */
export function likeness(a: string, b: string): number {
  const pa = pairs(a)
  const pb = pairs(b)
  if (!pa.length || !pb.length) return 0
  const left = new Map<string, number>()
  for (const p of pb) left.set(p, (left.get(p) ?? 0) + 1)
  let both = 0
  for (const p of pa) {
    const n = left.get(p) ?? 0
    if (n) {
      both++
      left.set(p, n - 1)
    }
  }
  return (2 * both) / (pa.length + pb.length)
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function cleanSaid(raw: string): string {
  return raw
    .replace(/[“”"'‘’`]/g, " ")
    // Not "to": the ask already took it, and "to do today" starts with one.
    .replace(/^\s*(?:onto|into)\s+/i, "")
    .replace(/^\s*(?:both\s+)?(?:my|the|our|your)\s+/i, "")
    .replace(/\b(?:list|lists|page)\b/gi, " ")
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** "to do today", "today's to do", "today list", "my to do list": the To Do day it names. Null when it names none. */
export function readTodoTarget(said: string): { offset: number; label: string } | null {
  const s = said.toLowerCase()
  const day = DAY_WORDS.find(([re]) => re.test(s))
  const rest = s
    .replace(/\b(?:today'?s?|tonight|tomorrow'?s?|tmrw|tmr)\b/g, " ")
    .replace(TODO_WORDS, " ")
    .replace(/\b(?:list|lists|my|the|for|of|on)\b/g, " ")
    .trim()
  if (rest) return null
  if (day) return { offset: day[1], label: day[2] }
  if (TODO_WORDS.test(s)) return { offset: 0, label: "today" }
  return null
}

/**
 * The list a name you said is closest to. Every list with that name counts as one ("Reading List" kept three
 * times). Most of your words must be in the name (all but one of them when you were sure of it); the name with
 * the most of your words wins, then the one with the fewest words you did not say, then the one with more items.
 */
export function matchListName(said: string, lists: NamedList[], opts: { hedged?: boolean; sizes?: Map<string, number> } = {}): { ids: string[]; name: string } | null {
  const words = nameTokens(said)
  if (!words.length || words.every((w) => SMALL.has(w))) return null
  const byName = new Map<string, { ids: string[]; name: string; size: number }>()
  for (const l of lists) {
    const key = nameTokens(l.name).join(" ")
    if (!key) continue
    const size = opts.sizes?.get(l.id) ?? 0
    const had = byName.get(key)
    if (had) {
      had.ids.push(l.id)
      had.size += size
    } else byName.set(key, { ids: [l.id], name: l.name.trim(), size })
  }
  const fits: { ids: string[]; name: string; score: number; size: number }[] = []
  const weight = (w: string) => (SMALL.has(w) ? 1 : 2)
  for (const [key, l] of byName) {
    const title = key.split(" ")
    const hit = words.filter((w) => title.some((t) => same(w, t)))
    // A big word must match: "do it" alone is not "Carl Asked That I Do It".
    if (!hit.some((w) => !SMALL.has(w))) continue
    const missed = words.filter((w) => !hit.includes(w))
    // Small words you said that the name lacks ("me to") never rule it out; big ones may, a few when you were unsure.
    const bigMissed = missed.filter((w) => !SMALL.has(w)).length
    const big = words.filter((w) => !SMALL.has(w)).length
    const allowed = opts.hedged ? Math.floor(big / 2) : big >= 4 ? 1 : 0
    if (bigMissed > allowed) continue
    // Most of your big words must be in it: "carl wants me to do" is not the list "wanted".
    if (big >= 2 && hit.filter((w) => !SMALL.has(w)).length <= bigMissed) continue
    const extras = title.filter((t) => !words.some((w) => same(w, t)))
    // Small words you left out ("that i do it") do not rule a name out; big ones do.
    if (extras.filter((t) => !SMALL.has(t)).length > Math.max(1, Math.ceil(title.length / 2))) continue
    const score =
      hit.reduce((s, w) => s + weight(w), 0) -
      missed.reduce((s, w) => s + (SMALL.has(w) ? 0.25 : 1), 0) -
      extras.reduce((s, t) => s + (SMALL.has(t) ? 0.25 : 0.5), 0)
    fits.push({ ids: l.ids, name: l.name, score, size: l.size })
  }
  if (!fits.length) {
    // Fuzzy fallback: no name holds your words, so take the one most alike letter by letter, if one is clearly close.
    const said = words.join(" ")
    const floor = opts.hedged ? 0.5 : 0.6
    // One of your big words must look like one of the name's words ("goodwill" is not "goods"), not just share letters.
    const bigSaid = words.filter((w) => !SMALL.has(w))
    const near = [...byName]
      .filter(([key]) => bigSaid.some((w) => key.split(" ").some((t) => !SMALL.has(t) && likeness(w, t) >= 0.75)))
      .map(([key, l]) => ({ ids: l.ids, name: l.name, score: likeness(said, key), size: l.size }))
      .filter((f) => f.score >= floor)
    if (!near.length) return null
    const top = Math.max(...near.map((f) => f.score))
    const best = near.filter((f) => f.score >= top - 0.05).sort((a, b) => b.size - a.size || b.score - a.score)[0]!
    return { ids: best.ids, name: best.name }
  }
  // Near twins ("Carl Asked That I Do It" and "Carl asked I do it"): within a point, the list you use more wins.
  const top = Math.max(...fits.map((f) => f.score))
  const best = fits.filter((f) => f.score >= top - 1).sort((a, b) => b.size - a.size || b.score - a.score)[0]!
  return { ids: best.ids, name: best.name }
}

/** Splits the target words into names, then reads each as a To Do day or a list you have. */
export function readTargets(raw: string, lists: NamedList[], opts: { hedged?: boolean; sizes?: Map<string, number> } = {}): AddTarget[] {
  const pieces = raw
    .split(SEPARATORS)
    .map((p) => p?.trim())
    .filter((p): p is string => !!p)
  const out: AddTarget[] = []
  const readOne = (piece: string): AddTarget | null => {
    const said = cleanSaid(piece)
    if (!said) return null
    const todo = readTodoTarget(said)
    if (todo) return { kind: "todo", ...todo, said }
    const hit = matchListName(said, lists, opts)
    return hit ? { kind: "list", ...hit, said } : null
  }
  // A quoted name is the name: words around it ("… list or whatever it's called") are not.
  const read = (piece: string): AddTarget | null => {
    const whole = readOne(piece)
    if (whole) return whole
    const quoted = /["“]([^"“”]{2,80})["”]/.exec(piece)?.[1]
    return quoted ? readOne(quoted) : null
  }
  for (const piece of pieces) {
    const whole = read(piece)
    if (whole) {
      out.push(whole)
      continue
    }
    // "groceries and costco list": try each side of a plain "and" before giving up on the name.
    const halves = piece.split(/\s+and\s+/i)
    const parts = halves.length > 1 ? halves.map(read) : []
    if (parts.length && parts.every(Boolean)) out.push(...(parts as AddTarget[]))
    else {
      const said = cleanSaid(piece)
      if (said) out.push({ kind: "missing", said })
    }
  }
  // One list said twice is one target.
  const seen = new Set<string>()
  return out.filter((t) => {
    const key = t.kind === "todo" ? `todo:${t.offset}` : t.kind === "list" ? `list:${t.ids.join(",")}` : `missing:${t.said.toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The first sentence of the thing, as a To Do title. */
export function titleFrom(text: string): { title: string; urgent: boolean } {
  const first = sentences(text)[0] ?? text
  const urgent = URGENT.test(text)
  const title = first
    .replace(URGENT, " ")
    .replace(LEAD, "")
    .replace(/\bsome\s+/gi, "")
    .replace(/\s*[:;/(]+\s*$/g, "")
    .replace(/[\s.!?,:;]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
  return { title: title ? title[0]!.toUpperCase() + title.slice(1) : "", urgent }
}

function num(word: string): number {
  return /^\d+$/.test(word) ? Number(word) : (NUM[word.toLowerCase().replace(/^the\s+/, "")] ?? 0)
}

/** "help with 3 documents … almost done with 1": Document 1 (almost done), Document 2, Document 3. */
export function readSteps(text: string): AddStep[] {
  const m = COUNT.exec(text)
  if (!m) return []
  const n = num(m[1]!)
  if (n < 2 || n > 12) return []
  const noun = m[2]!.toLowerCase() === "doc" ? "document" : m[2]!.toLowerCase()
  const label = noun[0]!.toUpperCase() + noun.slice(1)
  const t = text.toLowerCase()
  const almost = /\b(?:almost|nearly|mostly|half(?:way)?|partly|kinda|basically)\s+(?:done|finished|through)\s+(?:with\s+)?(\d{1,2}|one|two|three|four|five|the first(?: one)?)\b/.exec(t)
  const done = /(?<!almost |nearly |mostly |halfway |half |partly |kinda |basically )\b(?:done|finished|completed|did)\s+(?:with\s+)?(\d{1,2}|one|two|three|four|five|the first(?: one)?)\b/.exec(t)
  const doneN = done ? Math.min(num(done[1]!.replace(/ one$/, "")), n) : 0
  const almostN = almost ? Math.min(num(almost[1]!.replace(/ one$/, "")), n) : 0
  return Array.from({ length: n }, (_, i) => ({
    label: `${label} ${i + 1}`,
    done: i < doneN,
    ...(i >= doneN && i < doneN + almostN ? { almost: true } : {}),
  }))
}

/**
 * The whole read. Null unless the line asks to add something to a list or a To Do day that you have, so
 * "add it to the phone" or "put that on a list with a name" stay with the other lanes.
 */
export function readListAdd(text: string, lists: NamedList[], opts: { sizes?: Map<string, number> } = {}): AddAsk | null {
  // Phones type curly apostrophes ("it’s called"); every pattern here is written with the straight one.
  const t = text.trim().replace(/[‘’]/g, "'")
  if (!t || t.length > 1200) return null
  const parts = sentences(t)
  for (let i = parts.length - 1; i >= 0; i--) {
    const s = parts[i]!
    const m = ADD.exec(s)
    if (!m) continue
    let rawTargets = m[3]!
    // "add it to a list with a name" is no list in particular.
    if (/^(?:a|an|some|another|one)\s+(?:new\s+|separate\s+|different\s+)?lists?\b/i.test(rawTargets.trim())) continue
    // A named thing is a short noun phrase, not "to existing item” like … i know ive added that".
    if (m[2] !== undefined && (/^to\b/i.test(m[2]) || /["“”]/.test(m[2]) || m[2].trim().split(/\s+/).length > 10)) continue
    const hedged = HEDGE.test(rawTargets)
    rawTargets = rawTargets.replace(HEDGE, "")
    // Only a list or a To Do: "add it to the phone" is not a filing.
    const saysList = /\blists?\b/i.test(rawTargets) || TODO_WORDS.test(rawTargets) || /["“”]/.test(rawTargets)
    if (!saysList) return null
    // Words after the last "list" ("… list i think, thanks") are not a place, unless they name a To Do day or a quote.
    const lastList = [...rawTargets.matchAll(/\blists?\b/gi)].pop()
    if (lastList) {
      const after = rawTargets.slice(lastList.index! + lastList[0].length)
      if (!TODO_WORDS.test(after) && !/["“”]/.test(after) && !/\b(?:today|tomorrow)\b/i.test(after)) rawTargets = rawTargets.slice(0, lastList.index! + lastList[0].length)
    }
    const targets = readTargets(rawTargets, lists, { hedged, sizes: opts.sizes })
    if (!targets.some((x) => x.kind !== "missing")) return null
    const deictic = m[2] === undefined
    const before = s.slice(0, m.index).trim()
    const thing = deictic ? [...parts.slice(0, i), before, ...parts.slice(i + 1)].filter(Boolean).join(" ") : m[2]!.trim()
    if (!thing) return null
    const { title, urgent } = titleFrom(thing)
    if (!title) return null
    const firstSentence = sentences(thing)[0] ?? ""
    const detail = deictic ? thing.slice(thing.indexOf(firstSentence) + firstSentence.length).trim() : ""
    return { title, detail, urgent, steps: readSteps(thing), targets, hedged }
  }
  return null
}

const COLON_ADD = /^\s*(?:please\s+)?(?:add|put|file|stick)\s+(?:to|on|onto|in|into)\s+(?:the\s+|my\s+)?([^:\n]{2,60}?)\s*:\s*([\s\S]+)$/i

/**
 * "add to christmas list: hummingbird feeder, external harddrive" — the list first, then the things, split on
 * commas, semicolons and new lines. The list part always reads as a list. Null for any other shape.
 * Why (2026-12-18, live): no lane took this shape, and the to-do amend read the whole tail as a list name.
 */
export function readColonAdd(text: string): { listPart: string; items: string[] } | null {
  const m = COLON_ADD.exec(text.trim().replace(/[‘’]/g, "'"))
  if (!m) return null
  const said = m[1]!.trim()
  const listPart = /\b(?:lists?|to[\s-]?dos?|todos?)\b/i.test(said) ? said : `${said} list`
  const items = m[2]!
    .split(/\s*(?:[,;\n]|\s-\s)\s*/)
    .map((s) => s.replace(/^(?:and|also|plus)\s+/i, "").replace(/[.!]+$/, "").trim())
    .filter((s) => s.length > 0 && s.length <= 120)
  if (!items.length || items.length > 30) return null
  return { listPart, items }
}
