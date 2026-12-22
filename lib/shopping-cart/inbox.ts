/**
 * lib/shopping-cart/inbox.ts — File carts from the Chrome extension into lists.
 *
 * `useShoppingCartInbox` (mounted in `app/page.tsx`) calls `ingestShoppingCartInbox`
 * every minute. Each cart in `/api/shopping-cart` is synced into its
 * "{Store} cart" list at once (`planCart`, rule names), then acked; the Cart
 * BIMBY then renames the new rows in the background when a model is there. The ack names
 * the read time, so a newer cart that landed meanwhile stays for the next pull.
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { createListItem, itemTitle } from "@/lib/item-utils"
import { applyListLinksToTask } from "@/lib/list-links"
import { useListsUiStore } from "@/lib/lists-ui-store"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { SHOPPING_TYPE_ID } from "@/lib/catalog-types"
import { CART_ATTR, cartItemId, cartListPreset, findCartList, planCart, shortNameByRules, type CartEnvelope, type CartRow } from "./cart"
import { nameCartRows } from "./names"

export const SHOPPING_CART_KEPT = "brain2-shopping-cart-kept"

function whenTasksHydrated(): Promise<void> {
  const persist = (useTaskStore as unknown as { persist?: { hasHydrated?: () => boolean; onFinishHydration?: (fn: () => void) => () => void } }).persist
  if (!persist?.hasHydrated || persist.hasHydrated() || !persist.onFinishHydration) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = persist.onFinishHydration!(() => {
      stop()
      resolve()
    })
  })
}

/** The cart list for this store, made with the cart preset if there is none. */
export function ensureCartList(store: string, storeKey: string): List {
  const state = useTaskStore.getState()
  const found = findCartList(state.lists, storeKey, store)
  if (found) {
    if (!found.cartStore) {
      // A list the person named "Amazon cart" by hand: adopt it, keep what they set.
      const preset = cartListPreset(store, storeKey)
      const adopted: List = {
        ...found,
        cartStore: storeKey,
        itemTypeId: found.itemTypeId ?? preset.itemTypeId,
        itemTypeIds: found.itemTypeIds ?? preset.itemTypeIds,
        itemAttributes: [...(found.itemAttributes ?? []), ...(preset.itemAttributes ?? []).filter((d) => !(found.itemAttributes ?? []).some((x) => x.id === d.id))],
        defaultView: found.defaultView?.custom ? found.defaultView : preset.defaultView,
      }
      state.updateList(adopted)
      return adopted
    }
    return found
  }
  // Same id on every device, so two Brain2s that see the same cart make one list.
  const list: List = { id: `cart-list-${storeKey}`, createdAt: new Date(), ...cartListPreset(store, storeKey) }
  state.addList(list)
  const ui = useListsUiStore.getState()
  ui.setListDisplay(list.id, "default")
  // Pinned once, when made, so the cart shows on Lists Home. Unpinning sticks.
  ui.pinHomeLists([list.id])
  return list
}

/**
 * Sync one cart into its list, at once, with rule names for new products.
 * Returns the new rows so `renameCartRows` can give them better names.
 */
export async function applyCartEnvelope(env: CartEnvelope): Promise<{ listId: string; added: number; updated: number; fresh: CartRow[] }> {
  await whenTasksHydrated()
  const list = ensureCartList(env.store, env.storeKey)
  const store = useTaskStore.getState()
  const known = new Set(
    store.tasks
      .filter((t) => t.lists?.includes(list.id))
      .map((t) => t.attributes?.[CART_ATTR.productId])
      .filter((x): x is string => typeof x === "string"),
  )
  const fresh = env.items.filter((r) => !known.has(r.productId))
  const changes = planCart(store.tasks, list.id, env, {})
  if (!changes.length) return { listId: list.id, added: 0, updated: 0, fresh }
  const byId = new Map(changes.filter((c) => !c.create).map((c) => [c.id, c]))
  let added = 0
  let updated = 0
  const tasks: Task[] = store.tasks.map((task) => {
    const change = byId.get(task.id)
    if (!change) return task
    updated += 1
    const lists = task.lists?.includes(list.id) ? task.lists : [...(task.lists ?? []), list.id]
    const next: Task = {
      ...task,
      lists,
      attributes: change.attributes,
      ...(change.reopen ? { completed: false, completedDate: undefined } : {}),
    }
    return applyListLinksToTask(next, task, store.lists)
  })
  const taken = new Set(tasks.map((t) => t.id))
  for (const change of changes) {
    if (!change.create || taken.has(change.id)) continue
    taken.add(change.id)
    const item: Task = {
      ...createListItem(change.title ?? "", [list.id]),
      id: change.id,
      type: SHOPPING_TYPE_ID,
      attributes: change.attributes,
    }
    tasks.push(applyListLinksToTask(item, item, store.lists))
    added += 1
  }
  store.setTasks(tasks)
  return { listId: list.id, added, updated, fresh }
}

/**
 * The Cart BIMBY's pass: plain names for rows just made. A row is renamed only
 * while it still has its rule name, so a name the person typed meanwhile stays.
 */
export async function renameCartRows(
  storeKey: string,
  rows: readonly CartRow[],
  model: { call: Parameters<typeof nameCartRows>[1]["call"]; ladder: string[] },
): Promise<number> {
  if (!rows.length || !model.call || !model.ladder.length) return 0
  const { names, by } = await nameCartRows(rows, model)
  if (by !== "model") return 0
  const store = useTaskStore.getState()
  let renamed = 0
  for (const row of rows) {
    const task = store.tasks.find((t) => t.id === cartItemId(storeKey, row.productId))
    const name = names[row.productId]
    if (!task || !name || itemTitle(task) !== shortNameByRules(row.name, row.variant) || name === itemTitle(task)) continue
    store.updateTask({ ...task, title: name, description: name })
    renamed += 1
  }
  return renamed
}

/** Carts waiting at `/api/shopping-cart`. Returns how many were filed. */
export async function ingestShoppingCartInbox(): Promise<number> {
  let files: CartEnvelope[] = []
  try {
    const res = await fetch("/api/shopping-cart")
    if (!res.ok) return 0
    const body = (await res.json()) as { files?: CartEnvelope[] }
    files = Array.isArray(body.files) ? body.files : []
  } catch {
    return 0
  }
  if (!files.length) return 0
  const acks: { id: string; readAt: number }[] = []
  const toName: { storeKey: string; rows: CartRow[] }[] = []
  for (const env of files) {
    if (!env.items?.length) continue
    const { fresh, ...result } = await applyCartEnvelope(env)
    if (env.id) acks.push({ id: env.id, readAt: env.readAt })
    if (fresh.length) toName.push({ storeKey: env.storeKey, rows: fresh })
    window.dispatchEvent(new CustomEvent(SHOPPING_CART_KEPT, { detail: { store: env.store, ...result } }))
  }
  if (acks.length) {
    await fetch("/api/shopping-cart/ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acks }),
    }).catch(() => {})
  }
  if (toName.length) {
    // Naming waits on the local model; the cart is already filed.
    void (async () => {
      const crew = await chatCrew().catch(() => null)
      const model = { call: crew ? ollamaCall(crew.main, undefined, { background: true }) : null, ladder: crew?.pick ?? [] }
      for (const job of toName) await renameCartRows(job.storeKey, job.rows, model).catch(() => 0)
    })()
  }
  return acks.length
}
