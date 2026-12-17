/**
 * lib/kitchen-bimby/run.ts — The Kitchen BIMBY: shopping lines, cooking ideas, food out, and reading them back
 *
 * Lane `kitchen`. Code only, so it answers at once with LLM on or off. Every write is one undo step. A shopping
 * line files one item per thing on the list it names (never the whole line as one item). A cooking idea goes on
 * your cooking list with a short title and your words, and any pasted text, whole as its note. "What was I
 * thinking of cooking?" shows every cooking list as one card.
 */

import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { ensureCaptureTarget } from "@/lib/capture-target"
import { isClearedFromWork } from "@/lib/completion-status"
import { getWeekString, taskScheduledInWeek, taskScheduledOnDay } from "@/lib/date-utils"
import { findGroceryList, groceryScore } from "@/lib/ingest/apply-grocery"
import { taskStoreMutators } from "@/lib/ingest/apply-capture"
import { itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { showItems, type ListShow } from "@/lib/list-show-bimby/run"
import { attachLatestUndoHooks, runAsAction } from "@/lib/action-history"
import { matchCatalog } from "@/lib/kitchen-catalog"
import { resolveKitchenFood, useKitchenStore } from "@/lib/kitchen-store"
import { useTaskStore } from "@/lib/task-store"
import { todoPeriodKey, withTodoCommitment } from "@/lib/todo-commitment"
import type { ItemNoteEntry, Task } from "@/lib/types"
import { googleSearches, type Visit } from "@/lib/browser-history"
import { asksMoreThanShown, itemKey, placeName, readKitchen, type CookIdea, type KitchenAsk, type KitchenContext, type ShopItem, type ShopTarget, type When } from "./parse"


/** G1: every write this BIMBY makes names it. */
const SOURCE = { surface: "bim", name: "Kitchen BIMBY" } as const
type NamedList = { id: string; name: string; parentListId?: string }

/** What BIM reads of a Food book recipe card. */
export interface SavedRecipe {
  id?: string
  name: string
  roughText?: string
  servings?: number
  lines?: readonly unknown[]
  sourceUrl?: string
  draft?: boolean
}

export interface KitchenDeps {
  lists: () => NamedList[]
  tasks: () => readonly Task[]
  add: (t: Task) => void
  update: (t: Task) => void
  /** The live grocery list, when there is one. */
  grocery: () => NamedList | null
  /** Find or make a list by name. */
  ensureList: (name: string) => NamedList
  /** Saved recipe cards (the Food book's), by name and rough text. */
  recipes?: () => SavedRecipe[]
  /** Keep a pasted recipe on the Food book. Undo puts the book back. */
  saveRecipe?: (draft: { id?: string; name: string; roughText: string; servings?: number }) => { id: string; name: string } | null
  /** A food the Kitchen knows (a lot in stock, or the catalog), so "out of eggs" is read outside a kitchen chat. */
  isFood?: (name: string) => boolean
  /** Mark every live lot of this food used up. Returns how to put them back, or null when none was in stock. */
  useUp?: (name: string) => { names: string[]; undo: () => void; redo: () => void } | null
}

const storeDeps: KitchenDeps = {
  lists: () => useTaskStore.getState().lists,
  tasks: () => useTaskStore.getState().tasks,
  add: (t) => withItemWriteSource(SOURCE, () => useTaskStore.getState().addTask(t)),
  update: (t) => withItemWriteSource(SOURCE, () => useTaskStore.getState().updateTask(t)),
  grocery: () => findGroceryList(),
  ensureList: (name) => {
    const made = ensureCaptureTarget({ category: name }, taskStoreMutators)
    const id = made.list?.id ?? made.listIds[0]!
    return useTaskStore.getState().lists.find((l) => l.id === id) ?? { id, name }
  },
  recipes: () => useKitchenStore.getState().recipes,
  saveRecipe: (draft) => {
    const before = useKitchenStore.getState().recipes
    const saved = useKitchenStore.getState().saveRecipe({
      ...(draft.id ? { id: draft.id } : {}),
      name: draft.name,
      servings: draft.servings ?? 1,
      lines: [],
      roughText: draft.roughText,
    })
    if (!saved) return null
    const after = useKitchenStore.getState().recipes
    attachLatestUndoHooks({
      onUndo: () => useKitchenStore.setState({ recipes: before }),
      onRedo: () => useKitchenStore.setState({ recipes: after }),
    })
    return { id: saved.id, name: saved.name }
  },
  isFood: (name) => !!matchCatalog(name) || liveLotsNamed(name).length > 0,
  useUp: (name) => {
    const lots = liveLotsNamed(name)
    if (!lots.length) return null
    const kitchen = useKitchenStore.getState()
    const names = [...new Set(lots.map((l) => resolveKitchenFood(l.foodId, kitchen.foods)?.name ?? name))]
    const finish = () => {
      for (const l of lots) useKitchenStore.getState().markFinished(l.id)
    }
    finish()
    return {
      names,
      undo: () => {
        for (const l of lots) useKitchenStore.getState().setStockAmount(l.id, l.amount)
      },
      redo: finish,
    }
  },
}

/** Live Kitchen lots whose food is this name ("eggs" → the Eggs lots). */
function liveLotsNamed(name: string) {
  const kitchen = useKitchenStore.getState()
  const key = itemKey(name)
  const cat = matchCatalog(name)?.id
  return kitchen.stock.filter((l) => !l.finished && l.amount > 0 && (l.foodId === cat || itemKey(resolveKitchenFood(l.foodId, kitchen.foods)?.name ?? "") === key))
}

export interface KitchenReply {
  text: string
  route: string
  kind: "tell" | "todo-today"
  undoLabel?: string
  show?: ListShow
  choices?: { label: string; text: string }[]
}

const pad = (n: number) => String(n).padStart(2, "0")
const words = (s: string) => itemKey(s).split(" ").filter(Boolean)
const sameName = (a: string, b: string) => itemKey(a) === itemKey(b)
/** Every word that matters in `note` is already in one of the item's notes. */
function saidBefore(t: Task, note: string): boolean {
  const want = words(note).filter((w) => w.length > 3)
  return want.length > 0 && (t.noteLog ?? []).some((n) => { const have = new Set(words(n.text)); return want.every((w) => have.has(w)) })
}
/** "Scallops" is the idea "Brown butter scallops" again: every word of the new title is in the old one. */
const sameDish = (old: string, said: string) => {
  const have = new Set(words(old))
  const want = words(said)
  return want.length > 0 && want.length < have.size && want.every((w) => have.has(w))
}

function noteEntry(text: string, now: Date): ItemNoteEntry {
  return {
    id: `kb_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    text,
  }
}

function sizes(tasks: readonly Task[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of tasks) for (const id of t.lists ?? []) m.set(id, (m.get(id) ?? 0) + 1)
  return m
}

function openOn(listIds: string[], tasks: readonly Task[]): Task[] {
  const ids = new Set(listIds)
  return tasks.filter((t) => !isClearedFromWork(t) && !!itemTitle(t) && (t.lists ?? []).some((l) => ids.has(l)))
}

/** The list a store's words name ("japanese grocery store" → "stuff to get at japanese grocery store"), most items first. */
export function findStoreList(store: string, lists: NamedList[], tasks: readonly Task[]): NamedList | null {
  const want = words(store).filter((w) => w !== "store" || words(store).length === 1)
  if (!want.length) return null
  const n = sizes(tasks)
  const hits = lists.filter((l) => {
    const has = words(l.name)
    return want.every((w) => has.includes(w))
  })
  return hits.sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0))[0] ?? null
}

/** The order-online list: the one named as you said it, else any "order … online" list with the most items. */
export function findOnlineList(header: string, lists: NamedList[], tasks: readonly Task[]): NamedList | null {
  const exact = lists.find((l) => sameName(l.name, header))
  if (exact) return exact
  const n = sizes(tasks)
  const hits = lists.filter((l) => {
    const has = words(l.name)
    return has.includes("order") && has.includes("online")
  })
  return hits.sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0))[0] ?? null
}

/** Every list that holds cooking ideas: cooking, cook, want to cook, recipes, meal ideas. Not Tidy's Kitchen or a grocery list. */
export function cookLists(lists: NamedList[]): NamedList[] {
  return lists.filter((l) => {
    if (l.parentListId?.includes("module-tidy") || groceryScore(l.name) > 0) return false
    const w = words(l.name)
    return w.some((x) => /^(?:cook|cooking|recipe|recipes)$/.test(x)) || (w.includes("meal") && (w.includes("idea") || w.includes("prep")))
  })
}

/**
 * "my cooking ideas", "the recipes list": every cooking list as one show, the one the recall card draws. Null when
 * the words name anything besides cooking ideas, so "summarize the cooking chat" is not taken.
 */
export function cookShow(words: string, lists: NamedList[]): { title: string; listIds: string[] } | null {
  const w = words.toLowerCase().split(/[^a-z]+/).filter(Boolean)
  if (!w.some((x) => /^(?:cook|cooking|recipes?)$/.test(x))) return null
  if (w.some((x) => !/^(?:my|the|a|all|of|cook|cooking|recipes?|meals?|prep|ideas?|lists?|things?|stuff|i|want|to|wanted|was|thinking|ive|got|have)$/.test(x))) return null
  const found = cookLists(lists)
  return found.length ? { title: "Cooking ideas", listIds: found.map((l) => l.id) } : null
}

/** Where a cooking line goes: the list named as you said it, else "cooking", else a new "Cooking". */
function cookTarget(header: string, deps: KitchenDeps): NamedList {
  const lists = deps.lists()
  return lists.find((l) => sameName(l.name, header)) ?? lists.find((l) => sameName(l.name, "cooking")) ?? deps.ensureList("Cooking")
}

/** Where kitchen cleaning lives: Tidy's Kitchen, else a list named for cleaning the kitchen, else a new "Kitchen cleaning". */
function cleanTarget(deps: KitchenDeps): NamedList {
  const lists = deps.lists()
  return (
    lists.find((l) => !!l.parentListId?.includes("module-tidy") && sameName(l.name, "kitchen")) ??
    lists.find((l) => /\bkitchen\b/i.test(l.name) && /\b(?:clean|cleaning|tidy|organi[sz]e)\b/i.test(l.name)) ??
    deps.ensureList("Kitchen cleaning")
  )
}

/** How a list is named in a reply: Tidy's lists by their room ("Tidy's Kitchen"). */
const listLabel = (l: NamedList) => (l.parentListId?.includes("module-tidy") ? `Tidy's ${l.name}` : l.name)

/** Words too common to tie two notes together. */
const PLAIN = new Set(["that", "this", "what", "with", "want", "need", "also", "make", "have", "idea", "cooking", "cook", "kitchen", "stuff", "thing", "well", "just", "like", "start", "really", "some", "from", "into", "when", "then", "they", "them", "your", "mine", "little", "super", "time", "know", "should", "would", "could", "about", "more", "here", "there"])
const rare = (s: string) => new Set(words(s).filter((w) => w.length > 3 && !PLAIN.has(w)))

/**
 * An open item you wrote before that shares three or more rare words with this idea ("sharpie", "label", "deli"):
 * on 2026-12-01 the deli-cup labeling station had been said on 2026-10-23, inside a chicken stock line.
 */
function relatedOpen(idea: CookIdea, pool: readonly Task[], skip: Set<string>): Task | null {
  const want = rare(`${idea.title} ${idea.note}`)
  let best: { t: Task; n: number } | null = null
  for (const t of pool) {
    if (skip.has(t.id)) continue
    const have = rare([itemTitle(t), t.description ?? "", ...(t.noteLog ?? []).map((n) => n.text)].join(" "))
    let n = 0
    for (const w of want) if (have.has(w)) n++
    if (n >= 3 && (!best || n > best.n)) best = { t, n }
  }
  return best?.t ?? null
}

const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")} …` : s)
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const dayName = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`

function shopTarget(target: ShopTarget, deps: KitchenDeps): NamedList {
  const lists = deps.lists()
  const tasks = deps.tasks()
  if (target.kind === "grocery") return deps.grocery() ?? deps.ensureList("Grocery list")
  if (target.kind === "online") return findOnlineList(target.header, lists, tasks) ?? deps.ensureList("Order online")
  // A list you have that names the purpose ("Painting supplies", "Wanted for painting"), else "Wanted for <purpose>",
  // which the Wants BIMBY pools with every other wanted list.
  if (target.kind === "wanted") return findStoreList(target.purpose, lists, tasks) ?? deps.ensureList(`Wanted for ${target.purpose.toLowerCase()}`)
  return findStoreList(target.store, lists, tasks) ?? deps.ensureList(placeName(target.store).replace(/\b(Grocery|Store|Market)\b/g, (w) => w.toLowerCase()))
}

function itemTask(title: string, listId: string, now: Date, when?: When, urgent = false): Task {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (when?.offset ?? 0))
  // `createScheduledTodoTask` stamps the day's midnight; the moment said keeps "newest first" true.
  const base = { ...createScheduledTodoTask({ description: title, period: when?.period ?? "day", date: day, tier: urgent ? "A+" : "A" }), createdAt: now }
  if (!when) {
    delete base.scheduledDate
    return { ...base, title, type: "item", scheduleable: false, lists: [listId] }
  }
  let t: Task = { ...base, title, lists: [listId], hiddenFromTodo: false }
  if (urgent) t = { ...t, urgency: Math.max(t.urgency ?? 0, 5), importance: Math.max(t.importance ?? 0, 5) }
  return withTodoCommitment(t, when.period, todoPeriodKey(when.period, day), { required: urgent, prioritized: !urgent })
}

function fileShop(ask: Extract<KitchenAsk, { kind: "shop" }>, now: Date, deps: KitchenDeps): KitchenReply {
  const label = `BIM: kitchen ${ask.items.map((i) => i.title).join(", ").slice(0, 60)}`
  const added: ShopItem[] = []
  const had: string[] = []
  let list: NamedList = { id: "", name: "" }
  runAsAction(label, () => {
    list = shopTarget(ask.target, deps)
    const open = openOn([list.id], deps.tasks())
    for (const item of ask.items) {
      const old = open.find((t) => sameName(itemTitle(t), item.title))
      if (old) {
        had.push(itemTitle(old))
        // A note that says nothing new ("for sparkling lemonade" on "to make sparkling lemonade") is not added twice.
        if (item.note && !saidBefore(old, item.note)) deps.update({ ...old, noteLog: [...(old.noteLog ?? []), noteEntry(item.note, now)] })
        continue
      }
      const t = itemTask(item.title, list.id, now, undefined, !!item.urgent)
      deps.add(item.note ? { ...t, noteLog: [noteEntry(item.note, now)] } : t)
      added.push(item)
    }
  })
  // "out of olive oil": the Kitchen's olive oil is used up too, in the same undo step.
  const used = ask.used && deps.useUp ? ask.items.map((i) => deps.useUp!(i.title)).filter((u): u is NonNullable<typeof u> => !!u) : []
  if (used.length) attachLatestUndoHooks({ onUndo: () => used.forEach((u) => u.undo()), onRedo: () => used.forEach((u) => u.redo()) })
  const lines: string[] = []
  const shown = (i: ShopItem) => (i.urgent ? `${i.title} (ASAP)` : i.title)
  if (added.length) lines.push(`Added ${added.length} to ${list.name}: ${added.map(shown).join(", ")}.`)
  if (had.length) lines.push(`Already on ${list.name}: ${had.join(", ")}.`)
  if (used.length) lines.push(`Marked used up in the Kitchen: ${used.flatMap((u) => u.names).join(", ")}.`)
  const noted = added.filter((i) => i.note)
  if (noted.length) lines.push("", ...noted.map((i) => `${i.title}: ${i.note}`))
  if (added.length) lines.push("", "Send undo to reverse it.")
  const where = ask.target.kind === "store" ? "store" : ask.target.kind
  return {
    text: lines.join("\n"),
    route: `KITCHEN · ${where} · ${added.length} item${added.length === 1 ? "" : "s"} · code`,
    kind: "tell",
    ...(added.length || used.length ? { undoLabel: label } : {}),
    show: { title: list.name, listIds: [list.id] },
  }
}

function fileCook(ask: Extract<KitchenAsk, { kind: "cook" }>, now: Date, deps: KitchenDeps): KitchenReply {
  const label = `BIM: cooking ${ask.ideas.map((i) => i.title).join(", ").slice(0, 60)}`
  const kept: { idea: CookIdea; amended: boolean; into?: string; related?: Task }[] = []
  let list: NamedList = { id: "", name: "" }
  let clean: NamedList | null = null
  runAsAction(label, () => {
    list = cookTarget(ask.header, deps)
    clean = ask.clean ? cleanTarget(deps) : null
    const homes = clean ? [list.id, clean.id] : [list.id]
    const open = openOn(cookLists(deps.lists()).map((l) => l.id).concat(list.id), deps.tasks())
    const pool = openOn(cookLists(deps.lists()).map((l) => l.id).concat(homes), deps.tasks())
    for (const idea of ask.ideas) {
      const old = open.find((t) => sameName(itemTitle(t), idea.title)) ?? open.find((t) => sameDish(itemTitle(t), idea.title))
      if (old) {
        deps.update({ ...old, lists: [...new Set([...(old.lists ?? []), ...homes])], noteLog: [...(old.noteLog ?? []), noteEntry(idea.note, now)] })
        kept.push({ idea, amended: true, into: itemTitle(old) })
        continue
      }
      const related = relatedOpen(idea, pool, new Set())
      const t: Task = { ...itemTask(idea.title, list.id, now, idea.when, idea.urgent), lists: homes, noteLog: [noteEntry(idea.note, now)] }
      deps.add(related ? { ...t, links: [...(t.links ?? []), { id: `kb_rel_${now.getTime().toString(36)}`, relation: "related", targetId: related.id }] } : t)
      kept.push({ idea, amended: false, ...(related ? { related } : {}) })
    }
  })
  const n = kept.length
  const where = [list, ...(clean ? [clean] : [])].map(listLabel).join(" and ")
  const lines = [`${n === 1 ? "Kept a cooking idea" : `Kept ${n} cooking ideas`} on ${where}:`]
  if (sameName(list.name, ask.header) && /\bidea\b/i.test(list.name)) lines[0] = `Added to ${where}:`
  for (const { idea, amended, into } of kept) {
    const extra = [amended ? (into && !sameName(into, idea.title) ? `added to “${into}”` : "already there, your words added") : "", idea.when ? `on To Do ${idea.when.label}` : "", idea.urgent ? "ASAP" : ""].filter(Boolean)
    lines.push(`• ${idea.title}${extra.length ? ` (${extra.join(", ")})` : ""}`)
  }
  for (const { related } of kept) {
    if (!related) continue
    const at = new Date(related.createdAt ?? 0)
    lines.push("", `You said this before${at.getTime() > 0 ? ` on ${dayName(at)}` : ""}: “${short(itemTitle(related))}”. The two are linked.`)
  }
  lines.push("", `Your words are kept whole as ${n === 1 ? "its note" : "a note on each"}. Send undo to reverse it.`)
  return {
    text: lines.join("\n"),
    route: `KITCHEN · cooking · ${n} idea${n === 1 ? "" : "s"}${clean ? " · kitchen cleaning" : ""} · code`,
    kind: kept.some((k) => k.idea.when) ? "todo-today" : "tell",
    undoLabel: label,
    show: { title: list.name, listIds: [list.id] },
  }
}

function fileOut(ask: Extract<KitchenAsk, { kind: "out" }>, now: Date, deps: KitchenDeps): KitchenReply {
  const place = placeName(ask.place)
  const title = `Go to ${place}${ask.what ? ` for ${ask.what}` : ""}`
  const label = `BIM: ${title}`
  let list: NamedList = { id: "", name: "" }
  runAsAction(label, () => {
    const lists = deps.lists()
    list = lists.find((l) => /\b(?:places to eat|restaurants?|food places|food out|eat out)\b/i.test(l.name)) ?? deps.ensureList("Places to eat")
    deps.add({ ...itemTask(title, list.id, now, ask.when), noteLog: [noteEntry(ask.note, now)] })
  })
  const when = ask.when ? ` and on To Do ${ask.when.label}` : ""
  return {
    text: `Added “${title}” to ${list.name}${when}. What to order is kept whole as its note.\n\nSend undo to reverse it.`,
    route: `KITCHEN · out${ask.when ? ` · ${ask.when.label}` : ""} · code`,
    kind: ask.when ? "todo-today" : "tell",
    undoLabel: label,
  }
}

function newestTitles(tasks: Task[], n: number): string[] {
  const at = (t: Task) => new Date(t.createdAt ?? 0).getTime() || 0
  return [...tasks].sort((a, b) => at(b) - at(a)).slice(0, n).map((t) => itemTitle(t))
}

function recallCook(deps: KitchenDeps): KitchenReply {
  const lists = cookLists(deps.lists())
  if (!lists.length) return { text: "You have no cooking list yet. Say “cooking: <idea>” and I will start one.", route: "KITCHEN · recall · code", kind: "tell" }
  const ids = lists.map((l) => l.id)
  const idSet = new Set(ids)
  const rows = deps.tasks().filter((t) => !!itemTitle(t) && (t.lists ?? []).some((l) => idSet.has(l)))
  const open = rows.filter((t) => !isClearedFromWork(t))
  const done = rows.length - open.length
  const names = [...new Set(lists.map((l) => l.name.trim()))]
  const where = names.join(", ")
  const titles = newestTitles(open, open.length)
  const lines: string[] = []
  if (open.length) {
    lines.push(`${open.length} cooking idea${open.length === 1 ? "" : "s"} still open, from ${where}.`, "", ...titles.map((t) => `• ${t}`))
  } else lines.push(`Nothing open on ${where}.`)
  if (done) lines.push("", `${done} more ${done === 1 ? "is" : "are"} done, on the card.`)
  return { text: lines.join("\n"), route: `KITCHEN · recall · ${open.length} · code`, kind: "tell", show: { title: "Cooking ideas", listIds: ids } }
}

function recallStore(store: string, deps: KitchenDeps): KitchenReply | null {
  const online = /\bonline\b/i.test(store)
  const list = online ? findOnlineList(store, deps.lists(), deps.tasks()) : findStoreList(store, deps.lists(), deps.tasks())
  if (!list) return null
  const open = openOn([list.id], deps.tasks())
  return {
    text: open.length ? `${list.name}: ${open.map((t) => itemTitle(t)).join(", ")}.` : `${list.name} has nothing open.`,
    route: "KITCHEN · recall · store · code",
    kind: "tell",
    show: { title: list.name, listIds: [list.id] },
  }
}

/** Cooking ideas on To Do today or this week: what the shop is likely for. */
function cookingThisWeek(now: Date, deps: KitchenDeps): Task[] {
  const week = getWeekString(now)
  return openOn(cookLists(deps.lists()).map((l) => l.id), deps.tasks()).filter((t) => taskScheduledOnDay(t, now) || taskScheduledInWeek(t, week))
}

/** "If I went to the store right now, what should I get?": the grocery list, and what is planned to cook this week. */
function recallGrocery(now: Date, deps: KitchenDeps): KitchenReply {
  const list = deps.grocery()
  const cooking = cookingThisWeek(now, deps).map((t) => itemTitle(t))
  const cookLine = cooking.length ? `\nCooking this week: ${cooking.join(", ")}. Get what those need that you are out of.` : ""
  if (!list) {
    return {
      text: `You have no grocery list yet. Say “add to grocery list: …” and I will start one.${cookLine}`,
      route: `KITCHEN · recall · grocery · 0 · ${cooking.length} cooking · code`,
      kind: "tell",
    }
  }
  const open = openOn([list.id], deps.tasks())
  const names = open.map((t) => itemTitle(t))
  return {
    text: (open.length ? `From ${list.name}, ${open.length} thing${open.length === 1 ? "" : "s"}: ${names.join(", ")}.` : `${list.name} has nothing open.`) + cookLine,
    route: `KITCHEN · recall · grocery · ${open.length}${cooking.length ? ` · ${cooking.length} cooking` : ""} · code`,
    kind: "tell",
    show: { title: list.name, listIds: [list.id] },
  }
}

/** A cooking idea kept in the last 15 minutes: what "with hot honey and cashews" adds to. */
function lastIdea(now: Date, deps: KitchenDeps): Task | null {
  const open = openOn(cookLists(deps.lists()).map((l) => l.id), deps.tasks())
  const at = (t: Task) => new Date(t.createdAt ?? 0).getTime() || 0
  // Two ideas kept in the same millisecond: the one later in the store is the newer.
  const fresh = open.map((t, i) => ({ t, i })).filter(({ t }) => now.getTime() - at(t) <= 15 * 60_000 && at(t) <= now.getTime() + 60_000)
  return fresh.sort((a, b) => at(b.t) - at(a.t) || b.i - a.i)[0]?.t ?? null
}

function fileKeptRecipe(ask: Extract<KitchenAsk, { kind: "keep-recipe" }>, deps: KitchenDeps): KitchenReply {
  const name = ask.dish.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
  if (!deps.saveRecipe) {
    return {
      text: `That is a recipe for ${ask.dish}. Paste it as “cooking: ${ask.dish}: …” and I will keep it.`,
      route: "KITCHEN · recipe · paste · code",
      kind: "tell",
    }
  }
  const had = (deps.recipes?.() ?? []).find((r) => r.id && sameName(r.name, name))
  const label = `BIM: recipe ${name.slice(0, 60)}`
  let saved = null as { id: string; name: string } | null
  runAsAction(label, () => {
    saved = deps.saveRecipe!({ ...(had?.id ? { id: had.id } : {}), name, roughText: ask.body, servings: 1 })
  })
  if (!saved) return { text: `I could not keep “${name}”.`, route: "KITCHEN · recipe · paste · code", kind: "tell" }
  return {
    text: had
      ? `Updated “${saved.name}” with the recipe you pasted. It is a recipe card now, not a list of to-dos.\n\nSend undo to reverse it.`
      : `Kept “${saved.name}” as a recipe card, with the recipe you pasted. Open it in Tracking, Food, Recipes.\n\nSend undo to reverse it.`,
    route: "KITCHEN · recipe · card · code",
    kind: "tell",
    undoLabel: label,
  }
}

function addToIdea(more: string, now: Date, deps: KitchenDeps): KitchenReply | null {
  const idea = lastIdea(now, deps)
  if (!idea) return null
  const was = itemTitle(idea)
  const title = `${was} ${more.replace(/^\+\s*/, "with ").replace(/^w\/?\s+/i, "with ")}`
  const label = `BIM: cooking ${title.slice(0, 60)}`
  runAsAction(label, () => deps.update({ ...idea, title, description: title, noteLog: [...(idea.noteLog ?? []), noteEntry(more, now)] }))
  return { text: `Added to “${was}”. It reads “${title}” now.\n\nSend undo to reverse it.`, route: "KITCHEN · cooking · added to idea · code", kind: "tell", undoLabel: label }
}

/** Soups go by many names: "corn chowder" may have been "soup which was 1 can of corn …". */
const KIN: Record<string, string[]> = {
  chowder: ["chowder", "soup", "bisque", "stew"],
  soup: ["soup", "chowder", "bisque", "stew"],
  stew: ["stew", "soup", "chili", "chowder"],
  bisque: ["bisque", "soup", "chowder"],
  chili: ["chili", "stew"],
  curry: ["curry", "stew"],
  pasta: ["pasta", "spaghetti", "noodles"],
}
const sentences = (text: string) => text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=\S)/)

/** The question itself is not a description of making the dish. On 2026-12-01 the 7:13 log of the question was quoted back as the recipe. */
function isHowMadeAsk(text: string): boolean {
  return /\bhow did i make\b/i.test(text) || /\bwhat was the\b.+\brecipe\b/i.test(text) || /\bcheck my google search history\b/i.test(text)
}

export interface RecipeHit {
  at: Date
  text: string
  from: "recipe" | "item" | "log"
  title: string
}

/** Every place you described the dish: recipe cards first, then lists and logs, newest first. */
export function findRecipe(dish: string, deps: KitchenDeps, since?: { now: Date; days: number }): RecipeHit[] {
  const want = words(dish).filter((w) => w !== "recipe")
  if (!want.length) return []
  const kind = want[want.length - 1]!
  const heads = KIN[kind] ?? [kind]
  const rest = want.slice(0, -1)
  const matches = (text: string) => {
    const has = new Set(words(text))
    return heads.some((h) => has.has(h)) && rest.every((w) => has.has(w))
  }
  const hits: RecipeHit[] = []
  for (const r of deps.recipes?.() ?? []) {
    if (matches(`${r.name} ${r.roughText ?? ""}`)) hits.push({ at: new Date(0), text: r.roughText?.trim() || r.name, from: "recipe", title: r.name })
  }
  const seen = new Set<string>()
  for (const t of deps.tasks()) {
    const body = [itemTitle(t), t.description ?? "", ...(t.noteLog ?? []).map((n) => n.text)].join(" \n ")
    if (!matches(body)) continue
    const said = sentences(body.replace(/ \n /g, ". "))
    const aboutDish = (x: string) => !isHowMadeAsk(x) && (matches(x) || (heads.some((h) => words(x).includes(h)) && rest.some((w) => words(x).includes(w))))
    const i = said.findIndex(aboutDish)
    if (i < 0) continue
    // The clause from the dish word on, and an aside right after it ("(turned out really good …)").
    const from = said[i]!
    const head = new RegExp(`\\b(?:${heads.join("|")})s?\\b`, "i").exec(from)
    let clip = head && head.index > 40 ? from.slice(head.index) : from
    if (said[i + 1]?.startsWith("(")) clip += ` ${said[i + 1]}`
    if (seen.has(clip)) continue
    seen.add(clip)
    const at = new Date(t.createdAt ?? 0)
    if (since && Math.abs(since.now.getTime() - at.getTime() - since.days * 86_400_000) > Math.max(5, since.days * 0.6) * 86_400_000) continue
    hits.push({ at, text: clip.trim(), from: t.type === "log" ? "log" : "item", title: itemTitle(t) })
  }
  return hits.sort((a, b) => (a.from === "recipe" ? -1 : b.from === "recipe" ? 1 : b.at.getTime() - a.at.getTime()))
}

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" })
const CLOCK = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" })
const daysAgo = (at: Date, now: Date) => Math.round((now.getTime() - at.getTime()) / 86_400_000)

const dishWords = (dish: string) => words(dish).filter((w) => w !== "recipe" && w.length > 2)

function searchScore(text: string, want: string[]): number {
  const has = new Set(words(text))
  return want.filter((w) => has.has(w)).length
}

/** A search is "a while" ago when it is two weeks back or more. Newer ones stay in the reply as the others. */
const A_WHILE_DAYS = 14

interface RecipeLook {
  since?: number
  whileAgo?: boolean
  history?: boolean
  visits?: readonly Visit[]
}

function aroundThen(at: number, now: Date, days: number): boolean {
  return Math.abs(now.getTime() - at - days * 86_400_000) <= Math.max(5, days * 0.6) * 86_400_000
}

/** The page opened from a search: the next one whose title shares the dish, within 20 minutes, not another search. */
function pageAfter(visits: readonly Visit[], at: number, want: string[]): Visit | null {
  const end = at + 20 * 60_000
  let best: Visit | null = null
  let score = 1
  for (const v of visits) {
    if (v.t < at || v.t > end) continue
    if (/google\./.test(v.host) && v.url.includes("/search?")) continue
    const n = searchScore(`${v.title} ${v.url}`, want)
    if (n > score) {
      score = n
      best = v
    }
  }
  return best
}

function whenSaid(at: number, now: Date): string {
  const d = new Date(at)
  return `${DAY.format(d)}, ${CLOCK.format(d)} (${daysAgo(d, now)} days ago)`
}

/**
 * Google searches that name the dish. "A while ago" leads with one at least two weeks back when there is one.
 * A said week ("a week ago") keeps the same window as a written recipe. Closest is a search that shares two words.
 */
function lookUpSearches(dish: string, now: Date, look: RecipeLook): { lead: { q: string; t: number; page: Visit | null }; others: number; closest: { q: string; t: number } | null } | null {
  const visits = look.visits
  if (!visits?.length) return null
  const want = dishWords(dish)
  if (!want.length) return null
  let found = googleSearches(visits).filter((s) => searchScore(s.q, want) === want.length)
  if (look.since != null) found = found.filter((s) => aroundThen(s.t, now, look.since!))
  const old = found.filter((s) => daysAgo(new Date(s.t), now) >= A_WHILE_DAYS)
  const pool = look.whileAgo && old.length ? old : found
  pool.sort((a, b) => b.t - a.t)
  const lead = pool[0]
  if (lead) return { lead: { q: lead.q, t: lead.t, page: pageAfter(visits, lead.t, want) }, others: found.length - 1, closest: null }
  const close = googleSearches(visits)
    .map((s) => ({ ...s, n: searchScore(s.q, want) }))
    .filter((s) => s.n >= 2)
    .sort((a, b) => b.n - a.n || b.t - a.t)[0]
  return close ? { lead: { q: "", t: 0, page: null }, others: 0, closest: { q: close.q, t: close.t } } : { lead: { q: "", t: 0, page: null }, others: 0, closest: null }
}

function recallRecipe(dish: string, now: Date, deps: KitchenDeps, look: RecipeLook = {}): KitchenReply {
  const hits = findRecipe(dish, deps, look.since != null ? { now, days: look.since } : undefined)
  const top = hits[0]
  const found = look.visits ? lookUpSearches(dish, now, look) : null
  const search = found?.lead.q ? found.lead : null
  const google = search
    ? `\n\nA Google search ${whenSaid(search.t, now)}: “${search.q}”.${search.page ? ` You opened “${search.page.title.replace(/\s+/g, " ").trim()}” (${search.page.host}) right after.` : ""}${found && found.others > 0 ? ` ${found.others} other search${found.others === 1 ? "" : "es"} name it too.` : ""}`
    : ""
  if (!top && search) {
    const kept = search.page ? `${search.q} — ${search.page.title} (${search.page.url})` : search.q
    return {
      text: `Your ${dish}, from a Google search ${whenSaid(search.t, now)}:\n“${search.q}”${search.page ? `\n\nYou opened “${search.page.title.replace(/\s+/g, " ").trim()}” (${search.page.host}) right after.` : ""}${found && found.others > 0 ? `\n\n${found.others} other search${found.others === 1 ? "" : "es"} name it too.` : ""}\n\nNothing in your recipe cards, lists or logs describes making it. The search is the record of how you found it.`,
      route: "KITCHEN · recipe · search · code",
      kind: "tell",
      choices: [{ label: `keep on cooking: ${dish}`, text: `cooking: ${dish}: ${kept}` }],
    }
  }
  if (!top) {
    const asked = look.history
    const empty = asked && look.visits && look.visits.length === 0
    const looked = empty
      ? "No Google search history is saved on this computer (Sources → Browser). "
      : asked && found?.closest
        ? `Nothing in your Google searches is “${dish}”. Closest: “${found.closest.q}” on ${whenSaid(found.closest.t, now)}. `
        : asked && look.visits?.length
          ? `Nothing in your Google searches names ${dish}. `
          : ""
    const around = look.since != null || look.whileAgo
    return {
      text: around
        ? `${looked}Nothing about ${dish} from around then in your recipes, lists or logs either. If you wrote it somewhere else, paste it here as “cooking: ${dish}: …” and I will keep it.`
        : `${looked}I found no ${dish} recipe in your recipe cards, lists or logs.${asked ? "" : " When did you make it? I will look around that day."}`,
      route: "KITCHEN · recipe · none · code",
      kind: "tell",
    }
  }
  const when = top.from === "recipe" ? "your recipe card" : `what you wrote ${DAY.format(top.at)}, ${CLOCK.format(top.at)} (${daysAgo(top.at, now)} days ago)`
  const lead = look.since != null ? `That fits. ` : ""
  const named = top.from !== "recipe" && !words(top.text).includes(words(dish).at(-1)!) ? ` You called it ${words(top.text).find((w) => (KIN[words(dish).at(-1)!] ?? []).includes(w)) ?? "something else"} then.` : ""
  const more = hits.length > 1 ? `\n\n${hits.length - 1} more mention${hits.length === 2 ? "" : "s"}: ${hits.slice(1, 4).map((h) => `${DAY.format(h.at)}: “${h.text.slice(0, 80)}${h.text.length > 80 ? "…" : ""}”`).join("; ")}.` : ""
  const card = top.from === "recipe" ? "" : "\n\nThere is no recipe card for it yet."
  return {
    text: `${lead}Your ${dish}, from ${when}:\n“${top.text}”${named}${card}${more}${google}`,
    route: `KITCHEN · recipe · ${top.from} · code`,
    kind: "tell",
    ...(top.from === "recipe" ? {} : { choices: [{ label: `keep on cooking: ${dish}`, text: `cooking: ${dish}: ${top.text}` }] }),
  }
}

/**
 * A card is complete when it is saved (not a draft) and holds the recipe: ingredient lines, or written steps of 40
 * characters or more. A name alone, or a link alone, is not.
 */
export function recipeComplete(r: SavedRecipe): boolean {
  return !r.draft && ((r.lines?.length ?? 0) > 0 || (r.roughText?.trim().length ?? 0) >= 40)
}

function recipeLabel(r: SavedRecipe): string {
  const bits = [(r.lines?.length ?? 0) > 0 ? `${r.lines!.length} ingredient${r.lines!.length === 1 ? "" : "s"}` : "", r.servings && r.servings > 1 ? `serves ${r.servings}` : ""].filter(Boolean)
  return `${r.name.trim()}${bits.length ? ` (${bits.join(", ")})` : ""}`
}

/** A written recipe kept as an item: a long note, or one that reads like amounts and steps. */
function writtenRecipe(t: Task): boolean {
  const body = [t.description ?? "", ...(t.noteLog ?? []).map((n) => n.text)].join("\n")
  return body.length >= 160 || (/\b\d+(?:\/\d+)?\s*(?:cups?|tbsp|tsp|g|grams?|oz|lbs?|cans?|cloves?)\b/i.test(body) && body.length >= 60)
}

/**
 * "list all the complete recipes I have saved": the Food book's cards, complete ones by name, then how many are
 * drafts or names only, then recipes written out on a recipe list. On 2026-12-01 this line was logged as a note.
 */
function recallRecipes(complete: boolean, deps: KitchenDeps): KitchenReply {
  const cards = [...(deps.recipes?.() ?? [])].filter((r) => r.name?.trim()).sort((a, b) => a.name.localeCompare(b.name))
  const done = cards.filter(recipeComplete)
  const partial = cards.filter((r) => !recipeComplete(r))
  const recipeLists = cookLists(deps.lists()).filter((l) => words(l.name).some((w) => /^recipe/.test(w)))
  const written = openOn(recipeLists.map((l) => l.id), deps.tasks()).filter(writtenRecipe)
  const lines: string[] = []
  if (done.length) lines.push(`${done.length} complete recipe${done.length === 1 ? "" : "s"} on your Food book:`, ...done.map((r) => `• ${recipeLabel(r)}`))
  else lines.push(cards.length ? "No complete recipe cards yet." : "You have no recipe cards saved yet.")
  if (partial.length) {
    const names = partial.slice(0, 8).map((r) => `${r.name.trim()}${r.draft ? " (draft)" : ""}`)
    lines.push("", `${complete ? "Left out" : "Not complete"}, ${partial.length}: ${names.join(", ")}${partial.length > 8 ? ", …" : ""}. They are a name or a link without ingredients or steps.`)
  }
  if (written.length) lines.push("", `Written out on ${recipeLists.map((l) => l.name.trim()).join(", ")}: ${written.slice(0, 8).map((t) => itemTitle(t)).join(", ")}${written.length > 8 ? ", …" : ""}.`)
  lines.push("", "Open them in Tracking, Food, Recipes. Ask “what was the <dish> recipe?” for one in full.")
  return {
    text: lines.join("\n"),
    route: `KITCHEN · recipes · ${done.length} complete${partial.length ? ` · ${partial.length} not` : ""} · code`,
    kind: "tell",
    ...(recipeLists.length ? { show: { title: "Recipes", listIds: recipeLists.map((l) => l.id) } } : {}),
  }
}

/**
 * One thing on the grocery list, unless it is already open there (kitchen sync: a thing used up in the Kitchen, a
 * row typed in the Kitchen panel). No undo step of its own.
 */
export function fileGroceryThing(name: string, note: string | undefined, now: Date, deps: KitchenDeps = storeDeps): "added" | "had" | null {
  const title = name.trim()
  if (!title) return null
  const list = deps.grocery() ?? deps.ensureList("Grocery list")
  if (openOn([list.id], deps.tasks()).some((t) => sameName(itemTitle(t), title))) return "had"
  const t = itemTask(title.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), list.id, now)
  deps.add(note ? { ...t, noteLog: [noteEntry(note, now)] } : t)
  return "added"
}

/**
 * "aren't there more?" after a list card. A cooking card that left other cooking lists out is widened to every
 * one. A card that already holds them, or a card that is not about cooking, is answered as complete. Null when
 * the line is not that question, or no card is still on screen.
 */
export function moreThanShown(text: string, show: ListShow | null, deps: KitchenDeps = storeDeps): KitchenReply | null {
  if (!show?.listIds?.length || !asksMoreThanShown(text)) return null
  const cooks = cookLists(deps.lists())
  const cookIds = new Set(cooks.map((l) => l.id))
  const shownIds = new Set(show.listIds)
  if (show.listIds.some((id) => cookIds.has(id))) {
    const idSet = cookIds
    const rows = deps.tasks().filter((t) => !!itemTitle(t) && (t.lists ?? []).some((l) => idSet.has(l)))
    const missed = rows.filter((t) => !(t.lists ?? []).some((l) => shownIds.has(l)))
    if (missed.length) {
      const full = recallCook(deps)
      return { ...full, text: `Yes. ${show.title} was only part of it.\n\n${full.text}`, route: full.route.replace(" · code", " · more · code") }
    }
    const open = rows.filter((t) => !isClearedFromWork(t)).length
    const done = rows.length - open
    const where = show.title.trim() || cooks.filter((l) => shownIds.has(l.id)).map((l) => l.name.trim()).join(", ")
    const tail = done ? ` ${done} more ${done === 1 ? "is" : "are"} done, on the card.` : ""
    const said = open ? `No. Those ${open} on ${where} are all the open cooking ideas I can see.${tail}` : `No. Nothing else is open on ${where}.`
    return { text: said, route: "KITCHEN · recall · all · code", kind: "tell", show: { title: "Cooking ideas", listIds: cooks.map((l) => l.id) } }
  }
  const items = showItems(show, deps.tasks())
  const open = items.filter((t) => !isClearedFromWork(t)).length
  const said = items.length === 0 ? `${show.title} is empty.` : `Those ${items.length} are everything on ${show.title}${items.length > open ? `, ${items.length - open} done` : ""}.`
  return { text: said, route: "LIST · all · code", kind: "tell", show }
}

/** The lane body. Null leaves the line for the next lane. */
export function tryKitchen(text: string, now: Date, deps: KitchenDeps = storeDeps, ctx: KitchenContext = {}, visits?: readonly Visit[]): KitchenReply | null {
  const ask = readKitchen(text, deps.isFood ? { isFood: deps.isFood, ...ctx } : ctx)
  if (!ask) return null
  if (ask.kind === "recipe") return recallRecipe(ask.dish, now, deps, { since: ask.since, whileAgo: ask.whileAgo, history: ask.history, visits })
  if (ask.kind === "keep-recipe") return fileKeptRecipe(ask, deps)
  if (ask.kind === "cook-more") return addToIdea(ask.more, now, deps)
  if (ask.kind === "shop") return fileShop(ask, now, deps)
  if (ask.kind === "cook") return fileCook(ask, now, deps)
  if (ask.kind === "out") return fileOut(ask, now, deps)
  if (ask.about === "cook") return recallCook(deps)
  if (ask.about === "grocery") return recallGrocery(now, deps)
  if (ask.about === "recipes") return recallRecipes(ask.complete, deps)
  return recallStore(ask.store, deps)
}
