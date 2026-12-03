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
import type { ItemTypeDefinition, Task } from "@/lib/types"
import { readItemAsk } from "./read"

export interface ItemShowReply {
  text: string
  route: string
  show: ListShow
  openItemId?: string
}

export interface ItemShowDeps {
  tasks: () => readonly Task[]
  types: () => readonly ItemTypeDefinition[]
}

function liveTasks(): Task[] {
  return withoutSecrets(useTaskStore.getState().tasks, secretsShown("chat"))
}

const storeDeps: ItemShowDeps = {
  tasks: liveTasks,
  types: () => useItemTypeStore.getState().types,
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function typeLabel(typeId: string, types: readonly ItemTypeDefinition[]): string {
  const t = types.find((row) => row.id === typeId)
  return t?.itemLabel ?? t?.name ?? typeId.replace(/-/g, " ")
}

function scoreItem(task: Task, name: string, typeId: string | undefined): number {
  const title = itemTitle(task)
  if (!title) return 0
  let n = 0
  if (same(title, name)) n += 100
  else if (title.toLowerCase().startsWith(name.toLowerCase()) && name.length >= 3) n += 70
  else if (new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`, "i").test(title)) n += 50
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

/** The lane body. Null leaves the line for the next lane. */
export function tryItemShow(text: string, deps: ItemShowDeps = storeDeps): ItemShowReply | null {
  const ask = readItemAsk(text)
  if (!ask) return null
  const tasks = deps.tasks()
  const types = deps.types()
  const hits = findHits(ask.names, ask.typeId, tasks)
  const name = ask.names[0]!
  const kind = ask.typeId ? typeLabel(ask.typeId, types) : "item"

  if (!hits.length) {
    if (!ask.must) return null
    return {
      text: `I don't have ${ask.typeId ? `a ${kind} ` : "an item "}called ${name}. If it is under another name, say that name.`,
      route: "ITEM · miss · code",
      show: { title: name, itemIds: [] },
    }
  }

  if (!ask.must && hits[0]!.score < 100) return null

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
  return {
    text: `Opening ${title}, a ${typed}.`,
    route: "ITEM · open · code",
    show,
    openItemId: item.id,
  }
}
