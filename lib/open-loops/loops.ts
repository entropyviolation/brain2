/**
 * lib/open-loops/loops.ts — Open loops: every intention you said, kept until the Stream shows it done (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §10, slice S3. James: act on a resolution at the first chance, or the will weakens.
 * Each own-future sentence you said (chat, Telegram, the hub) is split into steps (`splitSteps`, the follow-through
 * reader). Each step is a loop. A later step that says the same thing renews it. A later row that carries the
 * loop's words and shows it happened (a To Do done, a block, a past-tense line of yours) closes it, and the row is
 * kept as the reason. A loop no one renews fades after a lifespan set by how firmly it was said.
 *
 * Compiled on read: nothing here writes, so there is no record to fix later. Machine rows (law 11) are never read,
 * as intentions or as closing evidence.
 */
import { contentWords, hedgeOf, overlap, ownFuture, splitSteps } from "@/lib/follow-through/read"
import type { Hedge } from "@/lib/follow-through/types"
import { questionShaped } from "@/lib/self-ask/read"
import type { StreamRow } from "@/lib/stream/stream"

const DAY_MS = 86_400_000

/** What would close a loop, read from its verb. Shown to you; matching is by the loop's own words. */
export type CloseBy = "contact" | "buy" | "make" | "go" | "do"

export interface LoopMention {
  /** The row's address, a reason you can open (law 2). */
  address: string
  at: string
  day: string
  /** The sentence as said. */
  said: string
}

export interface OpenLoop {
  /** Stable: the first mention's address and the step's place in it. */
  id: string
  /** The step in your words, hedge words removed. */
  what: string
  /** The firmest way it was ever said. */
  hedge: Hedge
  /** Said with "now", "tonight", "in a bit": a loop for today only, unless it is said again another day. */
  soon: boolean
  closeBy: CloseBy
  mentions: LoopMention[]
  /** Distinct days it was said on. */
  days: number
  status: "open" | "closed" | "faded"
  /** The row that closed it. */
  closedBy?: { address: string; at: string; text: string; source: StreamRow["source"] }
  /** Days from the first mention to now. */
  age: number
  /** Days since the last mention. */
  quiet: number
}

/** Days a loop lives past its last mention, by hedge. "maybe" fades; "need to" stays. */
export const LIFESPAN_DAYS: Record<Hedge, number> = { maybe: 14, will: 30, must: 90 }
const SOON_DAYS = 1
/** A renewal or a closing row must carry this share of the loop's words. */
const SAME = 0.6

const SOON = /\b(now|right now|about to|rn|tonight|in a (?:bit|sec|second|minute|min)|this (?:morning|afternoon|evening)|soon|first|before bed|after (?:this|that|lunch|dinner))\b/i
const CONTACT = /\b(call|text|email|message|dm|reply|write back|ring|phone|ask|tell)\b/i
const BUY = /\b(buy|order|get|pick up|grab|book|pay|renew)\b/i
const MAKE = /\b(make|build|redo|finish|write|draw|design|fix|edit|record|draft|paint|cook|start)\b/i
const GO = /\b(go to|visit|head to|drive to|walk to|see)\b/i
/** A line of yours saying something happened. */
const DID = /\b(did|done|finished|finally|called|texted|emailed|messaged|replied|sent|bought|ordered|got|picked up|booked|paid|made|built|fixed|wrote|went|visited|saw|cooked|cleaned|started|redid|renewed|returned|submitted|posted|shipped)\b/i
/** Lines about the act of not doing ("didn't call") never close a loop. */
const NOT = /\b(didn'?t|did not|haven'?t|have not|never|not yet|still need|forgot|skipped|couldn'?t)\b/i

const HEDGE_RANK: Record<Hedge, number> = { maybe: 0, will: 1, must: 2 }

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

/** Interjections, time words and intensifiers that hide the plan word ("ugh now I really need to …"). */
const FILLER_LEAD = /^(?:(?:ugh+|ok(?:ay)?|so|and|but|then|also|honestly|tbh|lol|oh|now|today|tonight|tomorrow|later|first)[,\s]+)+/i
const INTENSIFIER = /\b(?:(?:really|still|actually|definitely|seriously|totally|also|honestly|probably|eventually)\s+)+(?=(?:need|have|gotta|should|must|gonna|want|wanna|will|plan|going))/gi
/** Starts on a plan word with no subject: "maybe redo the site", "need to call Ada". */
const BARE_PLAN = /^(?:(?:i|we)\s+|i'?m\s+|we'?re\s+)?(?:maybe|must|might|should|need to|have to|gotta|gonna|wanna|want to|going to|plan to|about to|will|i'?ll|we'?ll|let me|lemme|i guess i'?ll)\b/i
/** A run-on line holds many plans: cut before each plan word, and at colons and brackets. */
const PLAN_CUT = /[:()[\]]|\s+(?=(?:i\s+|i'?m\s+)?(?:need to|have to|gotta|gonna|want to|wanna|should|must|going to|plan to|about to)\b)/i
/** Words that carry no thing to do: time, urgency, and pointers back into the chat. */
const EMPTY = new Set("now today tonight tomorrow asap right later soon first start starting finish finished also eventually probs probably whole week day thing stuff".split(" "))
/** "make them cool", "do this right now": the thing is somewhere else in the chat. */
const POINTS = /^\S+\s+(?:this|that|it|them|these|those)\b/i
/** A step longer than this is a ramble, not one thing to do. */
const MAX_WORDS = 8

/**
 * Yours and in the future, and the plan word leads the chunk once the filler is gone. A future word deep inside a
 * chunk ("I believe what you believe will …") is not a plan: the step would be the whole chunk.
 */
function mine(s: string): boolean {
  return BARE_PLAN.test(s)
}
/** States and subjects, not things to do: "be there", "be done before …", "I believe …". */
const NOT_A_DOING = /^(?:be|being|feel|i|we|you|he|she|they|it|the|a|an|my)\b/i
/** A reason or an afterthought on the end: "hop in the shower because i really …". */
const TAIL = /\s+(?:because|cuz|bc|since|though|but|a+n+d+|or)\b.*$/i

function chunks(sentence: string): string[] {
  return sentence
    .split(PLAN_CUT)
    .map((c) => (c ?? "").replace(FILLER_LEAD, "").replace(INTENSIFIER, "").trim())
    .filter(Boolean)
}

/** Steps a said row commits you to. Questions and other people's plans are not yours. */
export function intentionsIn(text: string): { what: string; hedge: Hedge; soon: boolean; said: string }[] {
  const out: { what: string; hedge: Hedge; soon: boolean; said: string }[] = []
  for (const raw of sentences(text)) {
    if (raw.length > 400 || questionShaped(raw)) continue
    for (const c of chunks(raw)) {
      if (!mine(c)) continue
      const soon = SOON.test(c)
      for (const split of splitSteps(c)) {
        const step = { ...split, what: split.what.replace(TAIL, "").trim() }
        if (NOT_A_DOING.test(step.what)) continue
        // The Stream cuts a long line with "…"; a cut step is not a thing you said.
        if (step.what.endsWith("…") || POINTS.test(step.what) || DID.test(step.what.split(/\s+/)[0]!)) continue
        const words = contentWords(step.what).filter((w) => !EMPTY.has(w))
        // One word is too little to tell loops apart ("gonna eat"): it stays a same-day step in Follow-through.
        if ((words.length < 2 && !CONTACT.test(step.what)) || words.length > MAX_WORDS) continue
        out.push({ what: step.what, hedge: step.hedge ?? hedgeOf(c), soon, said: raw })
      }
    }
  }
  return out
}

/** A past-tense line of yours, not a renewal and not a "didn't". */
const saysDone = (text: string) => DID.test(text) && !NOT.test(text) && !ownFuture(text)

/** Does `row` show `loop` happened? Same words, and a sign it was done. */
export function closes(row: StreamRow, what: string): boolean {
  if (row.machine) return false
  const text = row.text
  if (overlap(what, text) < SAME) return false
  if (row.source === "item") return row.kind === "done"
  if (row.source === "activity") return /\b(done|completed|checked)\b/i.test(text)
  // A bare pen block ("Studio") is time spent on it. A block with a note ("Pen · words") is words: read as said.
  if (row.source === "block") return text.includes(" · ") ? saysDone(text.slice(text.indexOf(" · ") + 3)) : overlap(text, what) >= 0.5
  return saysDone(text)
}

const sameThing = (a: string, b: string) => overlap(a, b) >= SAME || overlap(b, a) >= SAME

/**
 * Read loops from Stream rows of any number of days. `rows` need not be sorted. Returns every loop, newest
 * mention first, with its status at `now`.
 */
export function readLoops(rows: readonly StreamRow[], now: Date): OpenLoop[] {
  const sorted = [...rows].filter((r) => !r.machine).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const loops: (OpenLoop & { lastAt: string })[] = []
  for (const row of sorted) {
    // Closing first: a row that says it happened closes every live loop it names.
    for (const loop of loops) {
      if (loop.status === "open" && row.at > loop.mentions[0]!.at && closes(row, loop.what)) {
        loop.status = "closed"
        loop.closedBy = { address: row.address, at: row.at, text: row.text, source: row.source }
      }
    }
    if (row.order !== "said") continue
    for (const step of intentionsIn(row.text)) {
      const mention: LoopMention = { address: row.address, at: row.at, day: row.day, said: step.said }
      const live = loops.find((l) => l.status === "open" && !expired(l, row.at) && sameThing(l.what, step.what))
      if (live) {
        if (!live.mentions.some((m) => m.address === mention.address)) live.mentions.push(mention)
        if (HEDGE_RANK[step.hedge] > HEDGE_RANK[live.hedge]) live.hedge = step.hedge
        live.soon = live.soon && step.soon
        live.lastAt = row.at
        continue
      }
      const n = loops.filter((l) => l.mentions[0]!.address === row.address).length
      loops.push({
        id: `${row.address}#${n}`,
        what: step.what,
        hedge: step.hedge,
        soon: step.soon,
        closeBy: closeByOf(step.what),
        mentions: [mention],
        days: 1,
        status: "open",
        age: 0,
        quiet: 0,
        lastAt: row.at,
      })
    }
  }
  const t = now.getTime()
  return loops
    .map(({ lastAt, ...loop }) => {
      const days = new Set(loop.mentions.map((m) => m.day)).size
      const soon = loop.soon && days === 1
      const status = loop.status === "open" && expired({ ...loop, soon, lastAt }, now.toISOString()) ? "faded" : loop.status
      return {
        ...loop,
        soon,
        days,
        status,
        age: Math.max(0, Math.floor((t - Date.parse(loop.mentions[0]!.at)) / DAY_MS)),
        quiet: Math.max(0, Math.floor((t - Date.parse(lastAt)) / DAY_MS)),
      } satisfies OpenLoop
    })
    .sort((a, b) => (a.mentions.at(-1)!.at < b.mentions.at(-1)!.at ? 1 : -1))
}

function expired(loop: { hedge: Hedge; soon: boolean; lastAt: string }, at: string): boolean {
  const life = loop.soon ? SOON_DAYS : LIFESPAN_DAYS[loop.hedge]
  return Date.parse(at) - Date.parse(loop.lastAt) > life * DAY_MS
}

/** Still open and said on two or more days, the oldest and most said first: what you keep putting off. */
export function puttingOff(loops: readonly OpenLoop[]): OpenLoop[] {
  return loops.filter((l) => l.status === "open" && l.days >= 2 && l.age >= 3).sort((a, b) => b.days - a.days || b.age - a.age)
}

/**
 * What you may be forgetting: loops that went quiet without closing. Faded ones first (most firmly said, then most
 * said), then open ones not mentioned for a week. Same-day "soon" loops said once are left out: they were moments.
 */
export function forgetting(loops: readonly OpenLoop[]): OpenLoop[] {
  const firm = (l: OpenLoop) => HEDGE_RANK[l.hedge] * 10 + l.days
  const faded = loops.filter((l) => l.status === "faded" && !l.soon).sort((a, b) => firm(b) - firm(a) || a.quiet - b.quiet)
  const quiet = loops.filter((l) => l.status === "open" && !l.soon && l.quiet >= 7).sort((a, b) => b.quiet - a.quiet)
  return [...quiet, ...faded]
}

/** Loops whose words or sayings name `about` ("Ada", "the merch"). */
export function loopsAbout(loops: readonly OpenLoop[], about: string): OpenLoop[] {
  const words = contentWords(about)
  if (!words.length) return [...loops]
  return loops.filter((l) => {
    const have = new Set(contentWords([l.what, ...l.mentions.map((m) => m.said)].join(" ")))
    return words.every((w) => have.has(w))
  })
}
