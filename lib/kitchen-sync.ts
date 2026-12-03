/**
 * lib/kitchen-sync.ts — Kitchen, Lists and Tracking say the same thing
 *
 * The grocery list in Lists is the one shopping list. The Kitchen store's stock is the inventory. Tracking's food
 * plates are what was eaten. This sync keeps them in step, whoever made the change (BIM chat, a tick in Lists, the
 * Kitchen panel, a Food log, undo):
 *
 * - A thing ticked on a grocery or store list is put away in the Kitchen (one count, today). Unticking it, or undoing
 *   the tick, takes that count back. The lot is noted on the item as `kitchenLot`, so the reverse is exact.
 * - A thing used up in the Kitchen (finished, or drawn to zero by a plate) goes on the grocery list, unless another
 *   lot of it is left or it is already there.
 * - A plate logged in Tracking from a recipe ticks off the cooking idea of that dish ("Made it"). Removing the plate,
 *   or undoing the Food log, opens the idea again.
 * - A row added to the Kitchen panel's old grocery rows moves onto the grocery list.
 *
 * Writes to Lists run after the store change that caused them (a microtask), never inside it, and never push undo.
 */
"use client"

import { useEffect } from "react"
import { isRestoring, withoutUndo } from "@/lib/action-history"
import { withCompleted } from "@/lib/completion-status"
import { formatLocalDateKey } from "@/lib/date-utils"
import { findGroceryList, groceryScore } from "@/lib/ingest/apply-grocery"
import { itemTitle } from "@/lib/item-utils"
import { registerItemWriteSurface, withItemWriteSource } from "@/lib/item-write-source"
import { matchCatalog } from "@/lib/kitchen-catalog"
import { resolveKitchenFood, useKitchenStore } from "@/lib/kitchen-store"
import type { KitchenPlate, KitchenStock } from "@/lib/kitchen-types"
import { itemKey } from "@/lib/kitchen-bimby/parse"
import { cookLists, fileGroceryThing } from "@/lib/kitchen-bimby/run"
import { startHydratedStoreSync, type HydratedStoreSyncSlot } from "@/lib/start-hydrated-store-sync"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"

/** On a bought item: "<lot id>|<amount>", the lot its tick put away. */
export const KITCHEN_LOT_ATTR = "kitchenLot"
/** On a cooking idea: the plate that ticked it off. */
export const MADE_ON_PLATE_ATTR = "madeOnPlate"

/** Lists whose ticked items are bought food: the grocery list, any grocery or store list. Not order-online. */
export function isFoodBuyList(list: Pick<List, "id" | "name" | "parentListId">, groceryId?: string | null): boolean {
  if (list.id === groceryId) return true
  if (list.parentListId?.includes("module-tidy")) return false
  const n = list.name.toLowerCase()
  if (/\bonline\b/.test(n)) return false
  return groceryScore(n) >= 2 || /\b(?:to (?:get|buy|grab) at|costco|trader joe'?s?|market|grocery store|butcher)\b/.test(n)
}

const lotNote = (t: Task): { lotId: string; amount: number } | null => {
  const raw = t.attributes?.[KITCHEN_LOT_ATTR]
  if (typeof raw !== "string") return null
  const [lotId, n] = raw.split("|")
  const amount = Number(n)
  return lotId && Number.isFinite(amount) && amount > 0 ? { lotId, amount } : null
}

let quiet = 0
/** Run `fn` without the grocery-tick put-away: a receipt already puts away what it ticks, with its own counts. */
export function withoutKitchenSync<T>(fn: () => T): T {
  quiet++
  try {
    return fn()
  } finally {
    quiet--
  }
}

registerItemWriteSurface({ id: "kitchen-sync", label: "kitchen sync" })
const later = (job: () => void) => queueMicrotask(() => withoutUndo(() => withItemWriteSource({ surface: "kitchen-sync" }, job)))

function patchTask(id: string, patch: (t: Task) => Task): void {
  const store = useTaskStore.getState()
  const t = store.tasks.find((row) => row.id === id)
  if (t) store.updateTask(patch(t))
}

function withoutAttr(t: Task, key: string): Task {
  if (!t.attributes || !(key in t.attributes)) return t
  const { [key]: _gone, ...rest } = t.attributes
  return { ...t, attributes: rest }
}

/** Grocery ticks → Kitchen stock. */
export function syncBought(next: readonly Task[], prev: readonly Task[], now = new Date()): void {
  if (quiet > 0 || next === prev) return
  const lists = useTaskStore.getState().lists
  const groceryId = findGroceryList()?.id ?? null
  const food = new Set(lists.filter((l) => isFoodBuyList(l, groceryId)).map((l) => l.id))
  if (!food.size) return
  const before = new Map(prev.map((t) => [t.id, t]))
  const kitchen = useKitchenStore.getState()
  for (const t of next) {
    const was = before.get(t.id)
    if (!was || was.completed === t.completed) continue
    if (!(t.lists ?? []).some((id) => food.has(id))) continue
    if (t.completed) {
      const name = itemTitle(t).replace(/\s*\([^)]*\)\s*$/, "").trim()
      if (!name) continue
      const lot = kitchen.putAway({ name, room: matchCatalog(name)?.room ?? "pantry", amount: 1, unit: "count", boughtOn: formatLocalDateKey(now) })
      if (lot && !isRestoring()) later(() => patchTask(t.id, (row) => ({ ...row, attributes: { ...(row.attributes ?? {}), [KITCHEN_LOT_ATTR]: `${lot.id}|1` } })))
      continue
    }
    // Unticked: give back what the tick put away. Undo brings back the item as it was before, so read the old one.
    const put = lotNote(was) ?? lotNote(t)
    if (!put) continue
    const lot = useKitchenStore.getState().stock.find((row) => row.id === put.lotId)
    if (lot) useKitchenStore.getState().setStockAmount(lot.id, Math.max(0, lot.amount - put.amount))
    if (!isRestoring() && lotNote(t)) later(() => patchTask(t.id, (row) => withoutAttr(row, KITCHEN_LOT_ATTR)))
  }
}

const liveLot = (lot: KitchenStock) => !lot.finished && lot.amount > 0

/** Kitchen stock used up → the grocery list. */
export function syncUsedUp(next: readonly KitchenStock[], prev: readonly KitchenStock[], now = new Date()): string[] {
  if (next === prev || isRestoring()) return []
  const before = new Map(prev.map((lot) => [lot.id, lot]))
  const foods = useKitchenStore.getState().foods
  const out: string[] = []
  for (const lot of next) {
    const was = before.get(lot.id)
    if (!was || !liveLot(was) || liveLot(lot)) continue
    if (next.some((other) => other.foodId === lot.foodId && liveLot(other))) continue
    const name = resolveKitchenFood(lot.foodId, foods)?.name
    if (!name || out.includes(name)) continue
    out.push(name)
  }
  if (out.length) later(() => {
    for (const name of out) fileGroceryThing(name, `Ran out in the Kitchen, ${formatLocalDateKey(now)}`, now)
  })
  return out
}

/** "Brown butter scallops" is made by a plate of the recipe "Brown butter scallops" or "Scallops brown butter pasta". */
function ideaMadeBy(idea: string, dish: string): boolean {
  const a = itemKey(idea).split(" ").filter(Boolean)
  const b = new Set(itemKey(dish).split(" ").filter(Boolean))
  if (!a.length || !b.size) return false
  if (a.length === 1) return b.size === 1 && b.has(a[0]!)
  return a.every((w) => b.has(w))
}

/** Tracking food plates → cooking ideas in Lists. */
export function syncMade(next: readonly KitchenPlate[], prev: readonly KitchenPlate[], now = new Date()): void {
  if (next === prev || isRestoring()) return
  const before = new Map(prev.map((p) => [p.id, p]))
  const after = new Set(next.map((p) => p.id))
  const recipes = useKitchenStore.getState().recipes
  const made: { plateId: string; dish: string }[] = []
  for (const p of next) {
    const was = before.get(p.id)
    if (!p.accepted || !p.recipeId || (was?.accepted && was.recipeId === p.recipeId)) continue
    const dish = recipes.find((r) => r.id === p.recipeId)?.name
    if (dish) made.push({ plateId: p.id, dish })
  }
  const gone = prev.filter((p) => !after.has(p.id)).map((p) => p.id)
  if (!made.length && !gone.length) return
  later(() => {
    const store = useTaskStore.getState()
    const cook = new Set(cookLists(store.lists).map((l) => l.id))
    for (const t of store.tasks) {
      if (!(t.lists ?? []).some((id) => cook.has(id))) continue
      const on = t.attributes?.[MADE_ON_PLATE_ATTR]
      if (t.completed && typeof on === "string" && gone.includes(on)) {
        store.updateTask(withoutAttr({ ...withCompleted(t, false), completed: false, completedDate: undefined }, MADE_ON_PLATE_ATTR))
        continue
      }
      if (t.completed) continue
      const hit = made.find((m) => ideaMadeBy(itemTitle(t), m.dish))
      if (!hit) continue
      store.updateTask({ ...withCompleted(t, true), completed: true, completedDate: now, attributes: { ...(t.attributes ?? {}), [MADE_ON_PLATE_ATTR]: hit.plateId } })
    }
  })
}

/** The Kitchen panel's own grocery rows move onto the grocery list, so there is one list. */
export function moveGroceryRows(now = new Date()): number {
  const rows = useKitchenStore.getState().grocery
  if (!rows.length || isRestoring()) return 0
  for (const row of rows) fileGroceryThing(row.name, undefined, now)
  useKitchenStore.setState({ grocery: [] })
  return rows.length
}

const slot: HydratedStoreSyncSlot = { stopper: null }

export function startKitchenSync(): () => void {
  return startHydratedStoreSync({
    slot,
    persists: [useTaskStore.persist, useKitchenStore.persist],
    onReady: () => {
      const unTasks = useTaskStore.subscribe((state, prev) => {
        if (state.tasks !== prev.tasks) syncBought(state.tasks, prev.tasks)
      })
      const unKitchen = useKitchenStore.subscribe((state, prev) => {
        if (state.stock !== prev.stock) syncUsedUp(state.stock, prev.stock)
        if (state.plates !== prev.plates) syncMade(state.plates, prev.plates)
        if (state.grocery !== prev.grocery && state.grocery.length) later(() => moveGroceryRows())
      })
      later(() => moveGroceryRows())
      return () => {
        unTasks()
        unKitchen()
      }
    },
  })
}

export function useKitchenSync(): void {
  useEffect(() => {
    startKitchenSync()
  }, [])
}
