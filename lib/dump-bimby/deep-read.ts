/**
 * lib/dump-bimby/deep-read.ts — A long message, read whole by a model and checked by code (pure)
 *
 * The rules in `parse.ts` find plans. A long message also says how the person feels, what they think, where they are,
 * who is around them and what is true of those people, what they are doing and how the time splits, and ideas. A model
 * lists those as small items. Each one names its kind, the words it rests on, and whether it was said, implied or a
 * guess. Code then checks every item: a quote that is not in the message drops the item, and an item that uses words
 * the message does not have can not be "said". The split of time ("75% the reel, 20% the video") is read by code.
 * No store and no network here: `deep-run.ts` makes the calls, `deep-plan.ts` builds the card.
 */
import { readLinePrefix } from "@/lib/ingest/bim-chat-prefix"
import { looksLikeRecipe } from "@/lib/kitchen-bimby/parse"
import { looksLikeDayPlan } from "@/lib/plan-bimby/day/read"
import { sentences } from "@/lib/thought-patterns/patterns"
import { hasDeadlineGoal } from "./parse"

export const DEEP_KINDS = ["feeling", "thought", "place", "person", "doing", "happened", "plan", "idea", "buy", "food", "drink", "medicine"] as const
export type DeepKind = (typeof DEEP_KINDS)[number]
export const SURENESS = ["said", "implied", "guess"] as const
export type Sureness = (typeof SURENESS)[number]

export interface DeepItem {
  kind: DeepKind
  /** The item in a few words: the mood word, the place, the fact, the step. */
  text: string
  /** Who a `person` item is about; what a `feeling` is about. */
  about: string
  /** The exact words it rests on. */
  quote: string
  sure: Sureness
  when: "past" | "now" | "future"
}

/** "75% holiday reel": one part of a split the person gave. */
export interface TimeShare {
  what: string
  percent: number
  quote: string
}

const FEEL = /\b(?:feel(?:ing|s)?|felt|sad\w*|anxious|anxiety|stress\w*|embarrass\w*|asham\w*|guilt\w*|regret\w*|lonely|angry|mad|upset|depress\w*|overwhelm\w*|exhaust\w*|tired|happy|excited|proud|calm|grateful|relieved|worried|worry|scared|nervous|jealous|hurt|bored|ugh)\b/i
const SHARE = /(\d{1,3})\s*(?:%|percent\b)\s*(?:of\s+(?:it|my\s+\w+)\s+(?:is|on)\s+)?([^,;.%\n]+?)(?=\s*(?:,|;|\.|\n|$|\band\s+\d{1,3}\s*(?:%|percent)))/gi
const COMMAND = /\b(?:add|put)\b.{0,60}\b(?:to|on)\b.{0,30}\blist\b/i

/** "75% holiday reel, 22% video, 3% thinking about the packet". Two parts or more, adding up to at most 105. */
export function readShares(text: string): TimeShare[] {
  const out = [...text.matchAll(SHARE)]
    .map((m) => ({ percent: Number(m[1]), what: m[2]!.replace(/^(?:the|on|for|is)\s+/i, "").replace(/\s+(?:which|because|so that|but)\s+.*$/i, "").trim(), quote: m[0].trim() }))
    .filter((s) => s.percent > 0 && s.percent <= 100 && s.what.length >= 2)
  const sum = out.reduce((n, s) => n + s.percent, 0)
  return out.length >= 2 && sum <= 105 ? out : []
}

/**
 * Whether a message is long personal prose, the kind the deep read is for. A question, a prefixed command, a list to
 * add, a timed log, a recipe, a paste with a link, a day plan and one goal with a clock have readers of their own.
 */
export function looksLikeLongProse(text: string): boolean {
  const t = text.trim()
  if (t.length < 220 || t.split(/\s+/).length < 40) return false
  if (readLinePrefix(t) || COMMAND.test(t) || /https?:\/\//i.test(t) || looksLikeRecipe(t) || hasDeadlineGoal(t)) return false
  if ((t.match(/\b\d{1,2}:\d{2}\b/g) ?? []).length >= 2) return false
  const ss = sentences(t)
  if (ss.length && ss.every((s) => /\?\s*$/.test(s))) return false
  // A list of the rest of the day is the day lane's. A message about feelings that also names steps is not one.
  if (looksLikeDayPlan(t) && !FEEL.test(t)) return false
  const mine = (t.match(/\b(?:i|i'm|im|i've|me|my|myself)\b/gi) ?? []).length
  return FEEL.test(t) || readShares(t).length > 0 || mine >= 3
}

const KIND_HELP: Record<DeepKind, string> = {
  feeling: 'one emotion. text = the emotion in one or two words. about = what caused it. "The stress pulled me away" holds the feeling stress.',
  thought: "a belief, worry, realization or judgement of theirs. text = the thought, short.",
  place: 'where the writer is or was. text = the place in one or two words, such as "home".',
  person: 'a fact about somebody who is not the writer. about = who, as the message calls them ("mom", "the landlord", a name), never "me". text = the fact, without the name.',
  doing: "an activity they are in the middle of. text = the activity.",
  happened: "something that took place. text = the event, short, with who was in it.",
  plan: "something to do, or that will happen. text = the step, starting with a verb.",
  idea: "something they might make or try. text = the idea.",
  buy: "a thing to buy. text = the thing.",
  food: "a thing they ate. text = the food.",
  drink: "a thing they drank. text = the drink.",
  medicine: "a medicine they took. text = the medicine.",
}

const EXAMPLE_TEXT = "Kind of dreading tonight. My landlord knocked while I was still in bed, wants the rent early again. Maybe I could sell the old amp, and I have to call the bank. Had some tea."
const EXAMPLE: DeepItem[] = [
  { kind: "feeling", text: "dread", about: "tonight", quote: "Kind of dreading tonight", sure: "said", when: "now" },
  { kind: "place", text: "home", about: "", quote: "while I was still in bed", sure: "implied", when: "past" },
  { kind: "person", text: "wants the rent early, not for the first time", about: "landlord", quote: "wants the rent early again", sure: "said", when: "now" },
  { kind: "happened", text: "landlord knocked at the door", about: "", quote: "My landlord knocked while I was still in bed", sure: "said", when: "past" },
  { kind: "idea", text: "sell the old amp", about: "", quote: "Maybe I could sell the old amp", sure: "said", when: "future" },
  { kind: "plan", text: "call the bank", about: "", quote: "I have to call the bank", sure: "said", when: "future" },
  { kind: "drink", text: "tea", about: "", quote: "Had some tea", sure: "said", when: "past" },
]

/**
 * A big model reads every kind in one call. The small model on this computer finds far more when it is asked about a
 * few kinds at a time (2026-12-22, `deep-cases.ts`), so it reads the message once per group.
 */
export const DEEP_PASSES: readonly (readonly DeepKind[])[] = [
  ["feeling", "thought", "place"],
  ["person", "happened", "doing"],
  ["plan", "idea", "buy", "food", "drink", "medicine"],
]

export function deepSystem(kinds: readonly DeepKind[] = DEEP_KINDS): string {
  const some = kinds.length < DEEP_KINDS.length
  return `You read one message a person wrote about their life. ${some ? "List every item of the kinds below, and nothing else" : "List every separate fact in it"}: what is said outright, and what it clearly implies. Miss nothing. Invent nothing.

kind, one of:
${kinds.map((k) => `- ${k}: ${KIND_HELP[k]}`).join("\n")}

Other fields:
- quote: the exact words of the message it rests on, copied letter for letter, 3 to 15 words.
- sure: "said" when the words state it. "implied" when it follows from the words. "guess" when it might be wrong.
- when: "past", "now" or "future".

Rules:
- One item per fact. Two emotions are two items. Two people are two items.
- Read every sentence to the end of the message.
${kinds.includes("place") ? "- A place is often only implied: hearing somebody through a wall, or lying in bed or on a couch, means being at home.\n" : ""}- Refer to people as the message does. Never write he, she, him or her.
- Percentages of time are read elsewhere: leave them out.

Example. Message: "${EXAMPLE_TEXT}"
${JSON.stringify({ items: EXAMPLE.filter((i) => kinds.includes(i.kind)) })}

Output JSON only.`
}

export const deepSchema = (kinds: readonly DeepKind[] = DEEP_KINDS) => ({
  type: "object",
  properties: {
    items: {
      type: "array",
      maxItems: kinds.length < DEEP_KINDS.length ? 12 : 28,
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...kinds] },
          text: { type: "string", maxLength: 140 },
          about: { type: "string", maxLength: 60 },
          quote: { type: "string", maxLength: 160 },
          sure: { type: "string", enum: [...SURENESS] },
          when: { type: "string", enum: ["past", "now", "future"] },
        },
        required: ["kind", "text", "about", "quote", "sure", "when"],
      },
    },
  },
  required: ["items"],
})

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9%']+/g, " ").trim()
const STOP = new Set("the a an and or but of to in on at for with from by is are was were be been it its this that they them their i me my we our you your not no so as if than then about into out up down just really very some any all have has had do does did will would could should can may might".split(" "))
export const contentWords = (s: string): string[] => flat(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w))

/** Share of `a`'s content words that are also in `b`, by their first five letters ("neighbors", "neighbor's"). */
export function overlap(a: string, b: string): number {
  const aw = contentWords(a)
  if (!aw.length) return 0
  const bw = new Set(contentWords(b).map((w) => w.slice(0, 5)))
  return aw.filter((w) => bw.has(w.slice(0, 5))).length / aw.length
}

/** The sentence a loose quote came from, when at least 80% of its words are in one. Null when it is not in the message. */
function ground(quote: string, text: string): string | null {
  const q = flat(quote)
  if (!q) return null
  if (` ${flat(text)} `.includes(` ${q} `)) return quote.trim()
  return sentences(text).find((s) => contentWords(quote).length >= 2 && overlap(quote, s) >= 0.8) ?? null
}

/** Check a model's answer against the message. Returns the kept items and why the others went. */
export function checkDeep(raw: unknown, text: string): { items: DeepItem[]; dropped: string[] } {
  const list = (raw as { items?: unknown } | null)?.items
  const dropped: string[] = []
  const items: DeepItem[] = []
  if (!Array.isArray(list)) return { items, dropped: ["no items list"] }
  for (const r of list as Record<string, unknown>[]) {
    const s = (k: string) => (typeof r?.[k] === "string" ? (r[k] as string).replace(/\s+/g, " ").trim() : "")
    const kind = s("kind") as DeepKind
    const body = s("text").replace(/[.\s]+$/, "")
    if (!DEEP_KINDS.includes(kind) || !body) {
      dropped.push(`${s("kind") || "no kind"}: not usable`)
      continue
    }
    const quote = ground(s("quote"), text)
    if (!quote) {
      dropped.push(`${kind} “${body.slice(0, 40)}”: its quote is not in the message`)
      continue
    }
    if (kind === "person" && (!s("about") || /^(?:i|me|myself|self|the writer|writer|the person)$/i.test(s("about")))) {
      dropped.push(`person “${body.slice(0, 40)}”: nobody named`)
      continue
    }
    // A small model sometimes hands the prompt's own example back (2026-12-22).
    if (EXAMPLE.some((e) => overlap(body, e.text) >= 0.75) && overlap(body, text) < 0.5) {
      dropped.push(`${kind} “${body.slice(0, 40)}”: from the example, not the message`)
      continue
    }
    let sure = (SURENESS as readonly string[]).includes(s("sure")) ? (s("sure") as Sureness) : "guess"
    // Words the message does not have were not said. A mood, a place or a thought is often named in other words.
    if (sure === "said" && overlap(body, text) < 0.5) sure = "implied"
    const when = s("when") === "past" || s("when") === "future" ? (s("when") as "past" | "future") : "now"
    const twin = items.find((i) => i.kind === kind && flat(i.about) === flat(s("about")) && (flat(i.text) === flat(body) || (contentWords(body).length > 1 && overlap(body, i.text) >= 0.75)))
    if (twin) {
      dropped.push(`${kind} “${body.slice(0, 40)}”: listed twice`)
      continue
    }
    items.push({ kind, text: body, about: s("about"), quote, sure, when })
  }
  return { items, dropped }
}

/** The message in parts a model can read whole, cut between sentences. A sentence longer than `max` is cut at a comma or space. */
export function chunks(text: string, max: number): string[] {
  const out: string[] = []
  let cur = ""
  const add = (s: string) => {
    if (cur && cur.length + s.length + 1 > max) {
      out.push(cur)
      cur = ""
    }
    cur = cur ? `${cur} ${s}` : s
  }
  for (let s of sentences(text)) {
    while (s.length > max) {
      const at = Math.max(s.lastIndexOf(", ", max), s.lastIndexOf("; ", max))
      const cut = at > max / 2 ? at + 1 : Math.max(s.lastIndexOf(" ", max), 1)
      add(s.slice(0, cut).trim())
      s = s.slice(cut).trim()
    }
    if (s) add(s)
  }
  if (cur) out.push(cur)
  return out
}

// ---------------------------------------------------------------- tidy

/** Feeling words a reader can not miss, said about oneself. Each names the feeling the card keeps. */
const FEELING_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\bstress(?:ed|ful)?\b/i, "stress"],
  [/\b(?:anxious|anxiety)\b/i, "anxiety"],
  [/\bembarrass(?:ed|ment)\b/i, "embarrassment"],
  [/\b(?:ashamed|shame)\b/i, "shame"],
  [/\bregret\b/i, "regret"],
  [/\bguilt(?:y)?\b/i, "guilt"],
  [/\boverwhelm(?:ed)?\b/i, "overwhelm"],
  [/\b(?:sad|sadness)\b/i, "sadness"],
  [/\blonely\b/i, "loneliness"],
  [/\b(?:exhausted|tired)\b/i, "tiredness"],
  [/\brelie(?:f|ved)\b/i, "relief"],
  [/\bproud\b/i, "pride"],
  [/\bexcited\b/i, "excitement"],
]
const MINE = /\b(?:i|i'm|im|me|my|myself)\b/i

/** Feelings named outright, by code. Runs with no model, and beside one: a small model can miss one of three. */
export function feelingsByRule(text: string): DeepItem[] {
  const out: DeepItem[] = []
  for (const s of sentences(text)) {
    if (!MINE.test(s)) continue
    for (const [re, name] of FEELING_WORDS) {
      const m = re.exec(s)
      if (!m || out.some((i) => i.text === name) || /\b(?:not|never|isn't|wasn't|no|n't)\s+(?:\w+\s+)?$/i.test(s.slice(0, m.index))) continue
      const at = Math.max(0, s.lastIndexOf(" ", Math.max(0, m.index - 24)))
      out.push({ kind: "feeling", text: name, about: "", quote: s.slice(at, m.index + m[0].length + 40).trim(), sure: "said", when: "now" })
    }
  }
  return out
}

const NOW_DOING = /\b(?:now i'?m|i'?m (?:now |still |just |on |at |in )|pretending to|right now)\b/i
const AHEAD = /\b(?:need|want|will|should|have to|has to|got to|gotta|going to|gonna|plan(?:ning)?|tomorrow|tonight|later|before|next|hope|hoping|about to)\b/i
const AT_HOME = /\bthrough (?:my|the|our) (?:walls?|ceiling|floor)\b|\b(?:on (?:my|the) couch|in (?:my )?bed|at home|my (?:apartment|living room|kitchen|bedroom))\b|\bmy (?:upstairs |downstairs |next.door )?neighbou?rs?\b.{0,60}\bhear\b|\b(?:my )?neighbou?rs?\b.{0,60}\bhear\b/i
const HOME = /\b(?:home|house|apartment|flat|indoors|inside|bed|couch)\b/i
/** Higher first. A lower kind that only says again what a higher one holds is dropped. */
const RANK: readonly DeepKind[] = ["medicine", "food", "drink", "buy", "plan", "idea", "person", "thought", "happened", "doing"]

/**
 * What the model's list still needs from code: a split of time read as people or places goes, a place only stays when
 * it is where the writer is or was, the same fact under two kinds is kept once, and a feeling named outright is added.
 */
export function tidyDeep(items: readonly DeepItem[], text: string): { items: DeepItem[]; dropped: string[] } {
  const dropped: string[] = []
  const no = (i: DeepItem, why: string) => {
    dropped.push(`${i.kind} “${i.text.slice(0, 40)}”: ${why}`)
    return false
  }
  let kept = items.filter((i) => {
    if (["person", "place", "doing", "happened"].includes(i.kind) && /\d{1,3}\s*(?:%|percent)/i.test(i.quote)) return no(i, "part of the time split")
    if (i.kind === "feeling" && i.text.split(/\s+/).length > 4) return no(i, "not a feeling")
    if (i.kind === "plan" && i.when === "past") return no(i, "already past")
    if (i.kind === "doing" && i.when !== "now") return no(i, "not going on now")
    if (i.kind === "person" && overlap(i.about, text) < 0.5) return no(i, "nobody by that name in the message")
    if (i.kind === "place") {
      if (i.when === "future" || /\b(?:need|have|want|going) to\b/i.test(i.quote)) return no(i, "not where you are")
      if (i.sure !== "said" && !HOME.test(i.text)) return no(i, "a place nobody said")
      // "at the studio" anywhere in the message is enough: a quote is often cut before the place.
      const words = contentWords(i.text)
      if (i.sure === "said" && !words.some((w) => new RegExp(`\\b(?:at|in|on|from|inside)\\s+(?:\\w+\\s+){0,2}${w.replace(/[^a-z0-9']/g, "")}`, "i").test(text))) return no(i, "a place nobody said")
    }
    return true
  })
  kept = kept.map((i) => (i.kind === "place" && HOME.test(i.text) ? { ...i, text: "home", sure: /\bhome\b/i.test(i.quote) ? i.sure : ("implied" as const) } : i))
  kept = kept.filter((i, n) => i.kind !== "place" || kept.findIndex((j) => j.kind === "place" && j.text.toLowerCase() === i.text.toLowerCase()) === n)
  if (!kept.some((i) => i.kind === "place" && i.when === "now" && i.text === "home")) {
    const m = AT_HOME.exec(text)
    if (m) kept = [...kept.filter((i) => !(i.kind === "place" && i.text === "home")), { kind: "place", text: "home", about: "", quote: m[0], sure: "implied", when: "now" }]
  }
  // "now I'm on the couch pretending to work" is what they are doing, not a plan.
  kept = kept.map((i) => (i.kind === "plan" && NOW_DOING.test(i.quote) && !AHEAD.test(i.quote) ? { ...i, kind: "doing" as const, when: "now" as const } : i))
  // "had two coffees and half a bagel" beside the coffee and the bagel says them twice.
  const eaten = kept.filter((i) => i.kind === "food" || i.kind === "drink" || i.kind === "medicine").map((i) => i.text).join(" ")
  kept = kept.filter((i) => ((i.kind === "happened" || i.kind === "doing") && eaten && overlap(i.text, eaten) >= 0.7 ? no(i, "already kept as food or drink") : true))
  const rank = (k: DeepKind) => RANK.indexOf(k)
  kept = kept.filter((i) => {
    if (rank(i.kind) < 0) return true
    const over = kept.find((j) => j !== i && rank(j.kind) >= 0 && rank(j.kind) < rank(i.kind) && overlap(i.text, `${j.about} ${j.text}`) >= 0.6)
    return over ? no(i, `already kept as ${over.kind}`) : true
  })
  for (const f of feelingsByRule(text)) if (!kept.some((i) => i.kind === "feeling" && (i.text.slice(0, 4).toLowerCase() === f.text.slice(0, 4) || FEELING_WORDS.some(([re, name]) => name === f.text && re.test(i.text))))) kept.unshift(f)
  return { items: kept, dropped }
}

/** Sentences no item rests on, so nothing said goes missing without a word. */
export function unread(text: string, items: readonly DeepItem[], shares: readonly TimeShare[] = []): string[] {
  const quotes = [...items.map((i) => i.quote), ...shares.map((s) => s.quote)].join(" ")
  return sentences(text).filter((s) => contentWords(s).length >= 3 && overlap(s, quotes) < 0.35)
}
