/**
 * lib/lists-helper/membership.ts — What "on this list" means to the Lists BIMBY, All Items lists included
 *
 * A plain list holds the items whose `lists` carry its id. An **All Items** list fills itself: a folder's
 * (`__all-items__{folderId}`) holds every item on that folder's lists (nested ones too) plus the folder's
 * uncategorized pool; Home's (`__all-items__root`) holds every item not cleared from work. Every tool reads
 * membership through `isOn` / `membersOf`, so an All Items list works like any other: counts, duplicates,
 * collect-from, add-to, retype. `lib/folder-all-items.ts` is the source of the rule; this only applies it to a `World`.
 *
 * Writing to an All Items list: a folder's takes the item into its pool (the Quick Add "folder: all: item"
 * shape); Home's needs no membership at all, since every item is already on it.
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { FOLDER_ALL_PREFIX, GLOBAL_ALL_ITEMS_LIST_ID, folderListCategoryIdsDeep, isFolderAllItemsCategoryId } from "@/lib/folder-all-items"
import type { Folder, List, Task } from "@/lib/types"
import type { World } from "./types"

export const isAllItemsId = (id: string | undefined): boolean => !!id && isFolderAllItemsCategoryId(id)
export const isHomeAllId = (id: string | undefined): boolean => id === GLOBAL_ALL_ITEMS_LIST_ID

/** The folder an All Items id belongs to, or undefined for Home's and plain lists. */
export function allItemsFolder(w: World, id: string): Folder | undefined {
  if (!isAllItemsId(id) || isHomeAllId(id)) return undefined
  const folderId = id.slice(FOLDER_ALL_PREFIX.length)
  return (w.folders ?? []).find((f) => f.id === folderId)
}

/** "Books · All Items", "Home · All Items", or the list's own name. Every All Items list is named "All Items", so the folder tells them apart. */
export function listLabel(w: World, id: string): string {
  if (isHomeAllId(id)) return "Home · All Items"
  if (isAllItemsId(id)) {
    const folder = allItemsFolder(w, id)
    return folder ? `${folder.name} · All Items` : "All Items"
  }
  return w.lists.find((l) => l.id === id)?.name ?? id
}

/** A test for "on this list" that does the folder lookup once, for filtering many items. */
export function onTest(w: World, listId: string): (t: Task) => boolean {
  if (isHomeAllId(listId)) return (t) => !isClearedFromWork(t)
  if (isAllItemsId(listId)) {
    const folder = allItemsFolder(w, listId)
    const ids = new Set([listId, ...(folder ? folderListCategoryIdsDeep(folder, w.lists) : [])])
    return (t) => !isClearedFromWork(t) && (t.lists ?? []).some((id) => ids.has(id))
  }
  return (t) => (t.lists ?? []).includes(listId)
}

/** Memoized `onTest` per world and list, for set algebra that asks one item about many lists. */
export function onFn(w: World): (t: { lists?: string[] }, listId: string) => boolean {
  const tests = new Map<string, (t: Task) => boolean>()
  return (t, listId) => {
    let test = tests.get(listId)
    if (!test) tests.set(listId, (test = onTest(w, listId)))
    return test(t as Task)
  }
}

export function isOn(w: World, t: Task, listId: string): boolean {
  return onTest(w, listId)(t)
}

export function membersOf(w: World, listId: string, rows: Task[] = w.tasks): Task[] {
  const test = onTest(w, listId)
  return rows.filter(test)
}

/** The ids to put on a new item, or add to an item, so it is on this list. Home's All Items needs none. */
export function joinIds(listId: string): string[] {
  return isHomeAllId(listId) ? [] : [listId]
}

/** Every All Items list in the world, labeled, for pickers and name lookups. */
export function allItemsLists(w: World): List[] {
  return w.lists.filter((l) => isAllItemsId(l.id) && (isHomeAllId(l.id) || !!allItemsFolder(w, l.id)))
}

/** Lists a person can pick or name: plain lists and All Items lists. Smart (`__na-…`) lists stay out. */
export function pickableLists(w: World): { id: string; name: string }[] {
  return w.lists
    .filter((l) => !l.id.startsWith("__") || allItemsLists(w).some((a) => a.id === l.id))
    .map((l) => ({ id: l.id, name: listLabel(w, l.id) }))
}

const ALL_OF = /^(?:the\s+)?all(?:\s+items?)?(?:\s+list)?\s+(?:of|in|for|from)\s+(?:the\s+|my\s+)?(.+?)(?:\s+folder)?$/i
const OF_ALL = /^(?:the\s+|my\s+)?(.+?)(?:\s+folder)?(?:'s)?(?:\s*[:·\-–—]\s*|\s+)all(?:\s+items?)?(?:\s+list)?$/i

/**
 * "all items in Books", "Books all items", "Books: all", "Home all items", "all items" → the All Items list id.
 * A bare "all items" is Home's. The folder must match by name; null when the words are not this shape or no folder fits.
 */
export function allItemsIdFor(w: World, words: string): string | null {
  const q = words.trim().replace(/^["“']|["”']$/g, "")
  if (/^(?:the\s+)?(?:all\s+items?|home\s*(?:[:·\-–—]\s*)?all(?:\s+items?)?|everything)(?:\s+list)?$/i.test(q)) return GLOBAL_ALL_ITEMS_LIST_ID
  const m = ALL_OF.exec(q) ?? OF_ALL.exec(q)
  const name = m?.[1]?.trim().toLowerCase()
  if (!name) return null
  if (name === "home") return GLOBAL_ALL_ITEMS_LIST_ID
  const folders = w.folders ?? []
  const hit = folders.find((f) => f.name.trim().toLowerCase() === name) ?? (folders.filter((f) => f.name.trim().toLowerCase().startsWith(name)).length === 1 ? folders.find((f) => f.name.trim().toLowerCase().startsWith(name)) : undefined)
  return hit ? `${FOLDER_ALL_PREFIX}${hit.id}` : null
}
