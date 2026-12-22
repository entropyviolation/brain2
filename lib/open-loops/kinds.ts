/**
 * lib/open-loops/kinds.ts — The kinds of loop: what opens each, what closes it, how long it lives (pure)
 *
 * A kind is a pair of readers over Stream rows, an opener and a closer, plus a lifespan. Every kind is the same
 * shape, so a new kind is one entry in `KINDS` and one opener in `openingsIn`. The kinds sort loops by where the
 * tension sits, after Lewin: on you (intend, promise, asked), on the world (want, wait), on what you know (wonder),
 * or on your picture of what will happen (expect).
 *
 * | Kind    | Opens on                                             | Closes on                                         |
 * | intend  | your plan: "need to call the label"                  | a To Do done, a pen block, "called the label"     |
 * | promise | your plan in a text you sent to someone              | the same, or a text to them that does it          |
 * | asked   | a request in a text you got: "can you send the file" | a text back to them that does it, or the same     |
 * | want    | "I want a film camera", "I need a new charger"       | a spend with its words, "bought / got it"         |
 * | wait    | "waiting on Ada", "haven't heard back from Ada"      | a text from that person, "Ada replied"            |
 * | wonder  | "I wonder …", "what if …"                            | "figured out", "turns out", "realized" + its words |
 * | expect  | "I think / bet / probably … will …"                  | your word on it (right / wrong), or its day       |
 */
import { contentWords, hedgeOf, overlap, ownFuture, splitSteps } from "@/lib/follow-through/read"
import type { Hedge } from "@/lib/follow-through/types"
import { questionShaped } from "@/lib/self-ask/read"
import type { StreamRow } from "@/lib/stream/stream"

export type LoopKind = "intend" | "promise" | "asked" | "want" | "wait" | "wonder" | "expect"

/** What would close a loop, read from its verb. Shown to you; matching is by the loop's own words. */
export type CloseBy = "contact" | "buy" | "make" | "go" | "do" | "reply" | "learn" | "verdict"

/** One loop a row opens. */
export interface Opening {
  kind: LoopKind
  what: string
  hedge: Hedge
  soon: boolean
  closeBy: CloseBy
  said: string
  with?: string
  confidence?: number
  due?: string
}

/** What a closer sees of a loop. */
export interface LoopLike {
  kind: LoopKind
  what: string
  with?: string
  due?: string
  hedge: Hedge
  soon: boolean
}

export interface KindSpec {
  /** True, or a verdict for an expectation; false leaves it open. */
  closes: (row: StreamRow, loop: LoopLike) => boolean | "right" | "wrong"
  /** Days it lives past its last mention. */
  life: (loop: Pick<LoopLike, "hedge" | "soon" | "due" | "kind">) => number
  /** Expect only: is the expectation about something being done (so its day can fail it)? */
  doing?: (what: string) => boolean
}

const DAY_MS = 86_400_000
const SAME = 0.6

// ── Words ───────────────────────────────────────────────────────────────

const SOON = /\b(now|right now|about to|rn|tonight|in a (?:bit|sec|second|minute|min)|this (?:morning|afternoon|evening)|soon|first|before bed|after (?:this|that|lunch|dinner))\b/i
/**
 * Same-day plans: tied to a clock time or to "until" something happens. "Clean until my limit resets at 6" was cued
 * 11 days later on 2026-12-18. Such a loop is `soon`: it lives one day and is never cued.
 */
const TODAY_BOUND = /\b(?:until|till|til|today|this aft|by (?:\d{1,2}(?::\d\d)?\s*(?:am|pm)?|noon|lunch|dinner)|at (?:\d{1,2}(?::\d\d)?\s*(?:am|pm|ish)?|noon|midnight)(?![\d%]))\b/i
/**
 * Everyday plans: a meal or a house chore is done or dropped the same day. "Make dinner" or "do the dishes"
 * came back as a cue days later (2026-12-21). Such a loop is `soon` too.
 */
const EVERYDAY = /\b(?:breakfast|brunch|lunch|dinner|supper|snack|a meal|meal prep|eat|dishes|laundry|vacuum\w*|sweep|mop|tidy|declutter|trash|garbage|recycling|shower|bath|groceries|grocery|make (?:the|my) bed|clean (?:the |my |up )?(?:kitchen|room|bathroom|house|apartment|flat|counter|desk|fridge|floor|up)|feed (?:the |my )?(?:cat|dog|fish|pets?)|walk (?:the |my )?dog|water (?:the |my )?plants)\b/i
const CONTACT = /\b(call|text|email|message|dm|reply|write back|ring|phone|ask|tell)\b/i
const BUY = /\b(buy|order|get|pick up|grab|book|pay|renew)\b/i
const MAKE = /\b(make|build|redo|finish|write|draw|design|fix|edit|record|draft|paint|cook|start|send|clean|ship|submit|post)\b/i
const GO = /\b(go to|visit|head to|drive to|walk to|see)\b/i
/** A line of yours saying something happened. */
const DID = /\b(did|done|finished|finally|called|texted|emailed|messaged|replied|sent|bought|ordered|got|picked up|booked|paid|made|built|fixed|wrote|went|visited|saw|cooked|cleaned|started|redid|renewed|returned|submitted|posted|shipped)\b/i
/** Lines about the act of not doing ("didn't call") never close a loop. */
const NOT = /\b(didn'?t|did not|haven'?t|have not|never|not yet|still need|forgot|skipped|couldn'?t)\b/i
/** A text that hands the thing over: "here's the file", "sending now". */
const HANDOVER = /\b(here'?s|here is|attached|sending|sent|done|on it|got it)\b/i

export function closeByOf(what: string): CloseBy {
  if (CONTACT.test(what)) return "contact"
  if (BUY.test(what)) return "buy"
  if (MAKE.test(what)) return "make"
  if (GO.test(what)) return "go"
  return "do"
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export const sameThing = (a: string, b: string) => overlap(a, b) >= SAME || overlap(b, a) >= SAME

/** Content words of a name, for matching a person on a text row. */
const nameWords = (name: string) => contentWords(name).filter((w) => w.length > 1)
const samePerson = (a: string | undefined, b: string | undefined) => {
  if (!a || !b) return false
  const wb = new Set(nameWords(b))
  return nameWords(a).some((w) => wb.has(w))
}

// ── Intentions ──────────────────────────────────────────────────────────

/** Interjections, time words and intensifiers that hide the plan word ("ugh now I really need to …"). */
const FILLER_LEAD = /^(?:(?:ugh+|ok(?:ay)?|so|and|but|then|also|honestly|tbh|lol|oh|now|today|tonight|tomorrow|later|first)[,\s]+)+/i
const INTENSIFIER = /\b(?:(?:really|still|actually|definitely|seriously|totally|also|honestly|probably|eventually)\s+)+(?=(?:need|have|gotta|should|must|gonna|want|wanna|will|plan|going))/gi
/** Starts on a plan word: "maybe redo the site", "I need to call Ada". */
const BARE_PLAN = /^(?:(?:i|we)\s+|i'?m\s+|we'?re\s+)?(?:maybe|must|might|should|need to|have to|gotta|gonna|wanna|want to|going to|plan to|about to|will|i'?ll|we'?ll|let me|lemme|i guess i'?ll)\b/i
/** A run-on line holds many plans: cut before each plan word, and at colons and brackets. */
const PLAN_CUT = /[:()[\]]|\s+(?=(?:i\s+|i'?m\s+)?(?:need to|have to|gotta|gonna|want to|wanna|should|must|going to|plan to|about to)\b)/i
/** Words that carry no thing to do: time, urgency, and pointers back into the chat. */
const EMPTY = new Set("now today tonight tomorrow asap right later soon first start starting finish finished also eventually probs probably whole week day thing stuff".split(" "))
/** "make them cool", "do this right now": the thing is somewhere else in the chat. */
const POINTS = /^\S+\s+(?:this|that|it|them|these|those)\b/i
const MAX_WORDS = 8
/** States and subjects, not things to do: "be there", "be done before …", "I believe …". */
const NOT_A_DOING = /^(?:be|being|feel|i|we|you|he|she|they|it|the|a|an|my|when|if|so|just|that|what|how|why|well|not)\b/i
/** A reason or an afterthought on the end: "hop in the shower because i really …". */
const TAIL = /\s+(?:because|cuz|bc|since|though|but|a+n+d+|or)\b.*$/i

/** "I think I'll call Ada": a plan said with a hedge in front. The hedge goes; the plan stays, as a maybe. */
const HEDGE_LEAD = /^(?:i\s+(?:think|guess|suppose|reckon)|probably|prob)\s+(?=(?:i'?ll|i will|i'?m|i should|i need|i have|i might|i want|we'?ll|gonna|going to)\b)/i

const clean = (c: string) => c.replace(FILLER_LEAD, "").replace(INTENSIFIER, "").trim()

/**
 * The last word still needs a noun: "write out like a long". A loop of that shape is a cut, not a plan.
 * "call the label" and "redo the merch site" end on the thing, so they stay.
 */
const HANGS = new Set("a an the some my your our this that these those like long short big new good more other whole real another its their few such".split(" "))

export function phraseHangs(what: string): boolean {
  const last = what.trim().split(/\s+/).at(-1)?.toLowerCase().replace(/[^a-z]/g, "") ?? ""
  return HANGS.has(last)
}

/** A thing worth a loop: a doing, not cut off, not a pointer, 2 to 8 content words. */
function goodThing(what: string): boolean {
  if (NOT_A_DOING.test(what) || what.endsWith("…") || POINTS.test(what) || phraseHangs(what) || DID.test(what.split(/\s+/)[0]!)) return false
  const words = contentWords(what).filter((w) => !EMPTY.has(w))
  return (words.length >= 2 || CONTACT.test(what)) && words.length <= MAX_WORDS
}

function intentSteps(sentence: string): { what: string; hedge: Hedge; soon: boolean }[] {
  const out: { what: string; hedge: Hedge; soon: boolean }[] = []
  for (const piece of sentence.split(PLAN_CUT).map((x) => clean(x ?? "")).filter(Boolean)) {
    const hedged = HEDGE_LEAD.test(piece)
    const c = hedged ? piece.replace(HEDGE_LEAD, "") : piece
    if (!BARE_PLAN.test(c)) continue
    const soon = SOON.test(c) || TODAY_BOUND.test(c) || EVERYDAY.test(c)
    for (const split of splitSteps(c)) {
      const what = split.what.replace(TAIL, "").trim()
      if (goodThing(what)) out.push({ what, hedge: hedged ? "maybe" : split.hedge ?? hedgeOf(c), soon })
    }
  }
  return out
}

/** Steps a said line commits you to. Questions, expectations and other people's plans are not yours. */
export function intentionsIn(text: string): { what: string; hedge: Hedge; soon: boolean; said: string }[] {
  const out: { what: string; hedge: Hedge; soon: boolean; said: string }[] = []
  for (const raw of sentences(text)) {
    if (raw.length > 400 || questionShaped(raw) || expectationIn(raw, new Date(0))) continue
    for (const s of intentSteps(raw)) out.push({ ...s, said: raw })
  }
  return out
}

// ── Wants, waits, wonders, requests ─────────────────────────────────────

/** A promise in a text says it firmly, about yourself. */
const FIRM_PROMISE = /^(?:ok(?:ay)?[,\s]+|yes[,\s]+|yeah[,\s]+|sure[,\s]+)?(?:i'?ll|i will|i'?m (?:gonna|going to)|i can|let me|lemme)\b/i
/** Talk after a want: "a new cart really bad like gonna get one today". */
const WANT_TAIL = /\s+(?:really|so|like|rn|asap|lol|lmao|tho|though|because|cuz|bc|but|and)\b.*$/i
const WANT = /^(?:i\s+)?(?:really\s+|so\s+)?(?:want|need|would love|wish i had|could use|am saving (?:up )?for|i'?m saving (?:up )?for)\s+(?:a|an|some|new|another|the|more|my own)\b\s*(.+)$/i
const WAIT = /\b(?:waiting (?:on|for)|waiting to hear (?:back )?from|haven'?t heard (?:back )?from|still no (?:reply|answer|word) from|need to hear back from)\s+(.+)$/i
const WONDER = /^(?:i wonder|i'?m wondering|what if|i'?m curious (?:about|if|whether)|i keep thinking about|i want to (?:know|understand|figure out))\b\s*(.+)$/i
const LEARNED = /\b(figured (?:it )?out|turns out|turned out|realized|realised|the answer is|found out|now i know|makes sense now)\b/i
const REQUEST = /\b(?:can you|could you|would you|will you|can u|could u|pls|please|remember to|don'?t forget to)\s+(.+)$/i
/** Texts a service sends: a link, an opt-out, or a wall of text. Their "please" is not a person asking. */
const AUTOMATED = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co)\b|\breply stop\b|\bmsg ?& ?data\b|\bdo not reply\b/i
/** An ask starts on a verb: plain lowercase letters, no emoji or smiley in front. */
const VERB_START = /^[a-z][a-z'-]*\s/i
const REPLIED = /\b(replied|got back to me|wrote back|answered|responded|heard (?:back )?from|texted back|called back)\b/i

/** A capitalised word run that is not the sentence's first word: a name ("Ada Lovelace", "the Label"). */
function personIn(text: string): string | undefined {
  const m = /(?:^|\s)((?:[A-Z][\w'-]+)(?:\s+[A-Z][\w'-]+)*)/.exec(text.replace(/^\S+\s*/, " "))
  return m?.[1]
}

// ── Expectations ────────────────────────────────────────────────────────

const EXPECT = /^(?:(?:i\s+(?:really\s+)?(?:think|bet|guess|expect|predict|reckon|doubt|suspect|feel like|have a feeling|have a hunch))|(?:(?:i'?m\s+)?(?:pretty\s+|fairly\s+|almost\s+|so\s+)?(?:sure|certain|positive|confident))|(?:my (?:guess|bet|prediction) is)|prediction:|probably|prob|likely|definitely|surely|bet)\b[,:]?\s*(?:that\s+)?(.+)$/i
/** It is about what will happen, not what is. */
const AHEAD = /\b(will|'ll|won'?t|gonna|going to|is going|are going|should|end up|turn out|by (?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|tonight|next|this week|this weekend|later|soon|take|last)\b/i
/** "I think I'll call Ada" is a plan, hedged: an intention. "I think it'll rain" is an expectation. */
const OWN_ACT = /^(?:i'?ll|i will|i'?m (?:gonna|going to)|i should|i need to|i have to|i might|i want to|we'?ll|we should|we could|we gotta|let'?s)\s+(?!be\b|feel\b|end up\b|regret\b|love\b|hate\b)/i
const CONFIDENCE: [RegExp, number][] = [
  [/^(?:i\s+(?:really\s+)?doubt)/i, 0.2],
  [/^(?:i'?m\s+)?(?:pretty|fairly|almost)\s+(?:sure|certain|positive|confident)/i, 0.85],
  [/^(?:(?:i'?m\s+)?(?:so\s+)?(?:sure|certain|positive|confident)|definitely|surely|bet|i\s+bet)/i, 0.9],
  [/^(?:probably|prob|likely)/i, 0.7],
  [/^(?:i\s+(?:really\s+)?(?:think|expect|predict|reckon))|^(?:my (?:guess|bet|prediction) is)|^prediction:/i, 0.65],
  [/^(?:i\s+(?:guess|suspect|feel like|have a feeling|have a hunch))/i, 0.6],
]
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const BY_DAY = /\bby\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow|tonight|the weekend|end of (?:the )?(?:day|week))\b|\b(tomorrow|tonight)\b/i

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** The local day an expectation should hold by, from the day it was said. */
export function dueOf(text: string, saidAt: Date): string | undefined {
  const m = BY_DAY.exec(text)
  if (!m) return undefined
  const word = (m[1] ?? m[2])!.toLowerCase()
  const d = new Date(saidAt)
  if (word === "tonight" || word === "end of day" || word === "end of the day") return dayKey(d)
  if (word === "tomorrow") return dayKey(new Date(d.getTime() + DAY_MS))
  const target = word === "the weekend" || /week/.test(word) ? 0 : WEEKDAYS.indexOf(word)
  const ahead = (target - d.getDay() + 7) % 7 || 7
  return dayKey(new Date(d.getTime() + ahead * DAY_MS))
}

/** "I bet Ada won't come", "probably gonna rain tomorrow": the forecast, how sure, and its day. */
export function expectationIn(sentence: string, saidAt: Date): { what: string; confidence: number; due?: string } | null {
  // Filler only: "probably" here is the forecast word, not an intensifier to drop.
  const s = sentence.replace(/[’]/g, "'").replace(FILLER_LEAD, "").trim()
  const m = EXPECT.exec(s)
  if (!m) return null
  const rest = m[1]!.replace(/[.!?\s]+$/, "").trim()
  if (rest.length < 6 || rest.length > 160 || !AHEAD.test(rest) || OWN_ACT.test(rest)) return null
  if (contentWords(rest).length < 2) return null
  let confidence = CONFIDENCE.find(([re]) => re.test(s))?.[1] ?? 0.65
  if (/\b(maybe|might|could)\b/i.test(rest)) confidence = Math.min(confidence, 0.5)
  const due = dueOf(rest, saidAt)
  return { what: rest, confidence, ...(due ? { due } : {}) }
}

const RIGHT = /\b(i was right|was right|called it|knew it|as expected|as i thought|sure enough|told you so|just like i said|like i said)\b/i
const WRONG = /\b(i was wrong|was wrong|didn'?t happen|did not happen|not as (?:bad|hard|long|good)|surprisingly|plot twist|guess not|nope,?|turns out not|wasn'?t (?:that|so|as))\b/i

// ── Openers ─────────────────────────────────────────────────────────────

const SAID_SOURCES = new Set<StreamRow["source"]>(["chat", "ingest"])

/** Every loop a row opens. Your words open plans, wants, waits, wonders and expectations; a text you got opens asks. */
export function openingsIn(row: StreamRow): Opening[] {
  if (row.machine || row.order === "recorded") return []
  const out: Opening[] = []
  const at = new Date(row.at)
  if (row.source === "text" && row.kind === "received") {
    if (AUTOMATED.test(row.text) || row.text.length > 400) return out
    for (const raw of sentences(row.text)) {
      const m = REQUEST.exec(raw)
      const what = m?.[1]?.replace(/[.!?\s]+$/, "").replace(TAIL, "").trim()
      if (what && VERB_START.test(`${what} `) && !AUTOMATED.test(what) && goodThing(what)) out.push({ kind: "asked", what, hedge: "must", soon: false, closeBy: "reply", said: raw, ...(row.with ? { with: row.with } : {}) })
    }
    return out
  }
  const yours = SAID_SOURCES.has(row.source) || (row.source === "text" && row.kind === "sent")
  if (!yours || row.order !== "said") return []
  for (const raw of sentences(row.text)) {
    if (raw.length > 400) continue
    const s = clean(raw)
    const wonder = WONDER.exec(s)
    if (wonder) {
      const what = wonder[1]!.replace(/[.!?\s]+$/, "").trim()
      if (contentWords(what).length >= 2 && what.length <= 160) out.push({ kind: "wonder", what, hedge: "maybe", soon: false, closeBy: "learn", said: raw })
      continue
    }
    if (questionShaped(raw)) continue
    const exp = expectationIn(raw, at)
    if (exp) {
      out.push({ kind: "expect", what: exp.what, hedge: "maybe", soon: false, closeBy: "verdict", said: raw, confidence: exp.confidence, ...(exp.due ? { due: exp.due } : {}) })
      continue
    }
    const wait = WAIT.exec(s)
    if (wait) {
      const what = wait[1]!.replace(/[.!?\s]+$/, "").replace(TAIL, "").trim()
      const who = personIn(` ${what}`) ?? (row.source === "text" ? row.with : undefined)
      if (what && who) out.push({ kind: "wait", what, hedge: "will", soon: false, closeBy: "reply", said: raw, with: who })
      continue
    }
    const want = WANT.exec(s)
    if (want && !/^(?:i\s+)?(?:really\s+|so\s+)?(?:want|need)\s+(?:to|you)\b/i.test(s)) {
      const what = want[1]!.replace(/[.!?\s]+$/, "").replace(WANT_TAIL, "").trim()
      if (contentWords(what).length >= 1 && contentWords(what).length <= 6) out.push({ kind: "want", what, hedge: "will", soon: false, closeBy: "buy", said: raw })
      continue
    }
    const promise = row.source === "text" && row.kind === "sent"
    // Texts are talk: only a firm "I'll / I'm gonna / I can" with a verb that can be checked is a promise.
    if (promise && !FIRM_PROMISE.test(s)) continue
    for (const step of intentSteps(raw)) {
      if (promise && closeByOf(step.what) === "do") continue
      out.push({ kind: promise ? "promise" : "intend", what: step.what, hedge: step.hedge, soon: step.soon, closeBy: closeByOf(step.what), said: raw, ...(promise && row.with ? { with: row.with } : {}) })
    }
  }
  return out
}

// ── Closers ─────────────────────────────────────────────────────────────

/** A past-tense line of yours, not a renewal and not a "didn't". */
const saysDone = (text: string) => DID.test(text) && !NOT.test(text) && !ownFuture(text)

/** Does `row` show `what` happened? Same words, and a sign it was done. */
export function closes(row: StreamRow, what: string): boolean {
  if (row.machine) return false
  const text = row.text
  if (overlap(what, text) < SAME) return false
  if (row.source === "item") return row.kind === "done"
  if (row.source === "activity") return /\b(done|completed|checked)\b/i.test(text)
  // A bare pen block ("Studio") is time spent on it. A block with a note ("Pen · words") is words: read as said.
  if (row.source === "block") return text.includes(" · ") ? saysDone(text.slice(text.indexOf(" · ") + 3)) : overlap(text, what) >= 0.5
  if (row.source === "spend") return BUY.test(what)
  if (row.source === "text" && row.kind === "received") return false
  return saysDone(text)
}

/** A text you sent to the loop's person that hands the thing over or says it is done. */
const doneToThem = (row: StreamRow, loop: LoopLike) =>
  row.source === "text" && row.kind === "sent" && samePerson(row.with, loop.with) && (HANDOVER.test(row.text) || saysDone(row.text)) && overlap(loop.what, row.text) >= 0.34

const duty = (row: StreamRow, loop: LoopLike) => closes(row, loop.what) || doneToThem(row, loop)
const byHedge = (l: Pick<LoopLike, "hedge" | "soon">) => (l.soon ? 1 : { maybe: 14, will: 30, must: 90 }[l.hedge])

export const KINDS: Record<LoopKind, KindSpec> = {
  intend: { closes: (row, loop) => closes(row, loop.what), life: byHedge },
  promise: { closes: duty, life: byHedge },
  asked: { closes: duty, life: () => 30 },
  want: {
    closes: (row, loop) => {
      if (row.machine) return false
      if (row.source === "spend") return sameThing(loop.what, row.text)
      if (row.source === "item") return row.kind === "done" && overlap(loop.what, row.text) >= SAME
      return SAID_SOURCES.has(row.source) && /\b(bought|got|ordered|picked up|finally have|arrived|came in)\b/i.test(row.text) && !NOT.test(row.text) && overlap(loop.what, row.text) >= SAME
    },
    life: () => 120,
  },
  wait: {
    closes: (row, loop) => {
      if (row.machine) return false
      if (row.source === "text" && row.kind === "received") return samePerson(row.with, loop.with)
      return SAID_SOURCES.has(row.source) && REPLIED.test(row.text) && samePerson(personIn(` ${row.text}`) ?? "", loop.with)
    },
    life: () => 21,
  },
  wonder: {
    closes: (row, loop) => !row.machine && SAID_SOURCES.has(row.source) && LEARNED.test(row.text) && overlap(loop.what, row.text) >= 0.5,
    life: () => 60,
  },
  expect: {
    closes: (row, loop) => {
      if (row.machine) return false
      const yours = SAID_SOURCES.has(row.source) || (row.source === "text" && row.kind === "sent")
      if (yours && overlap(loop.what, row.text) >= 0.4) {
        if (WRONG.test(row.text)) return "wrong"
        if (RIGHT.test(row.text)) return "right"
      }
      // "Probably finish the merch by Friday": done by its day is right.
      if (loop.due && row.day <= loop.due && KINDS.expect.doing!(loop.what) && closes(row, stripTime(loop.what))) return "right"
      return false
    },
    // A dated one about a doing is settled on its day (`settleDue`); the rest wait 30 days for your word, then fade unscored.
    life: () => 30,
    doing: (what) => CONTACT.test(what) || BUY.test(what) || MAKE.test(what) || GO.test(what) || /\b(done|finished|ready|shipped)\b/i.test(what),
  },
}

/** "finish the merch by friday" → "finish the merch": the day is not part of what gets done. */
const stripTime = (what: string) => what.replace(BY_DAY, "").replace(/\b(?:i'?ll|i will|gonna|going to|will)\b/gi, "").replace(/\s+/g, " ").trim()

/** Loops whose day is within `days` of `now`, for a "due soon" list. */
export const dueWithin = (due: string | undefined, now: Date, days: number) => !!due && Date.parse(`${due}T23:59:59`) - now.getTime() <= days * DAY_MS
