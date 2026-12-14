/**
 * lib/item-show-bimby/run.ts — Open one vault item from BIM chat
 *
 * Lane `item-show`. Code only. Finds the item by the name the line says (and a type when one is named),
 * replies with that item on a list card, and carries `openItemId` so the chat opens the item popup.
 */

import { itemTitle } from "@/lib/item-utils"
import { withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useTaskStore } from "@/lib/task-store"
import type { ListShow } from "@/lib/list-show-bimby/run"
import { isOperation } from "@/lib/operations"
import type { BimGo } from "@/lib/bim-go"
import type { ItemTypeDefinition, Task } from "@/lib/types"
import { notedItem } from "./attrs"
import { readItemAsk, type ItemAsk } from "./read"

export interface ItemShowReply {
  text: string
  route: string
  /** The item card. None on a miss: an empty card with To Do keys said the item was a to-do. */
  show?: ListShow
  openItemId?: string
  /** A page key, for "open the brain2 operations page": Operations with that operation open. */
  go?: BimGo[]
}

export interface ItemShowDeps {
  tasks: () => readonly Task[]
  types: () => readonly ItemTypeDefinition[]
  /** The item BIM last opened or named, for "pull it up". */
  last?: () => string | null
}

function liveTasks(): Task[] {
  return withoutSecrets(useTaskStore.getState().tasks, secretsShown("chat"))
}

const storeDeps: ItemShowDeps = {
  tasks: liveTasks,
  types: () => useItemTypeStore.getState().types,
  last: notedItem,
}

/** "pull it up", "open it again", "show me that one": the item BIM just named. 2026-12-02: this was logged as a line. */
const OPEN_IT =
  /^(?:(?:ok(?:ay)?|yes|yeah|please|can you|could you)[,\s]+)*(?:pull|bring|open|show)(?:\s+me)?\s+(?:it|that|this|that one|this one|the item)(?:\s+(?:back\s+)?up)?(?:\s+(?:again|please|for me|now))*\s*[.!?]*$/i

export function asksOpenIt(text: string): boolean {
  return OPEN_IT.test(text.trim())
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Lowercase words, plural "s" dropped. "Cybernetics (attribute demo)" → cybernetic, attribute, demo. */
function words(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
}

/** Every word of the name is a word of the title, in any order: "cybernetics demo" finds "Cybernetics (attribute demo)". */
function allWordsIn(title: string, name: string): boolean {
  const want = words(name)
  if (!want.length) return false
  const have = new Set(words(title))
  return want.every((w) => have.has(w))
}

function typeLabel(typeId: string, types: readonly ItemTypeDefinition[]): string {
  const t = types.find((row) => row.id === typeId)
  return t?.itemLabel ?? t?.name ?? typeId.replace(/-/g, " ")
}

/** Letters and digits only: "Sea-Glass merch" and "Seaglass Merch" are both "seaglassmerch". */
const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "")

/** Edit distance, stopped early past `max`. */
function editsWithin(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let low = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      low = Math.min(low, row[j]!)
    }
    if (low > max) return false
    prev = row
  }
  return prev[b.length]! <= max
}

/** A slip of a letter or two: one edit from 5 letters, two from 10. Short names never guess. */
function nearMiss(title: string, name: string): boolean {
  const a = compact(title)
  const b = compact(name)
  if (b.length < 5) return false
  return editsWithin(a, b, b.length >= 10 ? 2 : 1)
}

/** A misspelling scores 10 (35 with the type), under every real match (40 and up), so the reply can say it guessed. */
const isNear = (score: number) => score < 40

function scoreItem(task: Task, name: string, typeId: string | undefined): number {
  const title = itemTitle(task)
  if (!title) return 0
  let n = 0
  // 2026-12-09: "Sea-Glass merch" missed "Seaglass Merch". Spacing, case and dashes no longer count.
  if (same(title, name) || (compact(name).length >= 3 && compact(title) === compact(name))) n += 100
  else if (title.toLowerCase().startsWith(name.toLowerCase()) && name.length >= 3) n += 70
  else if (compact(name).length >= 4 && compact(title).startsWith(compact(name))) n += 60
  else if (new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`, "i").test(title)) n += 50
  else if (allWordsIn(title, name)) n += 40
  else if (nearMiss(title, name)) n += 10
  else return 0
  if (typeId && task.type === typeId) n += 25
  return n
}

function findHits(names: string[], typeId: string | undefined, tasks: readonly Task[]): { task: Task; score: number }[] {
  const scored: { task: Task; score: number }[] = []
  for (const task of tasks) {
    let best = 0
    for (const name of names) best = Math.max(best, scoreItem(task, name, typeId))
    if (best) scored.push({ task, score: best })
  }
  scored.sort((a, b) => b.score - a.score)
  if (!scored.length) return []
  const top = scored[0]!.score
  return scored.filter((row) => row.score === top)
}

/** The items whose titles best match a name, by the same scoring as "pull up …" (the Notes BIMBY's "attach that to …"). */
export function findItemsNamed(name: string, tasks: readonly Task[]): Task[] {
  return findHits([name], undefined, tasks).map((h) => h.task)
}

/**
 * "open up the brain2 operations page": a page, not an item card. 2026-12-06: "page" was read as part of the
 * name, so the line matched two long notes holding "brain2" and "page" and offered them on a card.
 * Only operations (and computer projects, which Operations shows) are looked at. The reply is one key that opens
 * Operations with that operation's detail view (`opsId` on the key, `goToPage` in `lib/bim-go.ts`).
 */
function askOpsPage(page: boolean | undefined, typeId: string | undefined, names: string[], tasks: readonly Task[]): ItemShowReply | null {
  if (!page) return null
  const ops = tasks.filter((t) => isOperation(t))
  const hits = findHits(names, undefined, ops)
  const name = names[0]!
  if (!hits.length) {
    if (typeId !== "operation") return null
    noteMiss({ names, typeId, must: true, page: true })
    return {
      text: `I don't have an operation called ${name}. If it is under another name, say that name.`,
      route: "ITEM · ops page · miss · code",
      go: [{ page: "operations" }],
    }
  }
  if (typeId !== "operation" && hits[0]!.score < 100) return null
  if (hits.length === 1 && isNear(hits[0]!.score)) {
    const h = hits[0]!.task
    return {
      text: `I don't have “${name}”. The closest is ${itemTitle(h)}; the key opens its page.`,
      route: "ITEM · ops page · near · code",
      go: [{ page: "operations", opsId: h.id, label: `${itemTitle(h)} · Operations ⇱` }],
    }
  }
  const go: BimGo[] = hits.slice(0, 4).map((h) => ({ page: "operations", opsId: h.task.id, label: `${itemTitle(h.task)} · Operations ⇱` }))
  if (hits.length > 1) return { text: `A few operations match “${name}”. Pick one.`, route: "ITEM · ops page · several · code", go }
  return { text: `${itemTitle(hits[0]!.task)} is on Operations. The key opens its page.`, route: "ITEM · ops page · code", go }
}

/** The lane body. Null leaves the line for the next lane. */
export function tryItemShow(text: string, deps: ItemShowDeps = storeDeps): ItemShowReply | null {
  if (asksOpenIt(text)) {
    const id = deps.last?.()
    const item = id ? deps.tasks().find((t) => t.id === id) : undefined
    if (!item) return null
    const title = itemTitle(item)
    return { text: `Opening ${title}.`, route: "ITEM · open it · code", show: { title, itemIds: [item.id] }, openItemId: item.id }
  }
  const ask = readItemAsk(text)
  if (!ask) return null
  return answerAsk(ask, deps)
}

/**
 * The last lookup that found nothing, for the fix that follows it. 2026-12-09: "Pull up the Sea-Glass merch operation."
 * missed, and the next line "*seaglass merch" was taken as a new thing to file ("Where should it go?").
 */
let lastMiss: ItemAsk | null = null
function noteMiss(ask: ItemAsk | null): void {
  lastMiss = ask
}

/** A route this lane gives a lookup that found nothing. */
export const isItemMissRoute = (route: string | undefined) => /^ITEM · (?:fix · )?(?:ops page · )?miss\b/.test(route ?? "")

/** "*seaglass merch", "seaglass merch*", "I meant seaglass merch", "sorry, it's seaglass merch", "try Seaglass Merch". */
const FIX_LEAD =
  /^(?:\*+\s*(?=\S)|(?:(?:no|sorry|oops|whoops|my bad|typo)\b[\s,.:;!-]*)*(?:i\s+meant?|meant|try|(?:(?:it'?s|it\s+is|its)\s+)?(?:called|named|spelled|spelt)|it'?s|it\s+is|its)\b[\s,:]*|(?:no|sorry|oops|whoops|my bad|typo)\b[\s,.:;!-]+)/i

/** The name a fix line gives, and whether it was plainly a fix (a star, "I meant") or only a bare name. */
export function readMissFix(text: string): { name: string; marked: boolean } | null {
  const t = text.trim()
  if (!t || t.length > 80 || /\n/.test(t)) return null
  let name = t
  let marked = false
  const lead = FIX_LEAD.exec(name)
  if (lead) {
    name = name.slice(lead[0].length)
    marked = true
  }
  if (/\S\*+$/.test(name)) {
    name = name.replace(/\*+$/, "")
    marked = true
  }
  name = name
    .replace(/^["“']+|["”']+$/g, "")
    .replace(/[.!?,;:]+$/, "")
    .replace(/^(?:the|my)\s+/i, "")
    .trim()
  if (name.length < 2 || name.split(/\s+/).length > 6) return null
  // A bare line has to read like a name, not a sentence: no question, no pronoun or verb lead.
  if (!marked && /^(?:i|we|you|what|why|how|when|where|who|is|are|do|does|did|can|could|should|ok|okay|yes|no|thanks)\b/i.test(name)) return null
  return { name, marked }
}

/**
 * The fix for a lookup that just missed: the same ask (its type, its page) with the new name. A star or
 * "I meant" always answers, found or not; a bare name answers only when it finds something, so a new line
 * ("bought milk") still goes where it would have. Null when the last BIM turn was not this lane's miss.
 */
export function retryItemMiss(text: string, lastRoute: string | undefined, deps: ItemShowDeps = storeDeps): ItemShowReply | null {
  if (!lastMiss || !isItemMissRoute(lastRoute)) return null
  const fix = readMissFix(text)
  if (!fix) return null
  const prev = lastMiss
  const ask: ItemAsk = { ...prev, names: [fix.name], must: true }
  const reply = answerAsk(ask, deps)
  if (!reply) return null
  if (!fix.marked && isItemMissRoute(reply.route)) {
    noteMiss(prev)
    return null
  }
  return { ...reply, route: reply.route.replace(/^ITEM · /, "ITEM · fix · ") }
}

function answerAsk(ask: ItemAsk, deps: ItemShowDeps): ItemShowReply | null {
  noteMiss(null)
  const tasks = deps.tasks()
  const types = deps.types()
  const opsPage = askOpsPage(ask.page, ask.typeId, ask.names, tasks)
  if (opsPage) return opsPage
  const hits = findHits(ask.names, ask.typeId, tasks)
  const name = ask.names[0]!
  const kind = ask.typeId ? typeLabel(ask.typeId, types) : "item"

  if (!hits.length) {
    if (!ask.must) return null
    noteMiss(ask)
    return {
      text: `I don't have ${ask.typeId ? `${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind} ` : "an item "}called ${name}. If it is under another name, say that name.`,
      route: "ITEM · miss · code",
    }
  }

  if (!ask.must && hits[0]!.score < 100) return null
  const near = isNear(hits[0]!.score)

  if (hits.length > 1) {
    const show: ListShow = { title: name, itemIds: hits.map((h) => h.task.id) }
    return {
      text: `A few match “${name}”. Pick one on the card.`,
      route: "ITEM · several · code",
      show,
    }
  }

  const item = hits[0]!.task
  const title = itemTitle(item)
  const typed = item.type ? typeLabel(item.type, types) : "item"
  const show: ListShow = { title, itemIds: [item.id] }
  // "a item" read wrong (2026-12-02). A plain item says no kind; a typed one takes "a" or "an".
  const said = typed.toLowerCase() === "item" ? "" : `, ${/^[aeiou]/i.test(typed) ? "an" : "a"} ${typed}`
  return {
    // A guess at a misspelling says what it opened instead of the name you typed.
    text: near ? `I don't have “${name}”. Opening the closest, ${title}${said}.` : `Opening ${title}${said}.`,
    route: near ? "ITEM · open · near · code" : "ITEM · open · code",
    show,
    openItemId: item.id,
  }
}
