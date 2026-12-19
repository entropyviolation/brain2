/**
 * lib/follow-through/read.ts — Read stream pieces into the four records, by rules
 *
 * Pure. A piece arrives with its route (from the Stream BIMBY's filing) and its time. A plan or a
 * to-do becomes an intention split into ordered steps, each with its hedge. An activity, count,
 * food or drink becomes an action at its minute. A feeling is read on its scale from the words
 * alone ("I NEED TO I NEED TO" is high resistance and high importance with no number typed).
 * "Didn't; ended up scrolling" is kept as a displacement mark for the linker.
 * A model's reading (`ModelHint`) replaces the rules' where it passes the checks.
 */
import { asScale, hashId, type Action, type ActionKind, type Feeling, type Hedge, type Intention, type RecordSource, type Scale, type Step } from "./types"

export interface ReadPiece {
  text: string
  /** The Stream BIMBY's route for the piece: plan, todo, mood, activity, count, food, drink, note … */
  route: string
  /** 24-hour HH:MM the piece is filed at. */
  hhmm: string
  end?: string
  /** The filing's payload, when the route has one ("dishes", "samosa"). */
  payload?: string
  hint?: ModelHint
}

/** What the model said about one piece. Every field is checked before it is used. */
export interface ModelHint {
  steps?: { what?: unknown; hedge?: unknown }[]
  excitement?: unknown
  resistance?: unknown
  importance?: unknown
  satisfaction?: unknown
  about?: unknown
}

export interface Displacement {
  /** What was done instead. */
  by: string
  /** What was not done, when the piece names it. */
  missed?: string
  at: string
  said: string
}

export interface Reading {
  intentions: Intention[]
  actions: Action[]
  feelings: Feeling[]
  displacements: Displacement[]
}

const pad = (n: number) => String(n).padStart(2, "0")
export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** ISO for HH:MM on the day of `now`. */
export function isoAt(now: Date, hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number)
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0).toISOString()
}

// ── Words ──────────────────────────────────────────────────────────────

const STOP = new Set(
  "a an the and or to of on in at for with my your our some little bit stuff thing things get got done do did doing go going gonna will then maybe try i im it its that this is was be been am are just really very so up out off about a lot more work works worked working little".split(" "),
)
const SAME: Record<string, string> = {
  ate: "eat", eaten: "eat", eating: "eat", drank: "drink", drinking: "drink", called: "call", calling: "call", phoned: "call", phone: "call",
  video: "watch", videos: "watch", youtube: "watch", watched: "watch", watching: "watch", tidying: "tidy", tidied: "tidy", cleaning: "tidy", cleaned: "tidy", clean: "tidy",
  dishes: "tidy", walked: "walk", walking: "walk", scrolled: "scroll", scrolling: "scroll", stretched: "stretch", stretching: "stretch", woke: "wake", waking: "wake",
  samosas: "samosa", emailed: "email", texted: "text", read: "read", reading: "read", showered: "shower", cooked: "cook", cooking: "cook",
}

/** The words that carry a step's or an action's meaning, lowered and folded ("ate" and "eat" are one word). */
export function contentWords(s: string): string[] {
  const out: string[] = []
  for (const raw of s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)) {
    if (!raw || /^\d+$/.test(raw)) continue
    const w = SAME[raw] ?? raw
    if (STOP.has(w) || STOP.has(raw)) continue
    if (!out.includes(w)) out.push(w)
  }
  return out
}

/** Share of `a`'s content words that `b` also has. 0 when `a` has none. */
export function overlap(a: string, b: string): number {
  const wa = contentWords(a)
  if (!wa.length) return 0
  const wb = new Set(contentWords(b))
  return wa.filter((w) => wb.has(w)).length / wa.length
}

// ── Intentions ─────────────────────────────────────────────────────────

const LEAD = /^(?:and\s+|then\s+|so\s+|i\s+guess\s+|i(?:'m| am)\s+|i\s+|still\s+|also\s+|really\s+|just\s+|actually\s+)*(?:gonna|going to|about to|planning to|plan to|i'll|will|want to|wanna|need to|have to|gotta|must|should|maybe|might|probably|try to|trying to|hopefully|ideal+y+)\s+/i

export function hedgeOf(s: string): Hedge {
  if (/\b(maybe|might|probably|try to|trying to|hopefully|if i|possibly|i guess|ideal+y+)\b/i.test(s)) return "maybe"
  if (/\b(need to|have to|gotta|must|should)\b/i.test(s)) return "must"
  return "will"
}

/** Verbs a step starts on. A comma part that starts on none of them is a list item, not a step ("for elijah, mom, becca"). */
const STEP_VERB = new Set(
  "get buy make call text email message finish start clean tidy eat watch work go do check send write read pick take put plan book pay cook wash walk fix look find order see meet return set create measure enter submit shower stretch sleep wake drink run ask tell reply visit drive grab bring wrap ship mail print sign file sort pack unpack move schedule apply learn practice study review update post upload download install build draw paint play listen record edit".split(" "),
)
/** A step that ends on "for / to / with / from …" opens a list the next bare parts finish. */
const LIST_TAIL = /\b(?:for|to|with|from|of)\s+[^,;]{1,40}$/i
/** "have hit limit", "has been done": a state, not something to do. */
const STATE = /^(?:have|has|had)\s+(?:been|already|just|hit|run|got|gotten|done|gone|made|lost|reached|used|\w+ed)\b/i
/** "everything else is done": a report on the rest, not a step. */
const SAID_DONE = /\b(?:is|are|was|were|'s)\s+(?:already\s+|all\s+)?(?:done|finished|complete|over|sorted)$/i
/** "what I plan to do before then: …" — the lead-in names the list; the plan is what follows the colon. */
const PLAN_LEAD_IN = /^[^:]{0,60}\b(?:plan|plans|planning|to do|todo|to-do|goals?|today|tonight|tomorrow)\b[^:]{0,30}:\s*/i

const COMMA_MASK = "\u0001"
const SEMI_MASK = "\u0002"
const THEN_MASK = "\u0003"

/**
 * An aside in parentheses is one piece: "enroll ($99/year, then make other apps)" does not split inside the
 * brackets. An unclosed "(" holds to the end of the line, so a stray ")" never starts a step.
 */
function maskParens(s: string): string {
  let depth = 0
  let out = ""
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (c === "(") depth++
    else if (c === ")" && depth > 0) depth--
    if (depth > 0 && c === ",") out += COMMA_MASK
    else if (depth > 0 && c === ";") out += SEMI_MASK
    else if (depth > 0 && /^then\b/i.test(s.slice(i, i + 5)) && !/[a-z]/i.test(s[i - 1] ?? " ")) {
      out += THEN_MASK + s.slice(i + 1, i + 4)
      i += 3
    } else out += c
  }
  return out
}

const unmaskParens = (s: string): string => s.replaceAll(COMMA_MASK, ",").replaceAll(SEMI_MASK, ";").replace(new RegExp(THEN_MASK, "g"), "t")

/** A part that starts on no step verb: a name or a thing in a list. */
const bareOf = (what: string): boolean => {
  const first = what.toLowerCase().match(/^[a-z']+/)?.[0] ?? ""
  return !STEP_VERB.has(first) && !/ing$/.test(first)
}

/**
 * "Gonna eat the samosa, maybe watch a video and then work on BRAIN2" → three ordered steps, each with its hedge.
 * A comma list of names or things stays inside the step that opened it ("get gifts for elijah, mom, becca" is one step),
 * "before then" and "by then" do not split, and a state ("about to have hit limit") is not a step.
 */
export function splitSteps(sentence: string): { what: string; hedge: Hedge }[] {
  const parts = maskParens(sentence)
    .replace(PLAN_LEAD_IN, "")
    .replace(/\b\d{1,2}:\d{2}\s*(?:am|pm)?\b/gi, " ")
    .split(/,|;|\band then\b|(?<!\b(?:before|by|until|till|since|from|until|and)\s+)\bthen\b|\bafter that\b|\bafterwards\b/i)
    .map((p) => unmaskParens(p).trim())
    .filter(Boolean)
  const out: { what: string; hedge: Hedge; list: boolean }[] = []
  for (const part of parts) {
    const hedge = hedgeOf(part)
    let what = part
    let led = false
    for (let i = 0; i < 4; i++) {
      const next = what.replace(LEAD, "")
      if (next !== what) led = true
      what = next
    }
    what = what.replace(/^[\s:;\-–—]+/, "").replace(/^(?:and|then|to)\s+/i, "").replace(/[.!?\s]+$/g, "").trim()
    if (!/[a-z]{2,}/i.test(what) || STATE.test(what) || SAID_DONE.test(what)) continue
    const prev = out[out.length - 1]
    // A list item joins the step that opened the list ("for elijah"), and every bare item after it.
    if (prev && !led && bareOf(what) && (prev.list || LIST_TAIL.test(prev.what))) {
      prev.what = `${prev.what}, ${what}`
      prev.list = true
      continue
    }
    if (what.length < 3 || (contentWords(what).length === 0 && !/[a-z]{3,}/i.test(what))) continue
    out.push({ what, hedge, list: false })
  }
  return out.map(({ what, hedge }) => ({ what: what.slice(0, 200), hedge }))
}

/** A shouted to-do says itself several times ("CALL MARILYN I NEED TO I NEED TO …"): keep the thing, drop the pleading. */
export function todoWhat(s: string): string {
  const cut = s.replace(/\b(i\s+need\s+to|i\s+have\s+to|i\s+guess|i\s+should|i\s+must|today\s+is\s+the\s+best\s+day.*$)\b.*$/i, "").trim()
  const what = (cut.length >= 3 ? cut : s).replace(/[.!?\s]+$/g, "").trim()
  const letters = what.replace(/[^A-Za-z]/g, "")
  const shouted = letters.length >= 4 && letters.replace(/[^A-Z]/g, "").length / letters.length >= 0.8
  return (shouted ? what.toLowerCase() : what).slice(0, 120)
}

// ── Feelings ───────────────────────────────────────────────────────────

const RESIST: [RegExp, Scale][] = [
  [/\b(dread\w*|can'?t make myself|can'?t bring myself|terrified|hate (?:doing|having)|avoiding|been avoiding|putting (?:it )?off)\b/i, 4],
  [/\b(don'?t want to|do not want to|ugh+|scared to|nervous about|anxious about|not looking forward|procrastinat\w*)\b/i, 3],
  [/\b(i guess|should probably|i suppose|kind of don'?t|meh)\b/i, 2],
]
const EXCITE: [RegExp, Scale][] = [
  [/\b(can'?t wait|so excited|really excited|pumped|stoked|thrilled)\b/i, 4],
  [/\b(excited|looking forward|love to|eager|psyched)\b/i, 3],
  [/\b(want to|wanna|would like to|keen|fun)\b/i, 2],
]
const AFTER: [RegExp, Scale][] = [
  [/\b(so proud|really proud|very proud|amazing|great|fantastic|loved it|thrilled|proud)\b/i, 4],
  [/\b(positive|positively|happy|glad|good|nice|satisfied|grateful|calm|relieved|worth it|confident)\b/i, 3],
  [/\b(fine|ok|okay|alright|not bad|neutral)\b/i, 2],
  [/\b(meh|bored|tired|drained|disappointed|frustrated|annoyed|stressed|overwhelmed|anxious|sad)\b/i, 1],
  [/\b(awful|terrible|hate|hated|regret\w*|guilty|ashamed|wasted|worst)\b/i, 0],
]

const first = (table: [RegExp, Scale][], s: string): Scale | undefined => table.find(([re]) => re.test(s))?.[1]

/** How loudly it was said: mostly capitals. */
function shouting(s: string): boolean {
  const letters = s.replace(/[^A-Za-z]/g, "")
  return letters.length >= 8 && letters.replace(/[^A-Z]/g, "").length / letters.length >= 0.8
}

/** Pull, push and importance before a step, from the words alone. Empty when the words carry none. */
export function beforeFeeling(s: string): { excitement?: Scale; resistance?: Scale; importance?: Scale } {
  const out: { excitement?: Scale; resistance?: Scale; importance?: Scale } = {}
  const needs = (s.match(/\b(need to|have to|must|gotta)\b/gi) ?? []).length
  let resistance = first(RESIST, s)
  // Saying "I need to" over and over, or shouting it, is someone pushing against their own push-back.
  if (needs >= 2 || (needs >= 1 && shouting(s))) resistance = Math.max(resistance ?? 0, 3) as Scale
  if (resistance !== undefined) out.resistance = resistance
  const excitement = first(EXCITE, s)
  if (excitement !== undefined) out.excitement = excitement
  if (needs >= 2 || shouting(s) || /\b(important|urgent|really need|asap|best day to)\b/i.test(s)) out.importance = needs >= 2 || shouting(s) ? 4 : 3
  return out
}

/** Satisfaction after, and what it is about ("proud of myself because I woke up early" → 4, "I woke up early"). */
export function afterFeeling(s: string): { satisfaction?: Scale; about?: string } {
  const satisfaction = first(AFTER, s)
  const about = /\b(?:because|since|after|for|that)\s+(i\s+[^.!?]{3,80}|[a-z][^.!?]{3,80})/i.exec(s)?.[1]?.replace(/[.!?\s]+$/g, "").trim()
  return { ...(satisfaction !== undefined ? { satisfaction } : {}), ...(about ? { about } : {}) }
}

const DISPLACED = /\b(didn'?t|did not|never got to|skipped|instead of)\b[\s\S]{0,60}?\b(?:ended up|instead|just)\s+([a-z][^.!?;,]{2,50})/i
const DISPLACED_ALT = /\bended up\s+([a-z][^.!?;,]{2,50})\s+instead(?:\s+of\s+([a-z][^.!?;,]{2,50}))?/i

/** "Didn't; ended up scrolling" / "ended up scrolling instead of tidying". */
export function displacementIn(s: string): { by: string; missed?: string } | null {
  const alt = DISPLACED_ALT.exec(s)
  if (alt) return { by: alt[1]!.trim(), ...(alt[2] ? { missed: alt[2].trim() } : {}) }
  const m = DISPLACED.exec(s)
  if (!m) return null
  const missed = /\binstead of\s+([a-z][^.!?;,]{2,50})/i.exec(s)?.[1]?.trim()
  return { by: m[2]!.replace(/\binstead\b.*$/i, "").trim(), ...(missed ? { missed } : {}) }
}

// ── Reading ────────────────────────────────────────────────────────────

const ACTION_ROUTES: Record<string, ActionKind> = { activity: "activity", count: "count", food: "food", drink: "drink" }
const DID = /\b(woke up|got up|showered|stretched|walked|went for|cleaned|tidied|cooked|called|emailed|finished|started|worked on|did the|washed)\b/i
const FUTURE = /\b(gonna|going to|about to|plan to|planning to|i'll|will|want to|need to|have to|gotta|maybe i)\b/i
const FEEL = /\b(proud|positive|happy|sad|anxious|tired|stressed|calm|grateful|glad|excited|confident|overwhelmed|frustrated|bored|feel|feeling|dread\w*|regret\w*|guilty)\b/i

/** The plan is yours: it says "I"/"we", or it starts on the verb ("gonna eat", "need to call"). */
const OWN = /\b(i|i'm|im|i'll|ill|i've|we|we'll|we're|let me|lemme)\b/i

/** "Carl will get home at 2pm" is future tense about someone else: a fact, not your plan. */
export function ownFuture(text: string): boolean {
  if (!FUTURE.test(text)) return false
  return OWN.test(text) || LEAD.test(text.trim())
}

/** Stream narration and sentence scraps, not a plan the ledger should track. */
const PLAN_FRAGMENT =
  /^(?:\)|so basically|best case|updated plan:|[—•]\s*|-\s+|starting now|def(?:initely)? \w+$|then i\s+took|it'?s going|i think what|also i\s+really|was putting|\w+\s+finally\s+(?:done|over|finished)|i\s*'?ve\s*been\b|what (?:do|should) i (?:have to |need to )?do\b)/i

/** False when the words are status or a fragment, not something to link or send to Tidy up. */
export function planWorthy(text: string, steps: { what: string }[]): boolean {
  const t = text.trim()
  if (!steps.length) return false
  if (PLAN_FRAGMENT.test(t)) return false
  if (steps.length === 1) {
    const { what } = steps[0]!
    const hedge = hedgeOf(t)
    const first = what.toLowerCase().match(/^[a-z']+/)?.[0] ?? ""
    if (contentWords(what).length < 3 && hedge !== "must" && !STEP_VERB.has(first)) return false
    if (what.length < 14 && hedge !== "must" && bareOf(what)) return false
  }
  return true
}

/** The route a plain chat line would have, for lines the Stream BIMBY never saw. */
export function routeOf(text: string): string {
  if (displacementIn(text)) return "note"
  if (ownFuture(text)) return "plan"
  if (FEEL.test(text)) return "mood"
  return "note"
}

function hintSteps(hint: ModelHint | undefined, text: string): { what: string; hedge: Hedge }[] | null {
  if (!hint?.steps || !Array.isArray(hint.steps)) return null
  const out: { what: string; hedge: Hedge }[] = []
  for (const s of hint.steps) {
    const what = typeof s.what === "string" ? s.what.replace(/\s+/g, " ").trim() : ""
    // A step the text does not carry is the model's invention.
    if (!what || what.length > 120 || overlap(what, text) < 0.5) return null
    out.push({ what, hedge: s.hedge === "must" || s.hedge === "maybe" || s.hedge === "will" ? s.hedge : hedgeOf(what) })
  }
  return out.length ? out : null
}

export function newStep(intentionId: string, order: number, what: string, hedge: Hedge): Step {
  return { id: `${intentionId}_${order}`, intentionId, order, what, hedge, verdict: "open", standing: "proposed", repeats: [], asked: [] }
}

/** Read pieces, in order, into records. `now` gives the day; each piece gives its minute. */
export function readPieces(pieces: ReadPiece[], now: Date, source: RecordSource): Reading {
  const day = dayKey(now)
  const out: Reading = { intentions: [], actions: [], feelings: [], displacements: [] }
  for (const p of pieces) {
    const at = isoAt(now, p.hhmm)
    const moved = displacementIn(p.text)
    if (moved) out.displacements.push({ ...moved, at, said: p.text })

    if (p.route === "plan" || p.route === "todo") {
      const id = hashId("in", day, p.text)
      const fromModel = hintSteps(p.hint, p.text)
      const parts = fromModel ?? (p.route === "todo" ? [{ what: todoWhat(p.payload ?? p.text), hedge: "must" as Hedge }] : splitSteps(p.text))
      if (!parts.length) continue
      if (p.route === "plan" && !planWorthy(p.text, parts)) continue
      const steps = parts.map((s, i) => newStep(id, i, s.what, s.hedge))
      out.intentions.push({ id, at, day, said: p.text, steps, source })
      const rules = beforeFeeling(p.text)
      const felt = {
        excitement: asScale(p.hint?.excitement) ?? rules.excitement,
        resistance: asScale(p.hint?.resistance) ?? rules.resistance,
        importance: asScale(p.hint?.importance) ?? rules.importance,
      }
      // A stated feeling belongs to a one-step plan. Over several steps the words do not say which, so it is asked.
      if (steps.length === 1 && (felt.excitement !== undefined || felt.resistance !== undefined || felt.importance !== undefined)) {
        const byModel = asScale(p.hint?.excitement) !== undefined || asScale(p.hint?.resistance) !== undefined
        out.feelings.push({ id: hashId("fb", steps[0]!.id), at, day, phase: "before", stepId: steps[0]!.id, ...clean(felt), words: p.text, by: byModel ? "model" : "said", standing: "proposed" })
      }
      continue
    }

    const kind = ACTION_ROUTES[p.route] ?? (p.route === "note" && !moved && DID.test(p.text) && !FUTURE.test(p.text) ? "other" : null)
    if (kind) {
      const what = (p.payload ?? p.text).replace(/\s+/g, " ").trim().slice(0, 80)
      const id = hashId("ac", day, p.hhmm, what.toLowerCase())
      const wake = /\b(woke up|got up)\b/i.test(p.text)
      out.actions.push({ id, day, at, ...(p.end ? { end: isoAt(now, p.end) } : {}), what, kind: wake ? "wake" : kind, said: p.text, source, asked: [] })
    }

    if (p.route === "mood" || (FEEL.test(p.text) && p.route === "note")) {
      const rules = afterFeeling(p.text)
      const satisfaction = asScale(p.hint?.satisfaction) ?? rules.satisfaction
      const about = typeof p.hint?.about === "string" && p.hint.about.trim() && overlap(p.hint.about, p.text) >= 0.5 ? p.hint.about.trim() : rules.about
      if (satisfaction === undefined) continue
      out.feelings.push({
        id: hashId("fa", day, p.text),
        at,
        day,
        phase: "after",
        ...(about ? { aboutWords: about } : {}),
        satisfaction,
        words: p.text,
        by: asScale(p.hint?.satisfaction) !== undefined ? "model" : "said",
        standing: "proposed",
      })
    }
  }
  return out
}

function clean<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}
