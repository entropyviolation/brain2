/**
 * lib/ingest/todo-amend.ts — A to-do is still a to-do, just not today; a price; a named list
 *
 * "need to enroll … ($99/year)" is a to-do with a yearly cost, not something for today unless
 * the line says today. A follow-up ("doesn't need to be today, attach $99/year, add to expenses")
 * amends the open to-do BIM just filed.
 */
import { findAmount, money } from "@/lib/finance-bimby/read"
import { fileableLists } from "@/lib/list-add-bimby/run"
import { matchListName } from "@/lib/list-add-bimby/parse"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { localDayKey } from "@/lib/reviews-store"
import { clearedScheduleFields } from "@/lib/scheduling"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "bim", name: "todo amend filing" } as const

export type PricePeriod = "day" | "week" | "month" | "year"

export interface TodoPrice {
  cents: number
  period: PricePeriod
}

export interface TodoAmend {
  later?: boolean
  price?: TodoPrice
  listSaid?: string
}

const PERIOD: Record<string, PricePeriod> = {
  year: "year",
  years: "year",
  yr: "year",
  yrs: "year",
  month: "month",
  months: "month",
  mo: "month",
  mos: "month",
  week: "week",
  weeks: "week",
  wk: "week",
  wks: "week",
  day: "day",
  days: "day",
}

const AFTER_AMOUNT =
  /^\s*(?:\/|per\s+|a\s+|an\s+|each\s+|every\s+)?(years?|yrs?|months?|mos?|weeks?|wks?|days?)\b/i

const LATER =
  /\b(?:doesn'?t|does not)\s+(?:necessarily\s+)?(?:need to be(?: done)?|have to be(?: done)?)\s+today\b|\bnot necessarily (?:for |due )?today\b|\bno rush\b|\bdon'?t (?:need to|have to) (?:do )?(?:it|that|this) today\b|\bnot pinned to today\b|\bwhenever\b/i

const ADD_LIST =
  /\b(?:add|put|file|stick)\s+(?:(?:that|this|it|them)(?:\s+one)?\s+)?(?:to|on|onto|in)\s+(?:the\s+|my\s+)?["“]?([^"”\n]+?)["”]?(?:\s+list)?\s*[.!]?\s*$/i

const ATTACH_PRICE = /\b(?:attach|add)\s+(?:the\s+|a\s+)?price\b|\bprice of\b/i

export function usdOf(cents: number): number {
  const n = cents / 100
  return Number.isInteger(n) ? n : Math.round(n * 100) / 100
}

export function priceLabel(p: TodoPrice): string {
  return `${money(p.cents)} / ${p.period}`
}

/** A marked amount with /year (or /month, per year, a year) right after it. */
export function readPrice(text: string): TodoPrice | null {
  const amount = findAmount(text)
  if (!amount) return null
  const rest = text.slice(amount.index + amount.length)
  const cad = AFTER_AMOUNT.exec(rest)
  if (!cad) return null
  const period = PERIOD[cad[1]!.toLowerCase()]
  if (!period) return null
  return { cents: amount.cents, period }
}

export function readLater(text: string): boolean {
  return LATER.test(text)
}

/** "add that to expenses list", "add it to “Expenses”". */
export function readAddList(text: string): string | null {
  const m = ADD_LIST.exec(text.trim())
  if (!m) return null
  // "add to christmas list: hummingbird feeder, external harddrive" names items: the list-add lane files them.
  // Why (2026-12-18, live): the whole tail was read as a list name and noted on an unrelated to-do.
  if (/[:,;]/.test(m[1]!)) return null
  const said = m[1]!.replace(/\b(?:the\s+|my\s+)?lists?\b/gi, " ").replace(/["“”]/g, " ").replace(/\s+/g, " ").trim()
  if (!said || /^(?:to do|todo|today|tomorrow)/i.test(said)) return null
  return said
}

const NEW_TODO = /^(?:i\s+)?(?:really\s+|still\s+)?(?:need to|have to|gotta|got to|must)\b/i

/** A follow-up that amends a to-do already filed. Null when the line is a new "need to", or something else. */
export function readTodoAmend(text: string): TodoAmend | null {
  const trimmed = text.replace(/\s+/g, " ").trim()
  if (NEW_TODO.test(trimmed)) return null
  const later = readLater(trimmed)
  const price = readPrice(trimmed) ?? (ATTACH_PRICE.test(trimmed) ? priceFromAttach(trimmed) : null)
  const listSaid = readAddList(trimmed)
  if (!later && !price && !listSaid) return null
  return { ...(later ? { later: true } : {}), ...(price ? { price } : {}), ...(listSaid ? { listSaid } : {}) }
}

function priceFromAttach(text: string): TodoPrice | null {
  const amount = findAmount(text)
  if (!amount) return null
  const rest = text.slice(amount.index + amount.length)
  const cad = AFTER_AMOUNT.exec(rest)
  const period = cad ? PERIOD[cad[1]!.toLowerCase()] : undefined
  return period ? { cents: amount.cents, period } : { cents: amount.cents, period: "year" }
}

function noteOn(task: Task, text: string, now: Date): Task {
  const hh = String(now.getHours()).padStart(2, "0")
  const mm = String(now.getMinutes()).padStart(2, "0")
  const entry = { id: `note-${now.getTime().toString(36)}`, date: localDayKey(now), time: `${hh}:${mm}`, text }
  return { ...task, noteLog: [entry, ...(task.noteLog ?? [])] }
}

/**
 * Unschedule from today, set a yearly (or monthly) price, put it on a named list.
 * The item stays a to-do. One write.
 */
export function applyTodoAmend(task: Task, amend: TodoAmend, said: string, now: Date): { task: Task; lines: string[] } {
  const store = useTaskStore.getState()
  let next: Task = { ...task }
  const lines: string[] = []
  const name = itemTitleOrUntitled(task)

  if (amend.later) {
    next = { ...next, ...clearedScheduleFields(), hiddenFromTodo: false }
    lines.push(`Still a to-do, not pinned to today: ${name}`)
  }
  if (amend.price) {
    next = {
      ...next,
      attributes: { ...(next.attributes ?? {}), price: usdOf(amend.price.cents), pricePeriod: amend.price.period },
    }
    lines.push(priceLabel(amend.price))
  }
  if (amend.listSaid) {
    const lists = fileableLists(store.lists)
    const sizes = new Map<string, number>()
    for (const t of store.tasks) for (const id of t.lists ?? []) sizes.set(id, (sizes.get(id) ?? 0) + 1)
    const hit = matchListName(amend.listSaid, lists, { sizes })
    if (hit) {
      const id = hit.ids[0]!
      next = { ...next, lists: [...new Set([...(next.lists ?? []), id])] }
      lines.push(`On ${hit.name}`)
    } else {
      lines.push(`No list matches “${amend.listSaid}”, so it is not on one by that name. I did not make a new list.`)
    }
  }
  next = noteOn(next, said, now)
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(next))
  if (!lines.length) lines.push(`Noted on ${name}.`)
  else lines.push(`Noted on it: ${said}`)
  return { task: next, lines }
}
