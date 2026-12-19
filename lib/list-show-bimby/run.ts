/**
 * lib/list-show-bimby/run.ts — The List Show BIMBY: find a list from BIM chat and show what is on it
 *
 * Lane `list-show`. Code only, works with LLM off. The reply carries `listShow`, and the chat draws the list as a
 * card (`components/Bim/list-card.tsx`) that reads the live store. The box on the card selects an item; it does
 * not complete it. A bare `groc` (or `store` / `grocery`) shows the live grocery list as that card.
 */

import { format } from "date-fns"
import { formatLocalMonthKey, getWeekString, parseLocalDate, taskScheduledInMonth, taskScheduledInWeek, taskScheduledOnDay } from "@/lib/date-utils"
import { isClearedFromWork } from "@/lib/completion-status"
import { itemTitle } from "@/lib/item-utils"
import { readBeforeAsk } from "@/lib/before-bimby/parse"
import { withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useTaskStore } from "@/lib/task-store"
import { skipListIdsFor } from "@/lib/bim-flow/vault-search"
import { groceryScore, pickGroceryList } from "@/lib/ingest/apply-grocery"
import type { Task } from "@/lib/types"
import { asksCookIdeas } from "@/lib/kitchen-bimby/parse"
import { parseClockAsk } from "@/lib/clock-math/clock-math"
import { asksToSee, findFolderAll, findList, readPeriod, type ShowPeriod } from "./find"
import { folderAllItemsCategoryId, folderListCategoryIdsDeep } from "@/lib/folder-all-items"
import type { Folder, List } from "@/lib/types"
import { alsoSay, findTopic, readTopicAsk } from "./topic"
import { PEOPLE_I_KNOW_LIST_ID, PEOPLE_I_KNOW_LIST_NAME } from "@/lib/people-i-know"
import { unconfirmedListsNow } from "@/lib/graph-integrity/read"

/** "list everyone I know", "who are all the people I know?", "show me everybody i know", "who do I know?". */
const PEOPLE_ASK =
  /^(?:(?:can\s+you|could\s+you|please|pls)\s+)?(?:(?:list|show(?:\s+me)?|name|give\s+me|who\s+are)\s+(?:all\s+)?(?:of\s+)?(?:everyone|everybody|all\s+the\s+people|the\s+people|people|my\s+people|my\s+friends)\s+(?:that\s+)?i\s+know|who\s+(?:all\s+)?do\s+i\s+know)\b[\s?.!]*$/i

/** How many of `items` sit on one of `listIds` because a machine put them there and you have not confirmed it. */
function unconfirmedOn(items: readonly Task[], listIds: readonly string[], now: Date): number {
  const on = new Set(listIds)
  const unsure = unconfirmedListsNow(items, now)
  return items.filter((t) => (unsure.get(t.id) ?? []).some((id) => on.has(id))).length
}

/** Bare grocery dump (`groc`, `store`, …). `groc milk` still adds. */
const GROC_DUMP = /^(?:groc|grocery|groceries|shop|shopping|store)$/i

/**
 * What a reply shows: lists by id (one name, kept more than once), or a scheduled window. `itemIds` keeps only
 * those items, in that order (the Wants BIMBY's pick across several lists); `listIds[0]` is still where Open goes.
 */
export type ListShow = { title: string; listIds?: string[]; period?: ShowPeriod; itemIds?: string[] }

/** The items a show holds, open first, then done; each group in the order the store keeps them. */
export function showItems(show: ListShow, tasks: readonly Task[]): Task[] {
  let rows: Task[]
  if (show.itemIds) {
    const byId = new Map(tasks.map((t) => [t.id, t]))
    return show.itemIds.map((id) => byId.get(id)).filter((t): t is Task => !!t && !!itemTitle(t))
  }
  if (show.listIds?.length) {
    const ids = new Set(show.listIds)
    rows = tasks.filter((t) => (t.lists ?? []).some((l) => ids.has(l)))
  } else if (show.period) {
    const d = parseLocalDate(show.period.date)
    if (!d) return []
    const key = show.period.kind === "week" ? getWeekString(d) : show.period.kind === "month" ? formatLocalMonthKey(d) : ""
    rows = tasks.filter((t) =>
      show.period!.kind === "day" ? taskScheduledOnDay(t, d) : show.period!.kind === "week" ? taskScheduledInWeek(t, key) : taskScheduledInMonth(t, key),
    )
  } else return []
  rows = rows.filter((t) => itemTitle(t))
  return [...rows.filter((t) => !isClearedFromWork(t)), ...rows.filter((t) => isClearedFromWork(t))]
}

export function periodTitle(p: ShowPeriod): string {
  const d = parseLocalDate(p.date)!
  if (p.kind === "day") return `To Do · ${format(d, "EEE MMM d")}`
  if (p.kind === "week") return `To Do · week of ${format(d, "MMM d")}`
  return `To Do · ${format(d, "MMMM yyyy")}`
}

/** The To Do card for this grain, so a button on the standing list still shows today's items. */
export function todoCardShow(kind: ShowPeriod["kind"], at: Date, label?: string): ListShow {
  const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`
  const period: ShowPeriod = {
    kind,
    date,
    label: label ?? (kind === "week" ? "this week" : kind === "month" ? "this month" : "today"),
  }
  return { title: periodTitle(period), period }
}

/** What the store gives this BIMBY. Bound to the live stores by default; tests pass their own. */
export interface ShowDeps {
  lists: () => { id: string; name: string }[]
  tasks: () => readonly Task[]
  /** Lists folders, for "take me to all items in next actions". Left out, no folder is asked. */
  folders?: () => readonly Folder[]
}

const storeDeps: ShowDeps = {
  lists: () => useTaskStore.getState().lists,
  tasks: () => visibleTasks(),
  folders: () => useTaskStore.getState().folders,
}

/** A folder's All Items as a show: its All Items pool first (where Open goes), then every list in it. */
function folderAllShow(text: string, deps: ShowDeps): { text: string; route: string; show: ListShow } | null {
  const folders = deps.folders?.() ?? []
  const hit = findFolderAll(text, folders)
  const folder = hit ? folders.find((f) => f.id === hit.id) : undefined
  if (!hit || !folder) return null
  const show: ListShow = {
    title: `${hit.name} · All Items`,
    listIds: [folderAllItemsCategoryId(folder.id), ...folderListCategoryIdsDeep(folder, deps.lists() as List[])],
  }
  const items = showItems(show, deps.tasks())
  const open = items.filter((t) => !isClearedFromWork(t)).length
  const said = items.length === 0 ? `${show.title} is empty.` : `${show.title}: ${open} open${items.length > open ? `, ${items.length - open} done` : ""}.`
  return { text: said, route: "LIST · folder · code", show }
}

/** "all items" or "folder" said: the line means a folder's All Items before any list of that name. */
const SAYS_FOLDER_ALL = /\ball[\s-]?items?\b|\bfolder\b/i

export function visibleTasks(): Task[] {
  return withoutSecrets(useTaskStore.getState().tasks, secretsShown("chat"))
}

function saidFor(show: ListShow, tasks: readonly Task[]): string {
  const items = showItems(show, tasks)
  const open = items.filter((t) => !isClearedFromWork(t)).length
  if (items.length === 0) return `${show.title} is empty.`
  return `${show.title}: ${items.length} item${items.length === 1 ? "" : "s"}${items.length > open ? `, ${items.length - open} done` : ""}.`
}

function otherShoppingNote(liveId: string, deps: ShowDeps): string {
  const others = deps
    .lists()
    .filter((list) => list.id !== liveId && groceryScore(list.name) > 0)
    .map((list) => ({ name: list.name, open: deps.tasks().filter((t) => (t.lists ?? []).includes(list.id) && !isClearedFromWork(t)).length }))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (!others.length) return ""
  return `\n\nOther open shopping lists: ${others.map((row) => `${row.name} ${row.open}`).join(", ")}`
}

/** `groc` / `store` / `grocery` with nothing after: the live grocery list as a card, not a numbered dump. */
function tryGrocDump(text: string, deps: ShowDeps): { text: string; route: string; show: ListShow } | null {
  if (!GROC_DUMP.test(text.trim())) return null
  const hit = pickGroceryList(deps.lists())
  if (!hit) {
    return { text: "No grocery list yet. Text groc milk to start Grocery list.", route: "LIST · grocery · code", show: { title: "Grocery list" } }
  }
  const show: ListShow = { title: hit.name, listIds: [hit.id] }
  return { text: `${saidFor(show, deps.tasks())}${otherShoppingNote(hit.id, deps)}`, route: "LIST · grocery · code", show }
}

/** The lane body. Null leaves the line for the next lane. */
export function tryListShow(text: string, now: Date, deps: ShowDeps = storeDeps): { text: string; route: string; show: ListShow } | null {
  const groc = tryGrocDump(text, deps)
  if (groc) return groc
  // "what are my cooking ideas" matches a list named "cooking idea" and would hide every other cooking list.
  // The Kitchen BIMBY shows them all.
  if (asksCookIdeas(text)) return null
  // "What time is it?" and "what day is it?" are the clock's, even when a list is named Time or Day.
  if (parseClockAsk(text, now)) return null
  // "What do I have to do before Carl gets home" is the Before BIMBY's: what you said you must do before that event,
  // and the time left (the lane shadow check, 2026-12-16).
  if (readBeforeAsk(text)) return null
  // "What (else) do I have (left) to do for X?": X as a list, an operation, or the open items named for it.
  const topic = readTopicAsk(text)
  if (topic) {
    const lists = deps.lists()
    const hit = findTopic(topic, lists, deps.tasks(), skipListIdsFor(lists))
    if (hit) {
      const show: ListShow = { title: hit.title, ...(hit.listIds ? { listIds: hit.listIds } : {}), ...(hit.itemIds ? { itemIds: hit.itemIds } : {}) }
      const items = showItems(show, deps.tasks())
      const open = items.filter((t) => !isClearedFromWork(t)).length
      const head =
        hit.kind === "items"
          ? `${hit.title}: ${open} open item${open === 1 ? "" : "s"} named for it.`
          : `${hit.title}${hit.kind === "operation" ? " (operation)" : ""}: ${open} open${items.length > open ? `, ${items.length - open} done` : ""}.`
      const also = alsoSay(hit.also)
      return { text: also ? `${head}\n${also}` : head, route: `LIST · ${hit.kind === "items" ? "named" : hit.kind} · code`, show }
    }
  }
  const period = readPeriod(text, now)
  // "todo today: do laundry" files a to-do; only a line that is all ask ("to do list for next month") is a show.
  const bare = /^(?:my |the )?to[\s-]?dos?(?: list)?(?: for| in)? ?(?:today|tonight|tomorrow|this week|next week|this month|next month|[a-z]+)\??$/i
  if (period && !text.includes(":") && (asksToSee(text) || bare.test(text.trim()))) {
    const show: ListShow = { title: periodTitle(period), period }
    const items = showItems(show, deps.tasks())
    const open = items.filter((t) => !isClearedFromWork(t)).length
    const said = items.length === 0 ? `Nothing is scheduled for ${period.label}.` : `${open} to do for ${period.label}${items.length > open ? `, ${items.length - open} done` : ""}.`
    return { text: said, route: "LIST · period · code", show }
  }
  // "list everyone I know" was Logged (2026-12-05 loop): no list is named "everyone". It means People I Know.
  if (PEOPLE_ASK.test(text.trim())) {
    const people = deps.tasks().filter((t) => t.type === "person" && !isClearedFromWork(t))
    const show: ListShow = { title: PEOPLE_I_KNOW_LIST_NAME, listIds: [PEOPLE_I_KNOW_LIST_ID] }
    const names = people.map((p) => itemTitle(p)).filter(Boolean).sort((a, b) => a.localeCompare(b))
    const said = !names.length
      ? "You have no one in People I Know yet."
      : `${names.length} ${names.length === 1 ? "person" : "people"} in People I Know: ${names.slice(0, 10).join(", ")}${names.length > 10 ? `, and ${names.length - 10} more on the card` : ""}.`
    return { text: said, route: "LIST · people · code", show: { ...show, itemIds: people.map((p) => p.id) } }
  }
  if (!asksToSee(text)) return null
  if (SAYS_FOLDER_ALL.test(text)) {
    const all = folderAllShow(text, deps)
    if (all) return all
  }
  const lists = deps.lists()
  const hit = findList(text, lists, skipListIdsFor(lists))
  if (!hit) return folderAllShow(text, deps)
  const show: ListShow = { title: hit.name, listIds: hit.ids }
  const items = showItems(show, deps.tasks())
  const open = items.filter((t) => !isClearedFromWork(t)).length
  const said = items.length === 0 ? `${hit.name} is empty.` : `${hit.name}: ${items.length} item${items.length === 1 ? "" : "s"}${items.length > open ? `, ${items.length - open} done` : ""}.`
  // Graph integrity G3: entries a BIMBY put here that you have not accepted, edited or kept for a week are said as such.
  const unsure = unconfirmedOn(items, hit.ids, now)
  return { text: unsure ? `${said} ${unsure} placed by a BIMBY and not confirmed yet.` : said, route: "LIST · title · code", show }
}
