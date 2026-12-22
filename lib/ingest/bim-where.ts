/**
 * lib/ingest/bim-where.ts — The Where BIMBY: a bare thing with no home, so BIM asks where it goes
 *
 * "2 color tights", "Shelby birthday gift necklace", "Portable scanner", "Birth of tragedy": a short noun phrase
 * with no verb and no "I". In the labelled lines these split between the shopping list, a named list and a plain
 * log, so no rule can guess them, and every one was filed as "Logged: …" (a silent drop). Now the last lane asks
 * once: "Where should “2 color tights” go?", with a key for each list it could be, shopping, log it and never mind.
 * A typed answer ("gift ideas", "shopping", "the books one") works the same as a key.
 *
 * The answer is kept (`bimchat-where-v1`, archive kind `where-verdict`): the same words again are filed where you
 * said, with no question, and the lists you pick come first among the keys next time.
 */

import { archive } from "@/lib/bim-flow/archive"
import { fileableLists, fileListAdd } from "@/lib/list-add-bimby/run"
import { matchListName, nameTokens, type NamedList } from "@/lib/list-add-bimby/parse"
import { useTaskStore } from "@/lib/task-store"
import { looksLikeQuestion } from "@/lib/bim-flow/chat-router"
import { routable } from "./bim-switchboard"
import { looksLikeVerb } from "./parse-message"
import { savedLogKeywordPhrases } from "@/lib/log-keywords-store"
import { BIM_CHAT_SOURCE, type BimChoice, type BimLine, bimChoices, bimLine, bimReplyText, executorSend } from "./bim-chat-line"
import { mem } from "./bim-chat-memory"
import { notePhoneWrite } from "./phone-undo"

/** Where a bare thing went: a list you have, the shopping list, today's To Do, or the plain log. */
export type WhereTo = { to: "list"; listId: string; listName: string } | { to: "shop"; listId?: string; listName: string } | { to: "todo" } | { to: "log" }

export interface WhereVerdict {
  text: string
  where: WhereTo
  at: string
}

const KEY = "bimchat-where-v1"
const CAP = 300

/** Words that make a line about you or a moment, not a thing: those are logs or plans, and other lanes read them. */
const NOT_A_THING =
  /\b(i|im|i'm|i’m|ive|i've|me|my|mine|we|us|our|you|u|ur|he|she|they|him|her|them|now|rn|today|tonight|tomorrow|yesterday|earlier|later|just|still|again|already|finally|home|back|since|until|till|done|leaving|woke|was|were|is|are|am|been|had|has|have|did|does|do|will|gonna|wanna|gotta|should|could|would)\b/i

/** A short noun phrase, not a sentence said in chat: up to six words, none about you or the moment. */
export function readsAsThing(title: string): boolean {
  return title.trim().split(/\s+/).length <= 6 && !NOT_A_THING.test(title) && !/^(?:reminder|lol|ok|yeah|not)\b|["“]/i.test(title.trim())
}

/** Verbs that make a line a sentence ("the garlic confit smells amazing") or a command ("scrap that"). */
const SAYS_SOMETHING =
  /\b(smells?|looks?|feels?|tastes?|sounds?|seems?|works?|sucks|rocks|hurts?|got|get|went|go|goes|made|make|ate|eat|took|take|saw|see|said|says|came|come|gave|give|put|let|keep|kept|need|want|love|hate|like|liked|loved|think|thought|know|knew|scrap|scratch|undo|delete|remove|add|stop|start|cancel|tell|ask|show|open|close|try|tried|bought|buy|ordered|order|found|lost|broke|left|leave|spent|slept|call|text)\b/i

/** A count of something had again ("2nd energy drink of the day", "another coffee"): an intake or a log, not a thing. */
const AGAIN = /\b(\d+(st|nd|rd|th)|another|second|third|of the day)\b/i

/** A story going on ("Also bleeding", "Thus spent …"), not a thing named on its own. */
const GOING_ON = /^(also|alsoo|so|oh|and|but|then|thus|ok|okay|lol|plus)\b/i

/** Words ending in "ed" that are things, not past verbs. */
const ED_NOUNS = new Set(["speed", "breed", "steed", "tweed", "sacred", "naked", "wicked", "bed", "seed", "weed", "feed", "shed", "red"])

/**
 * True when the line is a bare thing: 2 to 7 words, no verb, no "I", no moment, no question, one line, no sentence.
 * One word is left to the other lanes ("coffee", "shower" are logs); a longer line says enough to be read.
 */
export function bareThing(text: string, now = new Date()): boolean {
  const t = text.trim().replace(/[.!^~]+$/, "")
  if (!routable(t, false, now)) return false
  const words = t.split(/\s+/)
  if (words.length < 2 || words.length > 7 || t.length > 70) return false
  if (/[.!?;:]\s/.test(t) || /\?/.test(t) || /\d{1,2}:\d{2}/.test(t) || /https?:/i.test(t)) return false
  if (looksLikeQuestion(t) || GOING_ON.test(t) || NOT_A_THING.test(t) || SAYS_SOMETHING.test(t) || /\b(that|this|it|these|those)$/i.test(t)) return false
  if (AGAIN.test(t)) return false
  // Your own log keywords ("energy drink", "yerb") are logs you named: the executor files those.
  const said = ` ${t.toLowerCase()} `
  if (savedLogKeywordPhrases().some((p) => p.length > 2 && said.includes(` ${p.toLowerCase()} `))) return false
  const lower = words.map((w) => w.toLowerCase().replace(/[^a-z'’]/g, ""))
  // "showered after the walk": a past verb. "Cooking eggs": an activity. Neither is a thing to put somewhere.
  if (lower.some((w) => w.length >= 5 && w.endsWith("ed") && !ED_NOUNS.has(w))) return false
  if (lower[0]!.length >= 5 && lower[0]!.endsWith("ing")) return false
  return true
}

/** Lists that are for things to get: Wants, Wishlist, Needed, ISO, a shopping or to-buy list. Never groceries; "Books I want to own" is a list of books. */
const SHOP_NAME = /^(?:my |the )?(?:wants?|wish ?list|wishes|needed|needs|iso|to buy|things to buy|purchases|orders)(?: list)?$|\b(?:shopping|wish ?list|to buy)\b/i

const norm = (text: string) => text.trim().toLowerCase().replace(/[?.!^~\s]+$/, "").replace(/\s+/g, " ")

export function loadWhere(): WhereVerdict[] {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) ?? "[]") as WhereVerdict[]
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

/** Keeps one answer, newest first. A later answer for the same words replaces the earlier one. */
export function recordWhere(v: WhereVerdict): WhereVerdict[] {
  const next = [v, ...loadWhere().filter((x) => norm(x.text) !== norm(v.text))].slice(0, CAP)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {}
  archive("where-verdict", v)
  return next
}

/** Where you already said these exact words go, if you did. */
export function rememberedWhere(text: string, verdicts = loadWhere()): WhereTo | null {
  const key = norm(text)
  return key ? verdicts.find((v) => norm(v.text) === key)?.where ?? null : null
}

function listSizes(): Map<string, number> {
  const sizes = new Map<string, number>()
  for (const t of useTaskStore.getState().tasks) for (const id of t.lists ?? []) sizes.set(id, (sizes.get(id) ?? 0) + 1)
  return sizes
}

function liveLists(): NamedList[] {
  return fileableLists(useTaskStore.getState().lists)
}

/** Your biggest shopping-like list, or null when you have none (then `get:` makes the "needed" list). */
export function shopList(lists: NamedList[], sizes: Map<string, number>): NamedList | null {
  const shop = lists.filter((l) => SHOP_NAME.test(l.name) && !/grocer/i.test(l.name))
  return shop.sort((a, b) => (sizes.get(b.id) ?? 0) - (sizes.get(a.id) ?? 0))[0] ?? null
}

/**
 * Up to three lists the thing could go on, best first. A list wins a point for each word it shares with the line
 * ("gift" → Gift ideas), and two for each time you put a thing that shares a word with this one there, plus one
 * for each time you picked it at all. Shopping lists are left out: they have their own key.
 */
export function likelyLists(text: string, lists: NamedList[], verdicts: WhereVerdict[], sizes: Map<string, number>, max = 3): NamedList[] {
  const words = new Set(nameTokens(text).filter((w) => w.length > 2))
  const score = new Map<string, number>()
  const add = (id: string, n: number) => score.set(id, (score.get(id) ?? 0) + n)
  for (const l of lists) {
    if (SHOP_NAME.test(l.name)) continue
    const shared = nameTokens(l.name).filter((w) => words.has(w)).length
    if (shared) add(l.id, 3 * shared)
  }
  for (const v of verdicts) {
    if (v.where.to !== "list") continue
    const id = v.where.listId
    if (!lists.some((l) => l.id === id)) continue
    const alike = nameTokens(v.text).some((w) => words.has(w))
    add(id, alike ? 2 : 1)
  }
  return lists
    .filter((l) => (score.get(l.id) ?? 0) > 0)
    .sort((a, b) => score.get(b.id)! - score.get(a.id)! || (sizes.get(b.id) ?? 0) - (sizes.get(a.id) ?? 0))
    .slice(0, max)
}

/** The keys under the question: the likely lists, shopping, to do, log it, never mind. Each sends its own words. */
export function whereKeys(likely: NamedList[], shop: NamedList | null): BimChoice[] {
  const shopName = shop ? shop.name : "shopping"
  return [...likely.map((l) => l.name), shopName, "to do", "log it", "never mind"].map((k) => ({ label: k, text: k }))
}

const quote = (s: string) => `“${s.replace(/\s+/g, " ").trim()}”`

/**
 * The question, or null when the line is not a bare thing. Sets `mem.ask` so the next line (a key, or typed words)
 * answers it. Nothing is filed until then.
 */
export function askWhere(said: string, now: Date): BimLine | null {
  if (!bareThing(said, now)) return null
  const lists = liveLists()
  const sizes = listSizes()
  const verdicts = loadWhere()
  const shop = shopList(lists, sizes)
  const likely = likelyLists(said, lists, verdicts, sizes)
  const question = `Where should ${quote(said)} go?`
  mem.ask = { kind: "where", question, thing: said }
  const choices = whereKeys(likely, shop)
  return bimLine(`${question} I can't tell if it is a thing to get, one for a list, a to-do, or a note. Tap one or type a list name. Nothing filed yet.`, {
    status: "needs_clarify",
    route: "WHERE · asked · code",
    choices,
  })
}

/** Reads your answer as a place, or null when it names none. */
export function readWhere(answer: string, lists: NamedList[], sizes: Map<string, number>): WhereTo | null {
  if (/^(on |to )?(a |my |the )?(to ?-?do|todo)( list| today)?$/i.test(answer.trim().replace(/[.!]+$/, ""))) return { to: "todo" }
  const a = answer
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, "")
    .replace(/^(it'?s|its|it’s|that'?s|thats|put it|add it|file it|it goes|goes|on|to|in|onto|into|under)\s+/g, "")
    .replace(/^(on|to|in|onto|into|under)\s+/, "")
    .replace(/^(the|my|a)\s+/, "")
    .replace(/\s+(list|one)$/, "")
    .trim()
  if (!a) return null
  if (/^(just\s+)?(log|log it|a log|note|a note|journal|log that)$/.test(a)) return { to: "log" }
  if (/^(task|today)$/.test(a)) return { to: "todo" }
  if (/^(shop|shopping|buy|to buy|want|wants|i want it|need|needed|need it|wishlist|wish ?list|get it|to get)$/.test(a)) {
    const shop = shopList(lists, sizes)
    return shop ? { to: "shop", listId: shop.id, listName: shop.name } : { to: "shop", listName: "needed" }
  }
  const hit = matchListName(a, lists, { hedged: true, sizes })
  if (!hit) return null
  const id = hit.ids[0]!
  if (SHOP_NAME.test(hit.name) && !/grocer/i.test(hit.name)) return { to: "shop", listId: id, listName: hit.name }
  return { to: "list", listId: id, listName: hit.name }
}

/** File the thing where it goes and say so. Every write is one undo step. */
export async function fileWhere(thing: string, where: WhereTo, now: Date, again = false): Promise<BimLine> {
  const like = again ? " (where you put it last time)" : ""
  if (where.to === "log") {
    const r = await executorSend(`log: ${thing}`, now)
    const choices = bimChoices(r)
    return bimLine(`${bimReplyText(r)}${like}`, { status: r.status, kind: r.kind, route: `WHERE · log${again ? " · remembered" : ""} · code`, ...(choices.length ? { choices } : {}) })
  }
  if (where.to === "todo") {
    const r = await executorSend(`todo today: ${thing}`, now)
    return bimLine(`${bimReplyText(r)}${like}`, { status: r.status, kind: r.kind, route: `WHERE · to do${again ? " · remembered" : ""} · code` })
  }
  if (where.to === "shop" && !where.listId) {
    const r = await executorSend(`get: ${thing}`, now)
    return bimLine(`${bimReplyText(r)}${like}`, { status: r.status, kind: r.kind, route: `WHERE · shopping${again ? " · remembered" : ""} · code` })
  }
  const listId = where.listId!
  const name = where.listName
  const added = fileListAdd(
    { title: thing, detail: "", urgent: false, steps: [], hedged: false, targets: [{ kind: "list", ids: [listId], name, said: name }] },
    now,
    thing,
  )
  notePhoneWrite(BIM_CHAT_SOURCE.channel, BIM_CHAT_SOURCE.chatId, added.undoLabel)
  const head = added.text.split("\n").slice(0, 2).join(" ").replace(/:\s*•\s*/, ": ")
  return bimLine(`${head}${like}. Send undo to reverse it.`, {
    kind: added.kind,
    route: `WHERE · ${where.to === "shop" ? "shopping" : "list"}${again ? " · remembered" : ""} · code`,
  })
}

/**
 * The last lane's question, or the place you already gave for these words. Null leaves the line to the executor.
 */
export async function whereLine(said: string, now: Date, board: { intent?: string; sure?: boolean } | null): Promise<BimLine | null> {
  // Every label that reaches here ends in the executor's "Logged" (build and tell have no lane of their own yet; the
  // 3B router called "Portable scanner" a sure build). Only a sure fix to the last reply is left to that question.
  if (board?.sure && board.intent === "correct") return null
  if (!bareThing(said, now)) return null
  const known = rememberedWhere(said)
  if (known && (known.to !== "list" || liveLists().some((l) => l.id === known.listId))) return fileWhere(said, known, now, true)
  return askWhere(said, now)
}

/** At most this many bare things wait on one question. */
const MAX_WAITING = 8

/** “a”, “a” and “b”, “a”, “b” and “c”. */
export function thingsLabel(things: string[]): string {
  const q = things.map(quote)
  return q.length < 2 ? q.join("") : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`
}

type HeldWhere = { thing: string; question: string; more?: string[] }

/** File every waiting thing where the answer says, one verdict each. Only the last one is named for undo. */
async function fileAll(things: string[], where: WhereTo, now: Date): Promise<BimLine> {
  const lines: BimLine[] = []
  for (const thing of things) {
    recordWhere({ text: thing, where, at: now.toISOString() })
    lines.push(await fileWhere(thing, where, now))
  }
  if (lines.length === 1) return lines[0]!
  const last = lines[lines.length - 1]!
  const text = lines.map((l) => l.text.replace(/\s*Send undo to reverse it\.$/, "")).join("\n")
  const failed = lines.some((l) => l.status === "error")
  return { ...last, text: `${text}${where.to === "list" || (where.to === "shop" && where.listId) ? "\nEach is its own undo step; undo takes back the last one." : ""}`, ...(failed ? { status: "error" } : {}) }
}

/**
 * The line that answers "Where should … go?". Null drops the question and lets the line run as itself.
 * A new bare thing sent under the question joins it: "2 color tights", then "Portable scanner", then "Needed" files both
 * on Needed. Before (2026-12-05), the second thing dropped the question and the first was never filed.
 */
export async function answerWhere(held: HeldWhere, text: string, now: Date): Promise<BimLine | null> {
  const t = text.trim()
  const waiting = [held.thing, ...(held.more ?? [])]
  if (/^(skip|no|nah|nope|not now|pass|nothing|never ?mind|nvm|forget it|cancel)$/i.test(t)) {
    return bimLine("OK. Nothing filed.", { route: "WHERE · dropped · code" })
  }
  const lists = liveLists()
  const sizes = listSizes()
  const where = readWhere(t, lists, sizes)
  if (where) return fileAll(waiting, where, now)
  const shop = shopList(lists, sizes)
  const keys = () => whereKeys(likelyLists(waiting.join(" "), lists, loadWhere(), sizes), shop)
  if (bareThing(t, now) && waiting.length < MAX_WAITING && !waiting.some((w) => norm(w) === norm(t))) {
    const all = [...waiting, t]
    const question = `Where should ${thingsLabel(all)} go?`
    mem.ask = { kind: "where", question, thing: held.thing, more: all.slice(1) }
    return bimLine(`${question} One answer files ${all.length === 2 ? "both" : `all ${all.length}`}. Nothing filed yet.`, {
      status: "needs_clarify",
      route: "WHERE · asked · code",
      choices: keys(),
    })
  }
  // A new line (a command, a question, a sentence) is not the answer: drop the question and run it.
  // Only a word or two is a list name that missed; "need more phone chargers" or "grocery list: maple syrup" is its own line.
  if (t.split(/\s+/).length > 2 || /[?:]/.test(t) || looksLikeVerb(t, now) || bareThing(t, now)) return null
  mem.ask = { kind: "where", question: held.question, thing: held.thing, ...(held.more?.length ? { more: held.more } : {}) }
  return bimLine(`No list is called ${quote(t)}. Where should ${thingsLabel(waiting)} go? Nothing filed yet.`, {
    status: "needs_clarify",
    route: "WHERE · no such list · code",
    choices: keys(),
  })
}
