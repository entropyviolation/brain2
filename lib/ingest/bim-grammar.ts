/**
 * lib/ingest/bim-grammar.ts — The day-stream grammar: plain lines read in code, before any model
 *
 * Fix 3 of `docs/BIM_CHAT_USAGE.md` §7. Most of what the person types is short and in a few shapes they use
 * every day. Before this, every one of them fell to a plain log. Each part of a line becomes one of BIM's own
 * commands, so the executor writes it and `undo` takes it back:
 *
 *   to do    "need to / have to / gotta / must X"            → a To Do with no day; `todo today: X` only when the line
 *                                                               says today / tonight / asap / now / later, tomorrow's when it says so
 *            "need to X before monday (hanukkah at our house)" → To Do X due before Monday, and the brackets
 *                                                               planned on Monday (a Plan event)
 *            "figure out / plan / look into / research X"    → `todo today: <the same words>`
 *   want     "need more X / want X / iso X / order X"        → `needed: X`
 *   intake   "took / taking / sip / hitting / Nth / another" + a known pill or drink → `intake drug|drink: X`
 *   start    "starting X / X-ing rn / X-ing since 4:46"      → `currently X` (at 4:46 for "since")
 *   start    "still X-ing / working on X / going on a walk"  → `currently X`
 *   stop     "done with X / finished X / home from X"        → `stopped X`
 *   wake     "up / woke up / woke in the night"              → `stopped Sleep`
 *   did      "changed my outfit / changed into X"            → `log: X` (a Text log line, with the log point)
 *   habit    "doing a facemask so counts as skincare"        → `did: skincare -- doing a facemask` (done today, the rest is the cell's note)
 *
 * A stop with nothing open to stop becomes a Tracking event at the send time ("done with shower"), so a
 * status line is never only a log line.
 *
 * A line is split on commas, "also", "then" and a mid-line "now"; a part that reads as none of these is kept as
 * a log line, so nothing said is lost. A question, a command, a line over 200 characters and a line with no part
 * that reads are left for the other lanes. Pure: no stores.
 */

import type { IntakeClass } from "@/lib/time-entries"

export type GrammarPiece =
  /** `before`: the day words it is due before ("monday"); `by` when said "by monday", so that day still counts. */
  /** `dayOffset` null: a To Do with no day. Only a said day ("today", "asap", "tomorrow") puts it on one. */
  | { kind: "todo"; what: string; dayOffset: 0 | 1 | null; before?: string; by?: true }
  | { kind: "plan"; what: string; day: string }
  | { kind: "want"; what: string }
  | { kind: "intake"; what: string; cls: IntakeClass }
  | { kind: "start"; what: string; since?: { h: number; m: number; pm?: boolean } }
  | { kind: "stop"; what: string; said?: string; daily?: boolean }
  | { kind: "did"; what: string }
  | { kind: "habit"; what: string; note: string }
  | { kind: "rest"; what: string }

/** Pills and smokes the person names, then drinks. A word here is what makes "took X" an intake and not "took a nap". */
const DRUGS = String.raw`pills?|meds|medication|vitamins?|b\d+|chlorophyll?|melatonin|ibuprofen|advil|tylenol|caffeine|cigs?|cigarettes?|nicotine|vape`
const DRINKS = String.raw`red ?bull|redbulls?|energy drinks?|monster|celsius|coffee|espresso|latte|cold brew|matcha|tea|yerba(?: mate)?|yerb|mate|water|beer|wine|seltzer|soda|kombucha|smoothie`
/** "a lil bit ago", "an hour ago": when, not what. */
const AGO_TAIL = /\s+(?:a\s+)?(?:(?:lil|little|bit|few|while|min(?:ute)?s?|hours?|an?|\d+)\s+)*(?:bit\s+)?ago$/i
const DRUG_RE = new RegExp(String.raw`\b(?:${DRUGS})\b`, "i")
const DRINK_RE = new RegExp(String.raw`\b(?:${DRINKS})\b`, "i")
const INTAKE_VERB = /^(?:(?:i|we)(?:\s+all|\s+both)?\s+)?(?:just\s+)?(?:took|taking|take|takin|having|had|drinking|drank|sipping|sip|hitting|hit|smoking|smoked|smokin|finishing|finished|popped|popping|another|(?:\d+)(?:st|nd|rd|th))\b/i

/** Words at the edge of a part that carry no meaning for the filing. */
const LEAD = /^(?:(?:als+o+|and|ok(?:ay)?|so|but|btw|plus|then|ya|yeah|lol|ugh|oh)\b[\s,:-]*)+/i
const TAIL = /[\s,]*(?:\b(?:btw|lol|ya|yay+|tho|though|i think|idk|rn|right now|now|today)\b[\s!.]*)+$/i

/** "reallllly" → "realy": stretched letters, for matching only. */
const unstretch = (s: string) => s.replace(/(\p{L})\1{2,}/gu, "$1")

/** A smiley at the end (":)", "(:", ":D", "<3") is tone, not words. */
const SMILEY = /(?:\s*(?:[:;=]-?[)(DPp3]+|\(+:|<3+))+\s*$/

const clean = (s: string) => s.replace(/\s*\bbtw\b/gi, "").replace(LEAD, "").replace(SMILEY, "").replace(/[\s!.,;]+$/g, "").trim()

const TODO = /^(?:(?:today|tonight|tomorrow|tmrw|tmr)\s*,?\s+)?(?:i\s+)?(?:(?:really|still|def(?:initely)?|seriously|actually)\s+)*(?:need to|have to|has to|gotta|got to|must(?:\s+must)*|ha(?:ve|s) got to)\s+(.+)$/i
/**
 * A bare order to yourself: an errand verb first ("pay for the internet asap", "CANCEL ALL STREAMING!!!"). It is a
 * To Do only with an urgency cue (a today word, "!!" or all caps); with none it may be a note, so the model reads
 * it. 2026-12-13: "pay … asap because it got cut off" went to the model and was logged as a past event.
 */
const IMPERATIVE = /^(?:please\s+|pls\s+)?((?:pay|call|book|cancel|email|e-mail|text|send|renew|schedule|reschedule|buy|return|file|submit|sign|refill|order|mail)\s+(?!(?:day|check|stub|phone|me\b|from\b|was\b|is\b|got\b))\S.*)$/i
/** Shouting: "!!" or a line of at least eight letters with none in lower case. */
const SHOUTED = (s: string) => /!!/.test(s) || ((s.match(/\p{L}/gu) ?? []).length >= 8 && !/\p{Ll}/u.test(s))
/** "… because it got cut off": the why, kept after a dash, not read for day words. */
const BECAUSE = /\s+(?:because|bc|cuz|cause|since)\s+(.+)$/i
const TODO_HEAD = /^(?:to[\s-]?do|todo)\s*[:\-–]\s*(.+)$/i
/** A plan said as an order to yourself: "figure out what i want from staples", "plan holiday card with carl". */
const PLAN_DO = /^((?:figure|sort|find)\s+out|plan|look\s+into|research|decide(?:\s+on|\s+what|\s+which)?)\s+(?!(?:is|was|are|were|says|shows|for\s+today|to\b|on\s+(?:it|that))\b)(.{3,})$/i
/** After "need to" / "gotta": buying is a want, not a To Do. "get my car" is a To Do. */
const BUY = /^(?:buy|order|get|grab|pick up)\s+(?!my\b|ready\b|up\b|out\b|to\b|back\b|dressed\b|it\b|this\b|that\b|on\b|in\b|over\b|done\b|going\b)(.+)$/i
const WANT = /^(?:i\s+)?(?:(?:really|still|def(?:initely)?)\s+)*(?:need more|need (?:a|an|some) (?:new|better)|want (?:a |an |some |more |new )?(?!to\b)|want to (?:get|find|buy|order)\s+(?:a |an |some |more |new )?|iso\b\s*:?|order\b|wants?\s*:)\s*(.+)$/i
const START = /^(?:now\s+)?(?:just\s+)?(?:starting(?:\s+to)?|started|startin|start(?:ing)?\s+to|getting\s+started\s+on)\s+(.+)$/i
const NOW_ING = /^(?:now\s+)?(?:just\s+)?(?!leaving|heading|going|getting|coming)(\p{L}+ing\b.*?)\s+(?:rn|right now|now)$/iu
const SINCE = /^(?:been\s+)?(\p{L}+ing\b.*?)\s+since\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/iu
/** "a few minutes ago", "earlier": when it ended, not part of the activity's name. */
const AGO = /\s+(?:(?:a few|a couple|some|\d+)\s+(?:min(?:ute)?s?|hours?|hrs?)\s+ago|earlier)$/i
/** Verbs that carry a feeling, not an activity: "still feeling tired" is not a pen. */
const NOT_ACTIVITY = String.raw`(?!(?:feeling|thinking|wondering|wanting|hoping|crying|trying|waiting|deciding|tired|sad|mad|anxious)\b)`
const STILL = new RegExp(String.raw`^(?:i'?m\s+)?still\s+${NOT_ACTIVITY}(\p{L}+ing\b.*)$`, "iu")
const WORKING_ON = /^(?:now\s+)?(?:i'?m\s+|been\s+)?(?:(?:just|now)\s+)?working\s+on\s+(?!(?:it|that|this|myself|me)\b)(?:the\s+|my\s+)?(.+)$/i
const GOING = /^(?:just\s+)?(?:going|heading|headed)\s+(?:out\s+)?(?:on|for)\s+(?:a|an|my|another)\s+(.+)$/i
const WAKE = /^(?:just\s+|finally\s+)?(?:up|awake|woke(?:\s+up)?|waking\s+up|woken\s+up)(?:\s+(?:in|during)\s+(?:the\s+)?(?:middle\s+of\s+the\s+)?night)?$/i
const CHANGED = /^(?:just\s+)?(?:finally\s+)?(changed\s+(?:my\s+outfit|my\s+clothes|clothes|outfits?|into\s+.+))$/i
const STOP = /^(?:just\s+)?(?:finally\s+)?(?:(?:fully|totally|completely|officially|all)\s+)?(?:done\s+with|done|finished(?:\s+with)?|got\s+out\s+of|got\s+home\s+from|home\s+from|back\s+from|stopped)\s+(?:the\s+)?(.+)$/i
/** "took a shower" / "just had a bath": the activity finished; leading "just" is not the name. Not "took a nap". */
const TOOK_DONE = /^(?:just\s+)?(?:took|had)\s+(?:a|an|the|my)?\s*(shower|bath)\b/i
/** "for the day", "for today", "daily": a stop that says so is a daily habit done, not only an activity ended. */
const FOR_DAY = /\bfor\s+(?:the\s+)?(?:day|today|tonight)\b|\bdaily\b|\bhabit\b/i
/** Future and wishes are not done things: "gonna have a red bull", "was gonna", "about to". */
const NOT_YET = /^(?:i'?m\s+)?(?:gonna|going to|about to|was gonna|will|might|maybe|should|want to|wanna|thinking about|contemplating)\b/i

const QUESTION = /^(?:did|do|does|what|when|where|why|how|is|are|am|can|could|would|was|were|who|which|have i|has)\b/i

const DAY_WORDS = /\b(?:today|tonight|later(?:\s+today)?|soon|asap|tn)\b/gi
const TOMORROW = /\b(?:tomorrow|tmrw|tmr)(?:\s+(?:morning|afternoon|evening|night))?\b/i
/** Words that put a To Do on today, and a "before" that names no day ("before carl gets home"). Without one (or "tomorrow"), "need to X" is a To Do with no day. */
const TODAY_SAID = /\b(?:today|tonight|tn|asap|rn|right\s+now|now|later(?!\s+(?:this|next|in)\b)|this\s+(?:morning|afternoon|evening)|first\s+thing|immediately)\b|\bbefore\s+(?!(?:next|this)\s|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d|\d|the\s+\d|tomorrow|tmrw|next\b)\p{L}/iu

/**
 * A day said after "before" / "by": a weekday, "dec 9", "12/9", "the 9th". Not "before carl gets home".
 * "by tomorrow" stays the To Do for tomorrow it always was.
 */
const DUE_DAY = String.raw`(?:(?:next|this)\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|the\s+\d{1,2}(?:st|nd|rd|th)`
const DUE_TAIL = new RegExp(String.raw`^(.+?)\s+(before|ahead\s+of|by)\s+(${DUE_DAY})\s*(?:\(([^()]{3,80})\))?[\s!.]*$`, "i")

/**
 * "go shopping before monday (hanukkah at our house)": the To Do, the day it is due before, and what that day is.
 * Null when the line has no due day.
 */
function dueOf(what: string): GrammarPiece[] | null {
  const m = DUE_TAIL.exec(what.trim())
  if (!m) return null
  const todo = todoOf(m[1]!)
  if (!todo || todo.kind !== "todo") return null
  const day = m[3]!.toLowerCase().replace(/\s+/g, " ")
  const plan = m[4] ? clean(m[4]) : ""
  const by = /^by$/i.test(m[2]!) ? { by: true as const } : {}
  return [{ ...todo, before: day, ...by }, ...(plan ? [{ kind: "plan" as const, what: plan, day }] : [])]
}

/** "have to roll with it", "gotta live with it": giving in, said as a must. Not a To Do. */
const GIVING_IN = /^(?:roll|go|live|deal|run|make\s+do|put\s+up|suck\s+it\s+up|accept\s+it|let\s+it\s+go)(?:\s+with\s+(?:it|that|this))?\b(?:\s+(?:i\s+guess|ig|tbh|lol))?$/i

/** `said`: the whole part as typed, so a day word the tidy-up cut ("…today", "today i have to …") still counts. */
function todoOf(what: string, said = what): GrammarPiece | null {
  if (GIVING_IN.test(clean(what))) return null
  const tomorrow = TOMORROW.test(said)
  const today = !tomorrow && TODAY_SAID.test(said)
  const w = clean(what.replace(TOMORROW, " ").replace(DAY_WORDS, " ").replace(/\s+/g, " "))
  if (w.length < 2) return null
  const buy = BUY.exec(w)
  if (buy) return { kind: "want", what: clean(buy[1]!) }
  return { kind: "todo", what: oneOfEach(w), dayOffset: tomorrow ? 1 : today ? 0 : null }
}

/** "a full long long long long long menu" → "a full long menu": the stretch is force (`forceOf`), not the name. */
function oneOfEach(s: string): string {
  return s.replace(/\b(\p{L}+)(?:\s+\1\b)+/giu, "$1")
}

/** "taking a shower" → "shower", "doing the dishes" → "dishes": the activity, not the sentence. */
export function activityName(phrase: string): string {
  return clean(phrase)
    .replace(AGO, "")
    .replace(/^(?:actually|really|finally)\s+/i, "")
    .replace(/^(?:taking|doing|having|going on|going for|on)\s+(?:a|an|the|some|my)?\s*/i, "")
    .replace(/^(?:a|an|the|my)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** "X so (that|it) counts as Y", "X, counts for my Y habit", "counts as Y: X": Y is a habit done, X is why. */
const COUNTS_AS = /^(.*?)[\s,;.-]*\b(?:(?:so|which|that|this|and)\s+)*(?:(?:it|that|this)(?:'s|\s+is)?\s+)?counts?\s+(?:as|for|toward(?:s)?)\s+(?:my\s+|the\s+|a\s+)?(.+?)(?:\s+habit)?(?:\s+(?:today|for today|tho|lol|i think))?[\s!.]*$/i

export function readCountsAs(line: string): GrammarPiece | null {
  const m = COUNTS_AS.exec(line.trim())
  if (!m) return null
  const what = clean(m[2]!)
  if (!what || what.split(" ").length > 4) return null
  const note = clean(m[1]!.replace(TAIL, "")).replace(/\s+(?:rn|right now|now)$/i, "").trim()
  return { kind: "habit", what, note }
}

/** One part of a line, read. Null when it reads as none of the shapes. */
export function readPart(part: string): GrammarPiece | null {
  const raw = clean(clean(part).replace(TAIL, ""))
  if (!raw) return null
  const p = unstretch(raw)
  if (NOT_YET.test(p)) return null
  if (INTAKE_VERB.test(p)) {
    const cls: IntakeClass | null = DRUG_RE.test(p) ? "drug" : DRINK_RE.test(p) ? "drink" : null
    if (cls) return { kind: "intake", what: p.replace(/^(?:(?:i|we)(?:\s+all|\s+both)?\s+)?(?:just\s+)?(?:took|taking|take|takin|having|had|drinking|drank|sipping|sip|hitting|hit|smoking|smoked|smokin|finishing|popped|popping)\s+/i, "").replace(AGO_TAIL, "").trim() || p, cls }
  }
  const head = TODO_HEAD.exec(p)
  if (head) return todoOf(head[1]!, part)
  const want = WANT.exec(p)
  // "need more ibuprofen" is a refill to get done, not a thing to shop for.
  if (want && want[1]!.trim().length >= 2) return DRUG_RE.test(want[1]!) ? { kind: "todo", what: `refill ${clean(want[1]!)}`, dayOffset: TODAY_SAID.test(part) ? 0 : null } : { kind: "want", what: clean(want[1]!) }
  const todo = TODO.exec(p)
  if (todo) return todoOf(todo[1]!, part)
  const order = IMPERATIVE.exec(p)
  if (order) {
    const why = BECAUSE.exec(order[1]!)
    const head = why ? order[1]!.slice(0, why.index) : order[1]!
    const urgent = TODAY_SAID.test(head) || SHOUTED(part)
    const read = urgent && !TOMORROW.test(head) ? todoOf(SHOUTED(part) ? head.toLowerCase() : head, head) : null
    if (read?.kind === "want") return read
    if (read?.kind === "todo") return { ...read, what: why ? `${read.what} — ${clean(why[1]!)}` : read.what, dayOffset: 0 }
  }
  const plan = PLAN_DO.exec(p)
  if (plan) return todoOf(`${plan[1]!} ${plan[2]!}`, part)
  const since = SINCE.exec(p)
  if (since) {
    const what = activityName(since[1]!)
    const h = Number(since[2])
    if (what && h <= 23) return { kind: "start", what, since: { h, m: Number(since[3] ?? 0), ...(since[4] ? { pm: /pm/i.test(since[4]) } : {}) } }
  }
  const tookDone = TOOK_DONE.exec(p)
  if (tookDone) return { kind: "stop", what: tookDone[1]!.toLowerCase() }
  const stop = STOP.exec(p)
  if (stop) {
    // "got out of the shower Incense and a new rug…": the activity ends where a new sentence starts.
    const what = activityName(stop[1]!.split(/\s+(?:and|then|now)\s+|\s+(?=\p{Lu})/u)[0]!.replace(/\s+(?:for(?:\s+(?:the\s+)?(?:day|today|tonight))?|daily)$/i, ""))
    if (what && what.split(" ").length <= 4) return { kind: "stop", what, ...(FOR_DAY.test(part) ? { daily: true } : {}) }
  }
  if (WAKE.test(p)) return { kind: "stop", what: "sleep", said: /night/i.test(p) ? "woke in the night" : "woke up" }
  const changed = CHANGED.exec(p)
  if (changed) return { kind: "did", what: clean(changed[1]!) }
  // "still cooking egg bites", "working on brain2", "going on a walk": the activity is on, whether or not it was started here.
  for (const re of [STILL, WORKING_ON, GOING]) {
    const m = re.exec(p)
    // "working on the cds right now and im pretty happy …": the activity ends at "right now" or a new "and I …".
    const what = m ? activityName(m[1]!.replace(/\s+(?:right\s+now|rn|atm|at\s+the\s+moment|now)\b.*$|\s+and\s+(?:i|im|i'm|i've)\b.*$/i, "")) : ""
    if (what && what.split(" ").length <= 4) return { kind: "start", what }
  }
  const start = START.exec(p)
  if (start) {
    const what = activityName(start[1]!)
    if (what && !/^(?:now|then|rn|again|over)\b/i.test(what) && what.split(" ").length <= 5) return { kind: "start", what }
  }
  // "taking a shower rn": the trailing "rn" was cleaned off, so read the part as written.
  const nowIng = NOW_ING.exec(unstretch(clean(part)))
  if (nowIng) {
    const what = activityName(nowIng[1]!)
    if (what && what.split(" ").length <= 4) return { kind: "start", what }
  }
  return null
}

/** Words a To Do of its own never starts with: "the bathroom and the bedroom" goes on the one before it. */
const NOT_A_STEP = /^(?:the|a|an|my|your|his|her|their|our|its|this|that|these|those|some|all|both|and|or|plus|but|so|which|who|because|cause|like|maybe|esp|especially|for|to|with|at|in|on|before|after|by|from|until|till|then|too|as|it|them|him|me|\d)/i

/**
 * "pack for the trip, wrap all the birthday presents": two To Dos after one "need to". Each comma part has three
 * words or more and the later ones start like a step of their own (a verb, not "the" or "and"). "get dressed,
 * shower and eat" stays one To Do. _2026-12-19:_ two errands said in one line were filed as one To Do.
 */
export function todoList(what: string): string[] | null {
  const parts = what.split(/\s*,\s*(?:and\s+)?/).map((s) => s.trim()).filter(Boolean)
  if (parts.length < 2 || parts.length > 5) return null
  if (parts.some((p) => p.split(/\s+/).length < 3)) return null
  if (parts.slice(1).some((p) => NOT_A_STEP.test(p))) return null
  return parts
}

/** Commas, "also", "then", and a "now" with words on both sides ("done with shower now time to get dressed"). */
export function splitParts(line: string): string[] {
  return line
    .split(/\s*[,;]\s*|\s+(?:als+o+|and then|then)\s+|(?<=\S+\s+\S+)(?<!\bright)\s+now\s+(?=\S+\s+\S+)|(?<=\b(?:right\s+now|rn))\s+and\s+(?=(?:i|im|i'm)\s)|\.\s+/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * The line read as parts. Null when it is not this lane's: a question, a multi-line paste, over 200 characters,
 * or no part that reads. `rest` parts are the words to keep as a log line.
 */
export function readDayStream(raw: string): GrammarPiece[] | null {
  const text = raw.replace(/\s+/g, " ").trim()
  if (!text || /\n/.test(raw.trim()) || text.length > 200 || /\?/.test(text) || /^https?:\/\//i.test(text)) return null
  // A list header ("Intention: …", "Plan: …") is the executor's: it files the line on that list.
  const header = /^([\p{L}\d][\p{L}\d '/-]{0,30}\p{L})\s*:\s*\S/u.exec(text)
  if (header && !/^(?:to[\s-]?do|todo|iso|wants?)$/i.test(header[1]!.trim())) return null
  // "…so counts as skincare": the whole line is one habit done, with what came before as its note.
  const counts = readCountsAs(text)
  if (counts) return [counts]
  // "need to go shopping before monday (hanukkah at our house)": a To Do due before a day, and that day's event.
  const due = TODO.exec(unstretch(clean(text)))
  const dueRead = due ? dueOf(due[1]!) : null
  if (dueRead) return dueRead
  // The whole line first: "need to get dressed, shower and eat" is one To Do with its commas.
  const whole = readPart(text)
  if (whole && whole.kind === "todo" && !/\b(?:als+o+|then)\b/i.test(text)) {
    const each = todoList(whole.what)
    return each ? each.map((what) => ({ ...whole, what })) : [whole]
  }
  // A part that asks ("did I shower today", no "?") is a question for the router, so the whole line is.
  if (splitParts(text).some((part) => QUESTION.test(clean(part)))) return null
  const pieces = splitParts(text).map((part) => readPart(part) ?? ({ kind: "rest", what: clean(part) } as GrammarPiece))
  const read = pieces.filter((p) => p.kind !== "rest")
  if (!read.length) return null
  // Lone leftovers of one or two words ("yay", "ok") are not worth a log line of their own.
  return pieces.filter((p) => p.kind !== "rest" || p.what.split(" ").length > 2)
}

/** The 24-hour clock for "since 4:46" on `now`'s day: the latest such time that is not in the future. */
export function sinceDate(since: { h: number; m: number; pm?: boolean }, now: Date): Date {
  const at = (h: number) => {
    const d = new Date(now)
    d.setHours(h, since.m, 0, 0)
    return d
  }
  if (since.pm !== undefined) return at((since.h % 12) + (since.pm ? 12 : 0))
  if (since.h > 12) return at(since.h)
  const options = [at(since.h % 12), at((since.h % 12) + 12)].filter((d) => d <= now)
  return options.length ? options[options.length - 1]! : at(since.h % 12)
}

const HABIT_FILLER = new Set(["a", "an", "the", "my", "of", "on", "to", "for", "in", "at", "with", "do", "and", "some", "day", "today"])
const habitWords = (s: string) =>
  s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w && !HABIT_FILLER.has(w)).map((w) => (/^\d+$/.test(w) ? w : w.replace(/(?:ing|ed|s)$/, "")))

/**
 * The one daily habit a stop names ("finished unfollow 50 for day" → "Unfollow 50 people on instagram"), or null.
 * Every word said is in the habit's name, and either the line says "for the day", a number matches, or the words
 * cover the whole name ("done with dishes" → "Do dishes"). "done with work" is not "Work out".
 */
export function habitNamedByStop(what: string, daily: boolean, names: string[]): string | null {
  const said = habitWords(what)
  if (!said.some((w) => /\p{L}{4,}/u.test(w))) return null
  const hits = names.filter((name) => {
    const words = habitWords(name)
    if (!said.every((w) => words.includes(w))) return false
    const saidNum = said.find((w) => /^\d+$/.test(w))
    const nameNum = words.find((w) => /^\d+$/.test(w))
    if (saidNum && nameNum && saidNum !== nameNum) return false
    return daily || (!!saidNum && saidNum === nameNum) || words.every((w) => said.includes(w))
  })
  return hits.length === 1 ? hits[0]!.trim() : null
}
