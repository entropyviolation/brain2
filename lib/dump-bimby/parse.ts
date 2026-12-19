/**
 * lib/dump-bimby/parse.ts — A brain dump, read into its parts (pure, rules only)
 *
 * A brain dump is one long message with no clocks that says many things at once: plans
 * ("gotta book arkansas tickets", "send hypatia and lynn margulis mail ASAP!!!"), a deadline
 * ("right now (before 2pm) need to clean entire house"), a dose ("took one of my last ones"),
 * something on the way ("carl has a refill on the way"), a note to BIM about BIM, and the
 * rest. Each plan is an `Intention` with the words it came from, how urgent it was said, and a
 * deadline when one is named. Nothing here reads a store; `run.ts` does the matching.
 */

import { readAnchor, readAnchorClock, readMentions } from "@/lib/before-bimby/parse"
import { parseClock } from "@/lib/ingest/bim-facts"
import { looksLikeRecipe } from "@/lib/kitchen-bimby/parse"
import { sentences } from "@/lib/thought-patterns/patterns"

export interface Intention {
  /** The step, sentence case, as it would read on a to-do. */
  title: string
  /** The words it came from. */
  source: string
  /** 0 none, 4 ASAP or !!!, 5 right now or before a clock today. */
  urgency: 0 | 4 | 5
  /** A clock it must be done by, today (ms). */
  by?: number
  /** "Needs 2.5 and balls first": what the step waits on, when said. */
  gate?: string
  /** "Carl gets home": the event it must be done before (`lib/before-bimby/`). */
  before?: string
  /** False for a "best case" thing from the list after such an event. */
  required?: boolean
}

export interface DumpRead {
  intentions: Intention[]
  /** A dose said in passing: the drug word, and the words. */
  intake?: { drug: string; source: string; last: boolean }
  /** Things on the way: "Carl has a refill on the way". */
  waiting: string[]
  /** What was said to BIM about BIM ("you shouldn't log so much"). */
  feedback: string[]
  /**
   * A brief the reader could not split into a step: "need to fix habits habit settings for … and simplify it way
   * down". Too long to be one To Do, and a real piece of work, so it is kept whole on a list instead of a log line
   * (2026-12-04: three such dumps read "0 plans").
   */
  briefs: string[]
  /** Sentences that are none of these: kept for one optional log line. */
  rest: string[]
  /** A long quoted block was left out: it is not the person's words. */
  quoted: boolean
  /**
   * One goal said with a clock ("my goals are to ship the CDs … until midnight"). Tonight's objective,
   * not a life-goal and not a brief: the clock is the deadline and "done when" is the note.
   */
  deadline?: DeadlineGoal
}

/** One goal, one clock. `said` is the reply's wording; `title` is the to-do. */
export interface DeadlineGoal {
  title: string
  said: string
  /** "midnight", "2pm", as the reply names the clock. */
  clockWord: string
  /** Due then, today (ms). Midnight is 11:59 PM. */
  by: number
  /** The definition of done, without the words "done when". */
  doneWhen?: string
  source: string
}

const PLAN_LEAD = String.raw`(?:i\s+)?(?:really\s+|definitely\s+|still\s+)?(?:going to have to|gonna have to|need to|needa|have to|gotta|got to|must|should|want to|wanna|gonna|going to|to do:?)`
const STEP_VERBS = String.raw`charge|change|book|call|text|send|mail|email|write|make|get|buy|order|pick up|return|cancel|clean|wash|pay|finish|schedule|plan|pack|figure out|fix|clear|file|submit|apply|print|renew|sign|post|ship|wrap|bake|reply|respond|follow up|reach out|check|go to|drop off`
const LEAD_RE = new RegExp(String.raw`\b${PLAN_LEAD}\s+`, "i")
const VERB_START = new RegExp(String.raw`^(?:${STEP_VERBS})\b`, "i")
const FILLER_START = /^(?:and|also|but|so|then|plus|oh and|anyway,?)\s+/i
const URGENT_ONLY = /^(?:asap|now|today|urgent|immediately)[!.\s]*$/i
const ASAP = /\basap\b|!{3,}|\burgent\b/i
const NOW = /\bright (?:the fuck )?now\b|\bimmediately\b|\brn\b/i
const BEFORE = /\(?\s*\b(?:before|by)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?|noon|midnight)\s*\)?/i
/** Words after the step that only say how much it matters. */
const TAIL = /\s+(?:once and for all|and be\b.*|so (?:that|i)\b.*|because\b.*|whatever|also|too|asap|lol|tho|though)\s*$/i
const PEOPLE_VERBS = /^(send|text|call|mail|email|write)\s+(.+?)\s+((?:snail )?mail|a (?:letter|card|text)|letters?|cards?|thank (?:you|u) notes?)$/i
const DRUG_RE = /\b(melatonin|ibuprofen|advil|tylenol)\b/i
const DRUG_PRONOUN = /\b(?:took|taken|taking|popped|had)\s+(?:one|1|another|my|a|an|two|2)\b/i
const BIM_WORDS = /\b(?:bim|llm mode|logging|log so much|you(?:'re| are)? learning|you should(?:n'?t)?|i would rather you|maybe you|stop (?:asking|logging)|don'?t (?:ask|log))\b/i

const clean = (s: string) =>
  s
    .replace(/[!]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:-]+|[\s,;:.-]+$/g, "")
    .trim()

const clip = (s: string) => (s.length > 140 ? `${s.slice(0, 137)}…` : s)

const sentenceCase = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/** "my goals are to ship the CDs". The clock is read separately, so a life-goal with no clock stays a life-goal. */
const GOAL_BODY = /\bmy goals?\s+(?:are|is)\s+to\s+([^.\n]{8,300})/i
/** "until at least midnight", "by 2pm", "before noon". "by double-clicking" is not a clock. */
const DEADLINE_CLOCK = /\b(?:until|till|by|before)\s+(?:at least\s+)?(?:midnight|noon|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i
const OPEN_BY_CLICK = /\bincluding\s+(the\s+.+?)\s+(?:that|which)\s+(?:anybody|anyone|everybody|everyone)\s+can\s+open\s+(?:just\s+)?by\s+double[\s-]?clicking(?:\s+it)?/i

/**
 * A single goal with a clock is tonight's objective. A life-goal phrase with no clock is not.
 * The quoted block is not the person's words, so it cannot supply the goal or the clock.
 */
export function hasDeadlineGoal(text: string): boolean {
  const t = stripQuoted(text).text
  return GOAL_BODY.test(t) && DEADLINE_CLOCK.test(t)
}

/** The goal, the clock as 11:59 PM when it is midnight, and the done-when when one was said. */
export function readDeadlineGoal(text: string, now: Date): DeadlineGoal | null {
  if (!hasDeadlineGoal(text)) return null
  const bare = stripQuoted(text).text
  const goal = GOAL_BODY.exec(bare)
  const clock = DEADLINE_CLOCK.exec(bare)
  if (!goal || !clock) return null
  let body = clean(goal[1]!)
  let doneWhen: string | undefined
  const open = OPEN_BY_CLICK.exec(body)
  if (open) {
    doneWhen = `${clean(open[1]!)} opens on a double-click`
    body = clean(body.slice(0, open.index).replace(/,\s*$/, ""))
  }
  const explicit = /\bdone when\s+([^.\n]{4,160})/i.exec(bare)
  if (explicit) doneWhen = clean(explicit[1]!)
  body = clean(body.replace(/^fully\s+/i, "").replace(/^finish and\s+/i, ""))
  const title = sentenceCase(body)
  if (!title) return null
  const word = clock[0]!.replace(/^(?:until|till|by|before)\s+(?:at least\s+)?/i, "").toLowerCase().replace(/\s+/g, "")
  const midnight = word === "midnight"
  const at = midnight ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59) : parseClock(`at ${clock[0]!.replace(/^.*\b(?:until|till|by|before)\s+(?:at least\s+)?/i, "")} today`, now)
  if (!at) return null
  return {
    title,
    said: title.charAt(0).toLowerCase() + title.slice(1),
    clockWord: midnight ? "midnight" : word,
    by: at.getTime(),
    ...(doneWhen ? { doneWhen } : {}),
    source: clip(goal[0]!),
  }
}

/** Whether a message is a brain dump: long, fewer than two clocks, and at least two plans — or one goal with a clock. */
export function looksLikeDump(text: string): boolean {
  const t = text.trim()
  if (/\badd to\b/i.test(t) || looksLikeRecipe(t)) return false
  // A single goal with a clock is a dump. Several plans are no longer required, and the 160-character floor does not apply.
  if (hasDeadlineGoal(t)) return true
  if (t.length < 160) return false
  if ((t.match(/\b\d{1,2}:\d{2}\b/g) ?? []).length >= 2) return false
  const leads = (t.match(new RegExp(String.raw`\b${PLAN_LEAD}\b`, "gi")) ?? []).length
  const starts = sentences(t).filter((s) => VERB_START.test(s.replace(FILLER_START, ""))).length
  return leads + starts >= 2
}

/** Parts of one sentence that can each hold a plan: split before "also" / "and need to" / "and <verb>". */
function parts(sentence: string): string[] {
  const s = sentence.replace(/\s*\(\s*(?=(?:or|i|knowing)\b)/gi, " — ").replace(/\)/g, "")
  return s
    .split(new RegExp(String.raw`\s+(?=(?:and\s+|also\s+|but\s+)${PLAN_LEAD}\b)|\s+(?=also\s+(?:${STEP_VERBS})\b)|\s*[;]\s*`, "i"))
    .map((p) => p.trim())
    .filter(Boolean)
}

/** One plan from one part, or null. `prevVerb` carries "and alan thank u note" onto the last verb. */
function readPart(part: string, prevVerb: string | null, now: Date, said: string): { intentions: Intention[]; verb: string | null } | null {
  let body = part.replace(FILLER_START, "").replace(FILLER_START, "")
  // "clean house before 2pmish when Carl gets home": the event is the deadline, and its clock when said.
  const event = readAnchor(body)
  let before: string | undefined
  let by: number | undefined
  if (event) {
    before = event.anchor.label
    by = readAnchorClock(body, event.anchor.key, now) ?? undefined
    body = `${body.slice(0, event.index)} ${body.slice(event.end)}`
  }
  const urgency: Intention["urgency"] = NOW.test(body) || BEFORE.test(body) || before ? 5 : ASAP.test(body) ? 4 : 0
  const clockBy = BEFORE.exec(body)
  if (clockBy) {
    const at = parseClock(`at ${clockBy[1]} today`, now)
    if (at) by = at.getTime()
    body = body.replace(BEFORE, " ")
  }
  body = body.replace(NOW, " ").replace(/\b(?:but\s+)?(?:right\s+)?the fuck\b/gi, " ").replace(/\basap\b/gi, " ")
  let gate: string | undefined
  // "Need 2.5 and balls (…) to call cap again": the need is a gate, the step comes after "to".
  const need = /^(?:i\s+)?need\s+(.{1,60}?)\s+to\s+(.+)$/i.exec(clean(body))
  if (need && !/^to\b/i.test(need[1]!) && VERB_START.test(need[2]!)) {
    gate = clean(need[1]!.replace(/\s+—.*$/, ""))
    body = need[2]!
  } else {
    const lead = LEAD_RE.exec(body)
    if (lead) body = body.slice(lead.index + lead[0].length)
    else if (!VERB_START.test(clean(body))) {
      // No verb of its own: a short "and alan/hedy thank u note and necklace" after a plan takes that plan's verb.
      const words = clean(body).split(/\s+/).length
      if (prevVerb && /^(?:and|also|plus)\b/i.test(part.trim()) && words <= 8 && !/\b(?:is|was|are|be|it|i|everything|stuff|things|etc)\b/i.test(body)) body = `${prevVerb} ${clean(body)}`
      else return null
    }
  }
  body = clean(body.replace(/\s+—.*$/, ""))
  for (let i = 0; i < 3; i++) body = body.replace(TAIL, "").trim()
  body = clean(body.replace(/\b(make|get|buy)\s*\/\s*(make|get|buy)\b/i, "$1 or $2"))
  if (!body || !VERB_START.test(body) || body.split(/\s+/).length > 16) return null
  const verb = VERB_START.exec(body)![0].toLowerCase()
  // "send hypatia and lynn margulis and hedy lamarr mail" is one step per person.
  const ppl = PEOPLE_VERBS.exec(body)
  if (ppl && /\band\b|,/.test(ppl[2]!)) {
    const names = ppl[2]!.split(/\s*(?:,|\band\b)\s*/i).map((n) => n.trim()).filter(Boolean)
    if (names.length >= 2 && names.every((n) => n.split(/\s+/).length <= 3)) {
      return {
        verb,
        intentions: names.map((n) => ({ title: sentenceCase(`${ppl[1]!.toLowerCase()} ${titleName(n)} ${ppl[3]!.toLowerCase()}`), source: said, urgency, ...(by ? { by } : {}), ...(gate ? { gate } : {}) })),
      }
    }
  }
  return { verb, intentions: [{ title: sentenceCase(body), source: said, urgency, ...(by ? { by } : {}), ...(gate ? { gate } : {}), ...(before ? { before } : {}) }] }
}

/** "lynn margulis" → "Lynn Margulis". Only for names in a split, where the words are people. */
function titleName(n: string): string {
  return n.replace(/\b[a-z]/g, (c) => c.toUpperCase())
}

/** A quoted block of this length is a paste or a voice-transcript artifact, not the person's own words. */
const PASTE_MIN = 40
/** A list prefix ("brain2: …") says where the words go; it is not part of the first sentence. */
const LIST_PREFIX = /^(?:brain2|log|inbox|todo|to-?do|plan|note|groc)\s*:\s*/i

const quoteChar = (ch: string | undefined) => ch === '"' || ch === "“" || ch === "”"

/**
 * The words without a long quoted block, whether one was there, and the blocks dropped (their text, unquoted).
 * A quoted block is an opening quote, 40+ characters with no quote in them, then a closing quote: a paste, not
 * the person's own words.
 *
 * _2026-12-18:_ the old regex `["“][^"”]{40,}["”]` re-matched a short phrase's closing quote as the next
 * block's opening quote. A dump that answered two Ask-me questions with a pasted Amazon order ("Christmas
 * Cards" … "Order Summary … $14.99") stripped the person's own middle and filed the order's lines ("Print",
 * "Ship to") as Inbox items. The scanner keeps a short pair whole, so only the paste is dropped.
 */
export function stripQuoted(text: string): { text: string; dropped: boolean; pastes: string[] } {
  let out = ""
  let dropped = false
  const pastes: string[] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (!quoteChar(ch)) {
      out += ch
      i += 1
      continue
    }
    let j = i + 1
    while (j < text.length && !quoteChar(text[j])) j += 1
    if (j < text.length && j - i - 1 >= PASTE_MIN) {
      dropped = true
      pastes.push(text.slice(i + 1, j))
      i = j + 1
    } else if (j < text.length) {
      // A short quoted phrase is kept whole; its closing quote is its pair, never the next block's open.
      out += text.slice(i, j + 1)
      i = j + 1
    } else {
      out += ch
      i += 1
    }
  }
  return { text: out, dropped, pastes }
}

/** The verbs a brief may start with: the to-do verbs, and the work verbs a plan about the app uses. */
const BRIEF_VERBS = String.raw`${STEP_VERBS}|bring|add|improve|simplify|restore|update|upgrade|redesign|rework|rewrite|merge|split|remove|delete|rename|start|stop|review|test|learn`
/** "my goals are to fully finish", "need to first make sure": the lead, the soft words, then the verb. */
const BRIEF_LEAD = new RegExp(
  String.raw`\b(?:my goals? (?:are|is) to|(?:i )?(?:want to|wanna|need to|needa|have to|got to|gotta|going to|gonna)|must|should)\s+(?:(?:first|also|really|just|then|now|actually|probably|definitely|still|fully|finally|honestly)\s+)*(?:${BRIEF_VERBS})\b`,
  "i",
)
/** The first work verb, which is where a brief's title starts ("premultiuser want to bring back the tutorial"). */
const FIRST_BRIEF_VERB = new RegExp(String.raw`\b(?:${BRIEF_VERBS})\b`, "i")

/** "make a note that", "note that", "remember that": how the line is said, not the work. */
const NOTE_LEAD = /^(?:please\s+)?(?:(?:make|take|leave|add|write)\s+(?:a\s+)?note\s+(?:that|to|of|about)?|note\s+(?:that|to)|remember\s+(?:that|to))\s+/i

/** "need to fix habits habit settings for surreeeeeeee…" → "Fix habits habit settings": the step, not the reasoning. */
export function briefTitle(sentence: string): string {
  let t = clean(sentence).replace(/^(?:and|also|but|so|then|plus|oh and|anyway,?)\s+/i, "").replace(NOTE_LEAD, "").replace(LEAD_RE, "")
  t = clean(t.replace(/^(?:also|and|but)\s+/i, ""))
  // "premultiuser want to bring back …": start at the work, not at the noise in front of it.
  const first = FIRST_BRIEF_VERB.exec(t)
  if (first && first.index > 0 && first.index <= 30) t = clean(t.slice(first.index))
  if (t.length > 80) {
    // The first "because / so / when …" at least 20 characters in: "implement that X because …" keeps "that X".
    const cut = [...t.matchAll(/\s+(?:for|because|so|when|like|which|that|or whatever)\s+/gi)].find((m) => m.index! >= 20)
    if (cut) t = t.slice(0, cut.index)
  }
  return sentenceCase(clip(t))
}

/**
 * A sentence that is a plan but not a step: it carries a step verb and says how much it matters, and `readPart`
 * dropped it for being longer than a to-do. "also add more to double clicking habit box button for more info".
 */
export function looksLikeBrief(sentence: string): boolean {
  const t = sentence.trim()
  if (t.split(/\s+/).length < 5) return false
  const body = t.replace(FILLER_START, "")
  if (new RegExp(String.raw`^(?:${BRIEF_VERBS})\b`, "i").test(body)) return true
  return BRIEF_LEAD.test(t)
}

export function readDump(text: string, now: Date): DumpRead {
  const { text: unquoted, dropped } = stripQuoted(text)
  const said = unquoted.replace(LIST_PREFIX, "")
  const deadline = readDeadlineGoal(unquoted, now) ?? undefined
  const out: DumpRead = { intentions: [], waiting: [], feedback: [], briefs: [], rest: [], quoted: dropped, ...(deadline ? { deadline } : {}) }
  let prevVerb: string | null = null
  for (const s of sentences(said)) {
    // "ASAP!!!!" on its own marks the plan before it.
    if (URGENT_ONLY.test(s.replace(/!+/g, "!").trim()) || /^!+$/.test(s)) {
      const last = out.intentions[out.intentions.length - 1]
      if (last && last.urgency < 4) last.urgency = 4
      continue
    }
    if (BIM_WORDS.test(s) && /\byou\b/i.test(s)) {
      out.feedback.push(clean(s))
      continue
    }
    const drug = DRUG_RE.exec(s)
    if (drug && DRUG_PRONOUN.test(s) && !out.intake) out.intake = { drug: drug[1]!.toLowerCase(), source: clean(s), last: /\b(?:one of my last|my last)\b/i.test(s) }
    const way = /\b([a-z]+(?:\s[a-z]+)?)\s+(?:has|have|got|is getting|ordered)\s+(?:a |an |the |my |me a )?([a-z ]{2,30}?)\s+on the way\b/i.exec(s)
    if (way) out.waiting.push(sentenceCase(`${titleName(way[1]!.replace(/^(?:knowing|since|and|but)\s+/i, ""))} has ${way[2]!.trim()} on the way`))
    let took = false
    for (const p of parts(s)) {
      const read = readPart(p, prevVerb, now, clip(s))
      if (!read) continue
      took = true
      prevVerb = read.verb
      out.intentions.push(...read.intentions)
    }
    if (!took) prevVerb = null
    if (took || drug || way) continue
    // The deadline goal is its own row (a required to-do), not a brief and not a log line.
    if (deadline && GOAL_BODY.test(s)) continue
    // A sentence the reader could not make a step of, that is still a piece of work, is a brief: kept whole.
    if (looksLikeBrief(s)) out.briefs.push(clean(s))
    else out.rest.push(clean(s))
  }
  // An event named as a deadline ("before 2pmish when Carl gets home") and the lists said after it
  // ("Bare minimum - change sheets, …", "Best case …"): each thing is a plan due before it.
  const event = readAnchor(said)
  if (event) {
    const by = readAnchorClock(text, event.anchor.key, now) ?? undefined
    const used = new Set<string>()
    for (const it of readMentions(said, event.anchor.key, now)) {
      if (it.source) used.add(clean(it.source))
      if (out.intentions.some((i) => i.title.toLowerCase() === it.title.toLowerCase())) continue
      out.intentions.push({ title: it.title, source: clip(it.source ?? said), urgency: it.required ? 5 : 0, ...(by ? { by } : {}), before: event.anchor.label, required: it.required })
    }
    out.rest = out.rest.filter((r) => !used.has(r))
  }
  // One plan said twice in the dump is one plan.
  const seen = new Set<string>()
  out.intentions = out.intentions.filter((i) => {
    const k = i.title.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return out
}
