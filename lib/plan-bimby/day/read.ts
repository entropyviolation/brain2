/**
 * lib/plan-bimby/day/read.ts — One message about the day → items with tiers (pure, rules only)
 *
 * The first sentence is the list. A later sentence that weighs things ("MUST be done is …", "… is important
 * as well") sets tiers on the items it names; it adds nothing. "X (and thus Y)" puts Y before X and gives Y
 * X's tier. Brackets after an item are its steps ("pack (my stuff and carls)") or an aside. The person's
 * words are kept as the titles. Nothing here reads a store.
 */

import { splitAside } from "@/lib/bim-flow/web-lane"
import type { DayTier } from "./types"

export interface ReadItem {
  title: string
  said: string
  tier: DayTier
  urgent: boolean
  subtasks: string[]
  note?: string
  /** Minutes said in the words ("for 20 min"). */
  minutes?: number
  /** Index of the item this one waits on. */
  after?: number
  /** When it is due at the latest, as said ("this week", "friday"). Turned into a date by `run.ts`. */
  due?: string
  reasons: string[]
}

export interface DayRead {
  items: ReadItem[]
  remarks: string[]
  trace: string[]
}

const SCOPE = /\b(rest of (?:the|my|to)?\s*day|today|tonight|this (?:morning|afternoon|evening)|before bed|by tonight|end of (?:the )?day)\b/i
const LEAD_VERB = /\b(have to|need to|needs to|gotta|got to|want to|wanna|must|should|going to|gonna|intend(?:ing)? to|to[- ]?do|things to do|get done|plan(?:s|ning)? (?:is|for|to)|(?:i'?d|i would|would) like to|hop(?:e|ing) to|trying to)\b/i
/**
 * A stretch of time that is not a day word: "before then", "until the countdown ends", "before 4:20", "in the next
 * hour". "before then" points at a time said just before (a countdown); `run.ts` finds it. 2026-12-18: "what I'd like to
 * finish before then is stretch, finish amazon order, …", said under a countdown, was never read as a plan.
 */
export const WINDOW = /\b(?:before|until|till|til|by)\s+(?:then|that|(?:the|my)\s+(?:timer|countdown|alarm)(?:\s+(?:ends|is up|goes off|runs out))?|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?![\w/])|\bin\s+the\s+next\s+(?:hour|half\s+hour|\d+\s*(?:min(?:ute)?s?|hours?|hrs?))\b/i
const ASK_PLAN = /\b(?:help me (?:plan|figure out|organi[sz]e)|plan (?:out )?(?:the rest of )?(?:my|the) day|what should i do (?:today|tonight|now|for the rest of the day))\b/i

const VERBS = new Set(
  "order buy get grab pick call text email ask stretch build exercise meditate journal nap borrow sew dance reply respond read write plan pack dye bleach shave paint sand water finish clean wash do make book send pay cook shower fold tidy start work fix update check review return schedule cancel print mail ship charge water feed walk run study practice edit record post upload download install renew sign fill submit drop bring take put organize sort wrap prep prepare go figure decide message answer trim paint cut vacuum mop iron hang unpack repack measure draft outline research look find apply file".split(" "),
)

const STOP = new Set(
  "a an the my our your some more any anything else other stuff things thing for to of on in at with and or then up out from by is are be been as well also i it that this do done get got must important very really just so too".split(" "),
)

/** One word, plural and tense removed, so "planning" meets "plan" and "legs" meets "leg". */
export function stem(word: string): string {
  let w = word
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3)
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2)
  else if (w.length > 4 && /(?:x|ch|sh|ss)es$/.test(w)) w = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1)
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w) && !/(?:ll|ss|ff)$/.test(w)) w = w.slice(0, -1)
  return w
}

/** Every word, stemmed, filler kept. For "is this word in that sentence". */
export function allWords(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).map(stem)
}

/** The words that name the thing. */
export function contentWords(text: string): string[] {
  return text.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !STOP.has(w)).map(stem)
}

/**
 * Does `phrase` name this item? At least half the item's words are in the phrase, and a single hit
 * on a two-word item must not be its verb alone ("plan" in "planning ny" is not "plan outfits").
 */
export function nameScore(title: string, phrase: string): number {
  const words = contentWords(title)
  if (!words.length) return 0
  const have = new Set(allWords(phrase))
  const hits = words.filter((w) => have.has(w))
  if (!hits.length) return 0
  const ratio = hits.length / words.length
  if (ratio < 0.5) return 0
  if (hits.length === 1 && words.length > 1 && hits[0] === words[0] && VERBS.has(words[0]!)) return 0
  return ratio + hits.length * 0.01
}

/** The index of the item a phrase names best, or -1. A tie is no answer. */
export function bestItem(titles: string[], phrase: string): number {
  let best = -1
  let top = 0
  let tied = false
  titles.forEach((t, i) => {
    const s = nameScore(t, phrase)
    if (s > top) {
      top = s
      best = i
      tied = false
    } else if (s && s === top) tied = true
  })
  return tied ? -1 : best
}

/** Split on a separator, never inside brackets. */
function splitOutside(text: string, sep: RegExp): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === "(") depth++
    if (ch === ")") depth = Math.max(0, depth - 1)
    if (depth === 0) {
      const m = sep.exec(text.slice(i))
      if (m && m.index === 0 && m[0].length) {
        out.push(cur)
        cur = ""
        i += m[0].length
        continue
      }
    }
    cur += ch
    i++
  }
  out.push(cur)
  return out.map((p) => p.trim()).filter(Boolean)
}

const firstWord = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/^(?:and|then|also|plus|to)\s+/i, "").trim().split(/\s+/)[0] ?? ""
const wordCount = (s: string) => s.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean).length

/** True when the words open with a doing word ("call mom"), so they can be a task. */
export const startsWithVerb = (s: string): boolean => VERBS.has(stem(firstWord(s)))

/** "pack (…) and plan outfits" is two things; "read marilyn text and reply" is one. A new thing starts with a verb and has an object. */
function splitAnd(part: string): string[] {
  const pieces = splitOutside(part, /^\s+and\s+/i)
  const out: string[] = []
  for (const p of pieces) {
    if (out.length && !(VERBS.has(stem(firstWord(p))) && wordCount(p) >= 2)) out[out.length - 1] += ` and ${p}`
    else out.push(p)
  }
  return out
}

const URGENT = /\b(as+a+p+|a\.s\.a\.p\.?|right away|right now|immediately|now{2,}|urgent(?:ly)?|first thing)\b/gi
const ASIDE = /\b(comes?|maybe|think|probably|is|are|was|mind|idk|not sure)\b/i

function minutesIn(text: string): number | undefined {
  const m = /\b(?:for\s+)?(\d+(?:\.\d+)?)\s*(min(?:ute)?s?|hrs?|hours?)\b/i.exec(text)
  if (!m) return undefined
  const n = Number(m[1])
  return Math.max(1, Math.round(/^h/i.test(m[2]!) ? n * 60 : n))
}

function toItem(raw: string): ReadItem | null {
  const brackets = [...raw.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!.trim()).filter(Boolean)
  const urgent = new RegExp(URGENT.source, "i").test(raw)
  const minutes = minutesIn(raw.replace(/\([^)]*\)/g, " "))
  const title = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(URGENT, " ")
    .replace(/\b(?:for\s+)?\d+(?:\.\d+)?\s*(?:min(?:ute)?s?|hrs?|hours?)\b/gi, " ")
    .replace(/^(?:(?:and|then|also|plus|oh)\s+)+/i, "")
    .replace(/^(?:i\s+)?(?:have to|need to|gotta|got to|want to|wanna|must|should)\s+/i, "")
    .replace(/\s+/g, " ")
    .replace(/[\s.!?,;:-]+$/g, "")
    .replace(/^[\s:;,.\-–—]+/, "")
    .trim()
  if (title.length < 3 || !/[a-z]{2,}/i.test(title)) return null
  const subtasks: string[] = []
  const notes: string[] = []
  for (const b of brackets) {
    const parts = b.split(/,|\band\b/i).map((p) => p.trim()).filter(Boolean)
    if (parts.length >= 2 && parts.every((p) => p.split(/\s+/).length <= 3 && !ASIDE.test(p))) subtasks.push(...parts)
    else notes.push(b)
  }
  return {
    title,
    said: raw.trim(),
    tier: "rest",
    urgent,
    subtasks,
    ...(notes.length ? { note: notes.join("; ") } : {}),
    ...(minutes ? { minutes } : {}),
    reasons: urgent ? ["You said it is urgent, so it goes first."] : [],
  }
}

/** Verbs that, said mid-phrase after a thing's object, start a new thing: "make full christmas list pick what i want". */
const RUN_ON = new Set("pick buy order book pack clean wash finish make plan schedule cancel renew submit organize sort wrap prepare prep decide figure unpack vacuum mop fold tidy send pay shave dye bleach sew fix".split(" "))

/** Two things said with no comma or "and" between them. Only after a verb and its object, before a word that is not filler. */
function splitRunOn(piece: string): string[] {
  if (/[()]/.test(piece)) return [piece]
  const words = piece.trim().split(/\s+/)
  if (!VERBS.has(stem(words[0]!.toLowerCase()))) return [piece]
  for (let i = 2; i < words.length - 1; i++) {
    const w = words[i]!.toLowerCase()
    const prev = words[i - 1]!.toLowerCase()
    if (!RUN_ON.has(w) || VERBS.has(stem(prev)) || STOP.has(prev) || prev === "to") continue
    return [words.slice(0, i).join(" "), ...splitRunOn(words.slice(i).join(" "))]
  }
  return [piece]
}

/** Words that comment on a thing rather than name one: "cleaning house helps u realize what things u need". */
const COMMENT = /\b(?:helps?\s+(?:u|you|me)|makes?\s+(?:u|you|me)\s+(?:realize|see|feel)|reali[sz]e|i\s+think|i\s+guess|lol)\b/i

/** "finish amazon order (add tights and order) cleaning house helps u realize …": a clause after a bracket is its own piece. */
const splitAfterBracket = (piece: string): string[] => {
  const m = /\)\s+(?=[a-z])/i.exec(piece)
  if (!m || !COMMENT.test(piece.slice(m.index + m[0].length))) return [piece]
  const cut = m.index + 1
  return [piece.slice(0, cut).trim(), piece.slice(cut).trim()].filter(Boolean)
}

function listItems(body: string, remarks?: string[]): ReadItem[] {
  const out: ReadItem[] = []
  for (const part of splitOutside(body, /^(?:[,;]|\s+then\s+|\s+and then\s+)/i)) {
    for (const piece of splitAnd(part).flatMap(splitAfterBracket).flatMap(splitRunOn)) {
      if (out.length && COMMENT.test(piece.replace(/\([^)]*\)/g, " "))) {
        remarks?.push(piece.replace(/[\s.!?,;:-]+$/g, ""))
        continue
      }
      const item = toItem(piece)
      if (item) out.push(item)
    }
  }
  return out
}

/** Brackets left open or never opened are dropped, so a "(" with no ")" does not swallow the rest of the line. */
export function balanceBrackets(text: string): string {
  const open: number[] = []
  const drop = new Set<number>()
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") open.push(i)
    else if (text[i] === ")") {
      if (open.length) open.pop()
      else drop.add(i)
    }
  }
  for (const i of open) drop.add(i)
  if (!drop.size) return text
  return [...text].map((ch, i) => (drop.has(i) ? " " : ch)).join("").replace(/ {2,}/g, " ")
}

const HEDGE_WORDS = /\b(?:prob(?:s|ably)?|def(?:initely)?|maybe|ideally|hopefully|for sure|at the latest|latest)\b/gi
const WEEKDAY = "(?:mon|tues|wednes|thurs|fri|satur|sun)day"
const DUE = new RegExp(`\\b(?:by|before|def(?:initely)?|for sure|must|latest)\\s+(?:by\\s+|before\\s+)?(?:the\\s+)?(?:end of\\s+)?(this week(?:end)?|next week|tomorrow|${WEEKDAY})\\b`, "i")
const TODAY_SOFT = /\b(?:prob(?:s|ably)?|maybe|ideally|hopefully|try(?:ing)? to)\s+(?:do (?:it )?)?today\b/i
const TODAY_HARD = /\b(?:def(?:initely)?|must|has to be|for sure)\s+(?:be\s+)?(?:done\s+)?today\b/i

/** The first colon that is not a clock's ("before 6:20 I intend to …" has none). */
const leadColon = (s: string): number => s.search(/(?<!\d):|:(?!\d)/)

/** The opening before the list, and the list. A colon, or a dash after a lead ("need to do asap probs today def this week - …"). */
function splitLead(sentence: string): { lead: string; body: string } {
  const colon = leadColon(sentence)
  if (colon > 0 && colon < 90) {
    const lead = sentence.slice(0, colon)
    if (SCOPE.test(lead) || WINDOW.test(lead) || LEAD_VERB.test(lead) || /\bplan\b/i.test(lead)) return { lead, body: sentence.slice(colon + 1) }
  }
  const dash = /\s+[-–—]+\s+/.exec(sentence)
  if (dash && dash.index > 0 && dash.index < 100) {
    const lead = sentence.slice(0, dash.index)
    if (SCOPE.test(lead) || LEAD_VERB.test(lead) || DUE.test(lead) || new RegExp(URGENT.source, "i").test(lead)) return { lead, body: sentence.slice(dash.index + dash[0].length) }
  }
  return { lead: "", body: stripLead(sentence) }
}

/** The list sentence with its opening removed ("what I have to do for the rest of the day:"). */
function stripLead(sentence: string): string {
  const colon = leadColon(sentence)
  if (colon > 0 && colon < 90) {
    const lead = sentence.slice(0, colon)
    if (SCOPE.test(lead) || WINDOW.test(lead) || LEAD_VERB.test(lead) || /\bplan\b/i.test(lead)) return sentence.slice(colon + 1)
  }
  const m = /^.{0,60}?\b(?:have to|need to|gotta|got to|want to|wanna|must|should|going to|gonna|intend(?:ing)? to|plan(?:ning)? to|(?:i'?d |i would |would )?like to|hop(?:e|ing) to|trying to)\b(?:\s+(?:do|get done|finish|get through|knock out))?/i.exec(sentence)
  let rest = m ? sentence.slice(m[0].length) : sentence
  // "… finish before then is stretch, …": the window and the "is" go, the list stays.
  if (m) rest = rest.replace(new RegExp(`^\\s*(?:${WINDOW.source})`, "i"), " ").replace(/^\s*(?:is|are|would be)\s+/i, " ")
  return rest.replace(HEDGE_WORDS, " ").replace(/\b(?:for |by |before |during )?(?:the )?(?:rest of (?:the|my) day|today|tonight|this (?:morning|afternoon|evening)|end of (?:the )?day)\b[:,]?/gi, " ")
}

const MUST = /\bmust\b|non[- ]?negotiable|ha(?:s|ve) to (?:be|get) done|no matter what|absolutely|top priorit|needs? to (?:be|get) done/i
const IMPORTANT = /\bimportant\b|\bpriorit|\bmatters?\b|\bshould really\b/i
const OPTIONAL = /\bif (?:i have |there'?s |i get )?time\b|\boptional\b|\bnice to have\b|\bcan wait\b|\bnot urgent\b|\bbonus\b/i
const FEELING = /\b(happy|love|glad|proud|excited|grateful|stressed|tired|anxious|overwhelmed|nervous|ugh+|feel(?:ing)?)\b/i
const THUS = /([^,.()]{2,48})\(\s*(?:and\s+)?(?:thus|so|therefore|hence|which means|meaning|so first|first)\s+([^)]{2,60})\)/gi

const quote = (s: string) => (s.length > 70 ? `${s.slice(0, 67)}…` : s)
const RANK: Record<DayTier, number> = { must: 0, important: 1, rest: 2 }

/**
 * Tier labels the person writes as headings: "must: restring guitar, call Hedy. important: send the stage plot.
 * maybe: work on the bridge". The label is the weight; the words after it, up to the next label, are its things.
 */
const TIER_LABEL_RE = /(?:^|(?<=[\s.,;!?]))(musts?(?:\s+do|\s+haves?)?|important|priority|maybe|if\s+(?:i\s+have\s+|there'?s\s+)?time|optional|nice\s+to\s+haves?|bonus|can\s+wait|extras?)\s*[:–—]\s*/gi

function labelTier(label: string): DayTier {
  const l = label.toLowerCase()
  return /^must/.test(l) ? "must" : /^(?:important|priority)/.test(l) ? "important" : "rest"
}

/** The labelled parts of a message, or null when it has none. */
function tierSections(flat: string): { pre: string; sections: { label: string; tier: DayTier; body: string }[] } | null {
  const hits = [...flat.matchAll(TIER_LABEL_RE)]
  if (!hits.length) return null
  const sections = hits.map((m, i) => {
    const end = i + 1 < hits.length ? hits[i + 1]!.index! : flat.length
    return { label: m[1]!.replace(/\s+/g, " ").toLowerCase(), tier: labelTier(m[1]!), body: flat.slice(m.index! + m[0].length, end).trim() }
  })
  return { pre: flat.slice(0, hits[0]!.index!).trim(), sections }
}

/** True when the message weighs its things under two or more different tier labels. */
export function hasTierLabels(text: string): boolean {
  const s = tierSections(text.replace(/\s+/g, " "))
  return !!s && new Set(s.sections.map((x) => x.tier)).size >= 2
}

function readLabelled(flat: string, parts: NonNullable<ReturnType<typeof tierSections>>): DayRead {
  const trace: string[] = []
  const remarks: string[] = []
  const items: ReadItem[] = []
  // The words before the first label ("plan the rest of my day.") are read as before; a bare ask is not a thing.
  if (parts.pre) {
    const pre = readDay(parts.pre)
    items.push(...pre.items.filter((it) => !SCOPE.test(it.title) && !ASK_PLAN.test(it.title)))
    remarks.push(...pre.remarks)
  }
  for (const sec of parts.sections) {
    const said = sec.body.replace(/[.!?]+\s*$/, "")
    const found = splitOutside(said, /^[.!?]+\s+/).flatMap((s) => listItems(s.replace(/[.!?]+$/, "")))
    for (const it of found) {
      it.tier = sec.tier
      it.reasons.push(`You put it under "${sec.label}:".`)
    }
    items.push(...found)
    trace.push(`${sec.tier === "must" ? "Must" : sec.tier === "important" ? "Important" : "If time"}, from "${sec.label}:": ${found.map((f) => f.title).join(", ") || "nothing"}.`)
  }
  return { items, remarks, trace: [`Found ${items.length} thing${items.length === 1 ? "" : "s"} under your labels.`, ...trace] }
}

/** The whole message → items, tiers, order links. Rules only. */
export function readDay(text: string): DayRead {
  // Why (2026-12-18, live): "in the meantime (before 6:20 I intend to …, finish amazon order (add tights) … . Only 1 hour"
  // left the first "(" open, so nothing after it split into sentences and "1 hour" became a thing's length.
  const flat = balanceBrackets(text)
    .replace(/\r/g, "")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "")
    .replace(/:\s*\n+/g, ": ")
    .replace(/([^.!?:\n])\n+/g, "$1, ")
    .replace(/\n+/g, " ")
    .trim()
  // "must: … important: … maybe: …": the labels are the weights (touring test, 2026-12-03, read them all as "if time").
  const labelled = tierSections(flat)
  if (labelled && (labelled.sections.length >= 2 || labelled.sections[0]!.tier !== "rest" || /^\s*$/.test(labelled.pre))) return readLabelled(flat, labelled)
  const sentences = splitOutside(flat, /^[.!?]+\s+/).map((s) => s.replace(/[.!?]+$/, "").trim()).filter(Boolean)
  const remarks: string[] = []
  const trace: string[] = []
  if (!sentences.length) return { items: [], remarks, trace }

  const head = splitLead(sentences[0]!)
  const items = listItems(head.body, remarks)
  trace.push(`Found ${items.length} thing${items.length === 1 ? "" : "s"} in your list.`)
  // "asap probs today def this week": the opening weighs every thing on the list.
  if (head.lead && items.length) {
    const urgent = new RegExp(URGENT.source, "i").test(head.lead)
    const due = DUE.exec(head.lead)?.[1]?.toLowerCase()
    const hard = TODAY_HARD.test(head.lead)
    const soft = TODAY_SOFT.test(head.lead)
    const tier: DayTier | null = hard ? "must" : urgent || soft ? "important" : null
    if (urgent || due || tier) {
      const when = [hard ? "today for sure" : soft ? "today if you can" : "", due ? `by ${due === "this week" || due === "next week" ? "the end of " + due : due} at the latest` : ""].filter(Boolean).join(", ")
      const why = `You said "${quote(head.lead.trim())}"${urgent ? ": as soon as you can" : ""}${when ? `${urgent ? "," : ":"} ${when}` : ""}.`
      for (const it of items) {
        if (urgent) it.urgent = true
        if (due) it.due = due
        if (tier && RANK[tier] < RANK[it.tier]) it.tier = tier
        it.reasons.unshift(why)
      }
      trace.push(`${why} That goes on all ${items.length}${tier ? `, as ${tier === "must" ? "musts" : "important"}` : ""}${tier === "important" && due ? ` for today and a deadline of ${due}` : ""}.`)
    }
  }

  for (const s of sentences.slice(1)) {
    const tier: DayTier | null = MUST.test(s) ? "must" : IMPORTANT.test(s) ? "important" : OPTIONAL.test(s) ? "rest" : null
    if (tier) {
      const named = items.filter((it) => nameScore(it.title, s) > 0)
      if (named.length) {
        for (const it of named) {
          if (tier === "rest" || RANK[tier] < RANK[it.tier]) {
            it.tier = tier
            it.reasons.push(tier === "must" ? `You said it must be done: "${quote(s)}".` : tier === "important" ? `You said it is important: "${quote(s)}".` : `You said it can wait: "${quote(s)}".`)
          }
        }
        trace.push(`${tier === "must" ? "Must" : tier === "important" ? "Important" : "If time"}, from "${quote(s)}": ${named.map((n) => n.title).join(", ")}.`)
        continue
      }
      // A weighing sentence that names nothing on the list brings its own things.
      const more = listItems(stripLead(s.replace(MUST, " ").replace(IMPORTANT, " ").replace(/\b(?:be done|is|are|also|as well)\b/gi, " ")))
      for (const it of more) {
        it.tier = tier
        it.reasons.push(`From "${quote(s)}".`)
      }
      if (more.length) {
        items.push(...more)
        continue
      }
    }
    if (FEELING.test(s) && !VERBS.has(stem(firstWord(s)))) {
      remarks.push(s)
      continue
    }
    // "also i prob will have to do my laundry can you find out …?": the thing to do is on the list, the question is kept.
    const aside = splitAside(s)
    if (aside.todo && aside.question !== s) {
      const item = toItem(aside.todo)
      if (item && !items.some((it) => nameScore(it.title, item.title) > 0)) {
        item.reasons.push(`Said in passing: "${quote(s)}".`)
        items.push(item)
        trace.push(`"${item.title}" was said beside a question; the question is kept as a remark.`)
      }
      remarks.push(aside.question)
      continue
    }
    const more = listItems(stripLead(s))
    if (more.length && more.some((m) => VERBS.has(stem(firstWord(m.title))))) items.push(...more)
    else remarks.push(s)
  }

  // "respond to texts (some pretty important ones)": a bracket that weighs its own thing.
  for (const it of items) {
    if (it.note && it.tier === "rest" && (MUST.test(it.note) || IMPORTANT.test(it.note))) {
      it.tier = MUST.test(it.note) ? "must" : "important"
      it.reasons.push(`You said so beside it: "${quote(it.note)}".`)
      trace.push(`"${it.title}" is ${it.tier === "must" ? "a must" : "important"}, from "${quote(it.note)}".`)
    }
  }

  // "paint shelf (and thus order paint)": the bracket comes first and carries the same weight.
  const titles = items.map((i) => i.title)
  for (const m of flat.matchAll(THUS)) {
    const later = bestItem(titles, m[1]!)
    const first = bestItem(titles, m[2]!)
    if (later < 0 || first < 0 || later === first) continue
    items[later]!.after = first
    items[later]!.reasons.push(`Waits on "${items[first]!.title}".`)
    if (RANK[items[later]!.tier] < RANK[items[first]!.tier]) items[first]!.tier = items[later]!.tier
    items[first]!.reasons.push(`Needed for "${items[later]!.title}", so it carries the same weight and comes first.`)
    trace.push(`"${items[first]!.title}" comes before "${items[later]!.title}", from "${quote(m[0]!.trim())}".`)
  }
  return { items, remarks, trace }
}

/** A message that lists the day: a day word, a "have to" word, and at least three things. Not a command. */
export function looksLikeDayPlan(text: string): boolean {
  const t = text.trim()
  if (t.length < 24 || /^(?:to ?do(?: today)?|log|note|inbox|shopping|track|do|groc\w*)\s*[:-]/i.test(t)) return false
  if (!hasTierLabels(t) && (!(SCOPE.test(t) || WINDOW.test(t)) || !(LEAD_VERB.test(t) || /\bplan\b/i.test(t)))) return false
  const items = readDay(t).items
  // "buy milk, eggs and bread" is one errand, not a day: most of the things must be things to do.
  return items.length >= 3 && items.filter((i) => startsWithVerb(i.title)).length >= Math.ceil(items.length / 2)
}

/** "help me plan the rest of my day" with no list in it: BIM asks for the list. */
export function wantsDayPlan(text: string): boolean {
  return ASK_PLAN.test(text) && readDay(text).items.length < 3
}
