/**
 * lib/list-find-bimby/run.ts — The List Find BIMBY: finds the lists that are a kind of list, as cards to open
 *
 * Lane `list-find`. Code only, works with LLM off. "Find and list all of my lists that look like shopping
 * lists" answers with every list of things to get, grouped, each with how many are open. The reply carries
 * `listsFound`; the chat draws one row per list (`components/Bim/lists-found-card.tsx`), and each row opens that
 * list in Lists. Reads only, so no undo.
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { skipListIdsFor } from "@/lib/bim-flow/vault-search"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { visibleTasks } from "@/lib/list-show-bimby/run"
import { SHOPPING_GROUPS, findKindLists, readListFindAsk, type KindListRow, type ShoppingGroup } from "./find"

/** What a reply found: the lists, in groups, in the order shown. The card reads names and counts live. */
export type ListsFound = { title: string; rows: { listId: string; group: ShoppingGroup }[] }

export interface ListFindDeps {
  lists: () => readonly List[]
  tasks: () => readonly Task[]
}

const storeDeps: ListFindDeps = {
  lists: () => useTaskStore.getState().lists,
  tasks: () => visibleTasks(),
}

/** First names of your person items, so "need ada" (a list about a person) is not a shopping list. */
function personNames(tasks: readonly Task[]): Set<string> {
  const out = new Set<string>()
  for (const t of tasks) {
    if ((t as { type?: string }).type !== "person") continue
    const first = itemTitle(t).trim().toLowerCase().split(/\s+/)[0]
    if (first) out.add(first)
  }
  return out
}

/** The reply: how many, then each group with open counts. Two lists with one name ("shopping list", "Shopping List") are two rows. */
function say(rows: readonly KindListRow[]): string {
  if (!rows.length) return "I found no lists that look like shopping, want or need lists."
  const open = rows.reduce((n, r) => n + r.open, 0)
  const head = `${rows.length} list${rows.length === 1 ? "" : "s"} look like shopping, want or need lists, ${open} open thing${open === 1 ? "" : "s"} on them.`
  const parts = SHOPPING_GROUPS.flatMap((g) => {
    const inG = rows.filter((r) => r.group === g)
    if (!inG.length) return []
    const names = inG.slice(0, 8).map((r) => `${r.name} (${r.open})`)
    const more = inG.length > 8 ? `, and ${inG.length - 8} more` : ""
    return [`${g}: ${names.join(", ")}${more}.`]
  })
  const byItems = rows.filter((r) => r.why === "items").length
  const note = byItems ? ` ${byItems} picked by what they hold, not their name.` : ""
  return [head, ...parts].join("\n") + note
}

export interface ListFindReply {
  text: string
  route: string
  found: ListsFound
}

export function tryListFind(text: string, deps: ListFindDeps = storeDeps): ListFindReply | null {
  const ask = readListFindAsk(text)
  if (!ask) return null
  const lists = deps.lists()
  const tasks = deps.tasks()
  const rows = findKindLists(ask.kind, lists, tasks, {
    skip: skipListIdsFor(lists as { id: string; name: string }[]),
    personNames: personNames(tasks),
    isOpen: (t) => !isClearedFromWork(t),
  })
  return {
    text: say(rows),
    route: `LIST · find · ${ask.kind} · code`,
    found: { title: "Shopping and want lists", rows: rows.map((r) => ({ listId: r.listId, group: r.group })) },
  }
}
