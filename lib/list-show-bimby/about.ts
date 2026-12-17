/**
 * lib/list-show-bimby/about.ts — "What are they about mostly?": what a shown list is about, in plain words
 *
 * A follow-up to a list BIM just showed ("what books do I own?" then "what are they about mostly?"), or a line that
 * names the list itself ("what are the books I own about?", "what kinds of films are on Films?").
 *
 * 1. `asksAbout` (code): the line asks what something is about, and refers to the list shown or names one.
 * 2. `profileItems` (the Lists BIMBY's read, `lib/lists-helper/profile.ts`): picks the attributes that say what the
 *    items are about (genre, subjects, Dewey subjects, tags), who made them, the years, and counts every term.
 * 3. The model (LLM on): two to four plain sentences from those counts and the titles. It may not add a count.
 *    LLM off, or the model fails: code writes the sentences from the same counts.
 *
 * The counts go in the evidence fold under the answer.
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { itemTitle } from "@/lib/item-utils"
import { composeListAttributes } from "@/lib/item-types"
import { profileItems, profileLines, type Facet, type ListProfile } from "@/lib/lists-helper/profile"
import { contentWords } from "@/lib/bim-flow/vault-search"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { AttributeDefinition, ItemTypeDefinition, List, Task } from "@/lib/types"
import { findList } from "./find"
import { showItems, type ListShow } from "./run"

/** Words that ask what something is about. */
const ABOUT =
  /\b(?:about|sum up|recap|rundown|tl;?dr|break (?:it |them |this |that )?down|topics?|themes?|subjects?|genres?|(?:kinds?|sorts?|types?) of|summar(?:y|ize|ise)|describe|gist|overview|in common|mostly|categor(?:y|ies)|what(?:'s| is) the (?:vibe|theme))\b/i
// "summar\w*": "summar\b" never matched "summarize", so "summarize my cooking ideas list" was filed as a cooking idea.
const ASK = /\?\s*$|^(?:(?:can you |could you |please |pls )?(?:what|which|how|summar\w*|sum up|recap|describe|break down|give me|tell me|any|so|tl;?dr))\b/i
const WRITES = /\b(?:add|put|move|remove|delete|drop|file|rename|create|mark|check off|cross off)\b/i
/** A line that points back at what was shown. */
const POINTS_BACK = /\b(?:they|them|these|those|this list|that list|the list|this one|that one|it|its)\b/i
/** Words an about-question says that are neither the list's name nor a new subject. */
const SPARE = new Set(
  `about mostly mainly generally overall topic topics theme themes subject subjects genre genres kind kinds sort sorts type types
  summary summarize summarise describe gist overview common category categories vibe list lists item items thing things
  stuff tell give books book idea ideas recap rundown sum break down please can could all whole entire`.split(/\s+/),
)

export interface AboutAsk {
  /** Read from the line itself ("what are the books I own about?"), not from what was shown before. */
  named: boolean
}

/**
 * The line asks what a list is about. `shown` is the list BIM showed last, if any is still fresh.
 * Returns the show to describe, or null to leave the line for the next lane.
 */
export function asksAbout(
  text: string,
  shown: ListShow | null,
  lists: { id: string; name: string }[],
  skip: Set<string> = new Set(),
  /** A list a BIMBY keeps under a name of its own ("my cooking ideas" → every cooking list), tried after the titles. */
  resolve?: (bare: string) => ListShow | null,
): { show: ListShow; named: boolean } | null {
  const t = text.trim()
  if (!t || t.length > 160 || t.includes("\n") || WRITES.test(t) || t.includes(":")) return null
  if (!ABOUT.test(t) || !ASK.test(t)) return null
  // "what are the books i own about?" names its list once the about-words are gone.
  const bare = t.replace(new RegExp(ABOUT.source, "gi"), " ").replace(/\s+/g, " ").trim()
  const hit = bare ? findList(bare, lists, skip) : null
  if (hit) return { show: { title: hit.name, listIds: hit.ids }, named: true }
  const kept = bare ? resolve?.(bare) : null
  if (kept) return { show: kept, named: true }
  if (!shown) return null
  // A follow-up: only words that point back or ask, plus words of the shown list's own name.
  const title = new Set(contentWords(shown.title).map((w) => w.replace(/s$/, "")))
  const left = contentWords(t).filter((w) => !SPARE.has(w) && !title.has(w.replace(/s$/, "")))
  if (left.length) return null
  if (!POINTS_BACK.test(t) && contentWords(t).every((w) => SPARE.has(w))) {
    // "what are the main themes?" with nothing pointing back still means what was just shown.
    if (!/\b(?:the|main|mostly|mainly|overall|in common)\b/i.test(t)) return null
  }
  return { show: shown, named: false }
}

/** Every attribute the shown items can hold: their lists' and types', then the definitions kept on the items. */
export function defsFor(show: ListShow, items: readonly Task[], lists: readonly List[], types: readonly ItemTypeDefinition[]): AttributeDefinition[] {
  const byId = new Map<string, AttributeDefinition>()
  for (const id of show.listIds ?? []) {
    const list = lists.find((l) => l.id === id)
    if (list) for (const d of composeListAttributes(list, types as ItemTypeDefinition[])) byId.set(d.id, d)
  }
  for (const t of items) for (const d of t.itemAttributeDefinitions ?? []) if (d?.id && !byId.has(d.id)) byId.set(d.id, d)
  return [...byId.values()]
}

/** Terms too broad to say what a shelf is about. */
const BROAD = /^(?:(?:general )?(?:non-?)?fiction|general|miscellanea|literature|science|history|reference|books?|other)$/i

/** Words kept capitalized in a sentence: names of peoples, places, faiths, people. */
const PROPER = /^(?:American|English|British|French|German|Italian|Hebrew|Jewish|Christian|Christianity|Islam|Buddhist|Buddhism|Eastern|Western|United|States|Europe|European|Asia|Asian|Jung|Freud|God|Tao|Zen|Paris|Africa|African|Native|Indian|Greek|Roman|Latin)$/
/** "Philosophy & psychology" → "philosophy and psychology"; "Jung, C. G." stays as it is. */
const lower = (s: string) =>
  s.includes(",") && !/&/.test(s) ? s : s.replace(/\s*&\s*/g, " and ").split(" ").map((w) => (PROPER.test(w) || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase())).join(" ")
const stems = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3).map((w) => w.slice(0, 6))
const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`)

function fictionShare(p: ListProfile): { fiction: number; nonfiction: number } | null {
  for (const f of p.about) {
    const n = (re: RegExp) => f.terms.find((c) => re.test(c.term))?.n ?? 0
    const nonfiction = n(/^non-?fiction$/i)
    const fiction = n(/^fiction$/i)
    if (nonfiction + fiction >= p.count / 3) return { fiction, nonfiction }
  }
  return null
}

/** The broad shelves (the facet most items hold) and the narrow subjects (the facet with the most distinct terms). */
function shelves(p: ListProfile): { broad: Facet | null; narrow: Facet | null } {
  const usable = p.about.filter((f) => f.terms.some((c) => !BROAD.test(c.term) && c.n >= 2))
  const broad = usable[0] ?? null
  const narrow = usable.filter((f) => f !== broad).sort((a, b) => b.terms.length - a.terms.length)[0] ?? null
  return { broad, narrow }
}

/** What code says when no model writes it. Plain, from the counts alone. */
export function codeSummary(title: string, p: ListProfile): string {
  if (!p.count) return `${title} is empty.`
  const { broad, narrow } = shelves(p)
  if (!broad) return `${title} has ${p.count} items, but they keep no genre, subject or tag to say what they are about.`
  const out: string[] = []
  const share = fictionShare(p)
  if (share && share.nonfiction > share.fiction * 2) out.push(`${title} is mostly nonfiction (${share.nonfiction} of ${p.count}).`)
  else if (share && share.fiction > share.nonfiction * 2) out.push(`${title} is mostly fiction (${share.fiction} of ${p.count}).`)
  const top = broad.terms.filter((c) => !BROAD.test(c.term)).slice(0, 4)
  out.push(`${out.length ? "The biggest" : `The biggest in ${title}`} are ${and(top.map((c) => `${lower(c.term)} (${c.n})`))}.`)
  // A subject already said in a shelf's name ("philosophy" in "philosophy & psychology") is not said again.
  const said = new Set(top.flatMap((c) => stems(c.term)))
  const more = (narrow ?? broad).terms
    .filter((c) => c.n >= 2 && !BROAD.test(c.term) && !stems(c.term).some((w) => said.has(w)) && !/^(?:united states|miscellanea)$/i.test(c.term))
    .filter((c) => (stems(c.term).forEach((w) => said.add(w)), true))
    .slice(0, 6)
  if (more.length) out.push(`Subjects that come up again and again: ${and(more.map((c) => lower(c.term)))}.`)
  return out.join(" ")
}

const SYSTEM = `You tell the owner what their collection is mostly about, from counted facts and real examples.
Write three or four sentences of plain, specific prose. Lead with the biggest themes, in order of weight, and name two or three titles from that theme's examples for each.
Group close subjects into one theme in your own words: physics, quantum theory and relativity are one; Jung, psychoanalysis and the unconscious are one; mysticism, spirituality and the occult are one.
Say how much is fiction when the facts give it, and name an author who recurs when one does.
Use only counts in the facts and only titles in the examples. Never invent a count, a title or an author. Put titles in double quotes.
Talk to the owner as "you" ("Your shelves lean toward ..."). No lists, headings, bold or emoji. No preamble such as "Based on". Avoid the words delve, additionally, rich, diverse, tapestry.
Answer in JSON: {"summary": "..."}.`

const SCHEMA = { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] }

/**
 * The themes worth naming, with the titles that hold each: every non-broad term on three items or more, across
 * facets, most items first, one per spelling. Fiction is kept here though it is broad: how much is fiction matters.
 */
export function themeLines(p: ListProfile, max = 16): string[] {
  const seen = new Set<string>()
  const all = p.about.flatMap((f) => f.terms).filter((c) => c.n >= 3 && (!BROAD.test(c.term) || /^fiction$/i.test(c.term)))
  const out: string[] = []
  for (const c of all.sort((a, b) => b.n - a.n)) {
    const key = c.term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(`${c.term} (${c.n}): ${c.titles.map((t) => `"${t}"`).join(", ")}`)
    if (out.length >= max) break
  }
  return out
}

/** The model's sentences, or null when it gave none worth showing. */
export async function modelSummary(question: string, title: string, p: ListProfile, call: ModelCall, model?: string): Promise<string | null> {
  const user = [
    `The owner asked: "${question}"`,
    `Collection: ${title}`,
    "",
    "Facts:",
    ...profileLines(p, 14),
    "",
    "Themes, with examples:",
    ...themeLines(p),
    "",
    `Other titles: ${p.titles.slice(0, 120).join("; ")}`,
  ].join("\n")
  const out = (await call({ ...(model ? { model } : {}), system: SYSTEM, user, schema: SCHEMA, maxTokens: 450, temperature: 0.3 })) as { summary?: unknown } | null
  const said = typeof out?.summary === "string" ? out.summary.replace(/\*\*/g, "").replace(/\s+/g, " ").trim() : ""
  // Two sentences at least, and no list shape.
  if (said.length < 60 || /^\s*[-*•\d]+[.)]?\s/m.test(said)) return null
  return said
}

/** Words too plain to name what a list's items share: verbs of doing, hedges, measures. */
const PLAIN_WORDS = new Set(
  `try use cook cooking making buy put keep store add some something stuff thing things way ways good great nice easy
  quick lot bunch kind sort different regular basis apparently home own new old extra every week day time look see know
  think saw said can could would should will one two three bit pretty super much many really idea ideas maybe soon later`.split(/\s+/),
)
const singular = (w: string) => (w.length > 4 && w.endsWith("es") && /(?:ch|sh|ss|x|o)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)

/** The words that come back across a list's titles, each on two items or more, most items first, with those items. */
export function recurringWords(titles: readonly string[], max = 8): { word: string; n: number; titles: string[] }[] {
  const by = new Map<string, Set<string>>()
  for (const t of titles) {
    for (const w of new Set(contentWords(t).map(singular))) {
      if (PLAIN_WORDS.has(w) || w.length < 3) continue
      by.set(w, (by.get(w) ?? new Set()).add(t))
    }
  }
  return [...by.entries()]
    .filter(([, ts]) => ts.size >= 2)
    .map(([word, ts]) => ({ word, n: ts.size, titles: [...ts].slice(0, 4) }))
    .sort((a, b) => b.n - a.n || a.word.localeCompare(b.word))
    .slice(0, max)
}

const clip = (t: string, n = 48) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

/**
 * What code says of a list that keeps no genre, subject or tag (cooking ideas, a to-do list, notes): how many,
 * the words that come back across the titles, and the newest few. `titles` are newest first.
 */
export function titleSummary(title: string, titles: readonly string[], done = 0): string {
  if (!titles.length) return done ? `${title} has nothing open; ${done} done.` : `${title} is empty.`
  const out = [`${title} has ${titles.length} open item${titles.length === 1 ? "" : "s"}${done ? ` (${done} done)` : ""}.`]
  const words = recurringWords(titles, 6)
  if (words.length) out.push(`What comes up most: ${and(words.map((w) => `${w.word} (${w.n})`))}.`)
  out.push(`Newest: ${titles.slice(0, Math.min(4, titles.length)).map((t) => clip(t)).join("; ")}.`)
  return out.join(" ")
}

const TITLES_SYSTEM = `You summarize one of the owner's lists from its items, written in their own words.
Write three to five sentences of plain, specific prose. Group the items into the few themes they actually fall into, biggest first, and name two or three real items for each theme, shortened to a few words.
Say how many items there are. Use only items given. Never invent an item, a count or a plan the owner did not write.
Talk to the owner as "you" ("Most of your ideas are ..."). No lists, headings, bold or emoji. No preamble such as "Based on" or "Here is". Avoid the words delve, additionally, rich, diverse, tapestry, journey.
Answer in JSON: {"summary": "..."}.`

/** The model's sentences over the titles themselves, or null when it gave none worth showing. */
export async function modelTitleSummary(question: string, title: string, titles: readonly string[], call: ModelCall, model?: string): Promise<string | null> {
  const user = [
    `The owner asked: "${question}"`,
    `List: ${title} (${titles.length} open items, newest first)`,
    "",
    "Words that recur:",
    ...recurringWords(titles, 10).map((w) => `${w.word} (${w.n})`),
    "",
    "Items:",
    ...titles.slice(0, 150).map((t) => `- ${clip(t.replace(/\s+/g, " "), 160)}`),
  ].join("\n")
  const out = (await call({ ...(model ? { model } : {}), system: TITLES_SYSTEM, user, schema: SCHEMA, maxTokens: 500, temperature: 0.3 })) as { summary?: unknown } | null
  const said = typeof out?.summary === "string" ? out.summary.replace(/\*\*/g, "").replace(/\s+/g, " ").trim() : ""
  if (said.length < 60 || /^\s*[-*•\d]+[.)]?\s/m.test(said)) return null
  return said
}

/** Newest made first. */
function newestFirst(items: readonly Task[]): Task[] {
  const at = (t: Task) => new Date(t.createdAt ?? 0).getTime() || 0
  return [...items].sort((a, b) => at(b) - at(a))
}

/** The items a show holds, open ones only when any are open (done ones are history, not what the list is about). */
export function aboutItems(show: ListShow, tasks: readonly Task[]): Task[] {
  const all = showItems(show, tasks)
  const open = all.filter((t) => !isClearedFromWork(t))
  return open.length ? open : all
}

export interface AboutDeps {
  lists: () => List[]
  types: () => ItemTypeDefinition[]
  tasks: () => readonly Task[]
  /** The model for the sentences, or null for code alone. */
  model?: { call: ModelCall; model: string } | null
}

export interface AboutReply {
  text: string
  route: string
  evidence: string[]
  show: ListShow
}

const short = (model: string) => model.replace(/-instruct$/, "").replace(/^qwen3\.5:/, "q3.5 ").replace(/^qwen2\.5:/, "q2.5 ").replace(/^qwen3:/, "q3 ")

/** Profile the shown list and say what it is about. Never throws: a failed model falls back to code. */
export async function describeShow(question: string, show: ListShow, deps: AboutDeps): Promise<AboutReply> {
  const t0 = Date.now()
  const items = aboutItems(show, deps.tasks())
  const profile = profileItems(items, defsFor(show, items, deps.lists(), deps.types()), (t) => itemTitle(t))
  // A list that keeps no genre, subject or tag (cooking ideas, notes, a to-do list) is summed up from its titles.
  const byTitles = !shelves(profile).broad
  const all = showItems(show, deps.tasks())
  const done = all.filter((t) => isClearedFromWork(t)).length
  const fresh = byTitles ? newestFirst(items.filter((t) => !isClearedFromWork(t))).map((t) => itemTitle(t)) : []
  const evidence = byTitles ? recurringWords(fresh, 10).map((w) => `${w.word} (${w.n}): ${w.titles.map((t) => `"${clip(t, 40)}"`).join(", ")}`) : profileLines(profile, 10)
  let said: string | null = null
  let ran = ""
  if (deps.model && profile.count && (!byTitles || fresh.length)) {
    try {
      said = byTitles ? await modelTitleSummary(question, show.title, fresh, deps.model.call) : await modelSummary(question, show.title, profile, deps.model.call)
      ran = said ? short(deps.model.model) : `${short(deps.model.model)} failed`
    } catch {
      ran = `${short(deps.model.model)} failed`
    }
  }
  const text = said ?? (byTitles ? titleSummary(show.title, fresh, done) : codeSummary(show.title, profile))
  const route = [byTitles ? "LIST · summary · code" : "LIST · about · code", ran, `${((Date.now() - t0) / 1000).toFixed(1)}s`].filter(Boolean).join(" · ")
  return { text, route, evidence, show }
}
