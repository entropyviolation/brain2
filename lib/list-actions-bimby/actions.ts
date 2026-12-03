/**
 * lib/list-actions-bimby/actions.ts — What a list button does, and which buttons show today (pure)
 *
 * A list keeps its buttons on `List.selectionActions`. Each button is a label and a few effects run in order on
 * every selected item: complete, reopen, add to a list, leave this list, take off a list, set a field, add a tag,
 * or push one To Do period (tomorrow / next week / next month).
 * `nextTask` writes the non-completion effects onto a copy of an item; completion goes through the completion
 * service so points and stamps stay the same as everywhere else (`press.ts`).
 */

import { pushTaskOnePeriod, withListMembership } from "@/lib/item-utils"
import type { ItemTypeDefinition, List, ListSelectionAction, SelectionEffect, Task } from "@/lib/types"

/** `YYYY-MM-DD` of a local day. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function isExpired(a: Pick<ListSelectionAction, "until">, now: Date): boolean {
  return !!a.until && dayKey(now) > a.until
}

/** The buttons a card shows for these lists today: every live button, one per label, first list first. */
export function liveActions(lists: readonly Pick<List, "selectionActions">[], now: Date): ListSelectionAction[] {
  const seen = new Set<string>()
  const out: ListSelectionAction[] = []
  for (const l of lists) {
    for (const a of l.selectionActions ?? []) {
      const key = a.label.trim().toLowerCase()
      if (isExpired(a, now) || seen.has(key)) continue
      seen.add(key)
      out.push(a)
    }
  }
  return out
}

/** "Dec 25" for a `YYYY-MM-DD`. */
export function shortDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/** One effect in words: "moves to Books I Own". */
export function describeEffect(e: SelectionEffect, lists: readonly Pick<List, "id" | "name">[], home?: string): string {
  const name = (id: string) => lists.find((l) => l.id === id)?.name.trim() ?? "a list that is gone"
  switch (e.kind) {
    case "complete":
      return "marks it done"
    case "reopen":
      return "marks it not done"
    case "add-to-list":
      return `adds it to ${name(e.listId)}`
    case "leave-list":
      return `takes it off ${home ?? "this list"}`
    case "remove-from-list":
      return `takes it off ${name(e.listId)}`
    case "set-attribute":
      return `sets ${e.name ?? e.attributeId} to ${String(e.value)}`
    case "add-tag":
      return `tags it ${e.tag}`
    case "push-period":
      return e.period === "week" ? "pushes it to next week" : e.period === "month" ? "pushes it to next month" : "pushes it to tomorrow"
  }
}

/** A button in words: "adds it to Books I Own and takes it off books i want to own". An add then leave reads as a move. */
export function describeAction(a: Pick<ListSelectionAction, "effects">, lists: readonly Pick<List, "id" | "name">[], home?: string): string {
  const fx = a.effects
  const parts: string[] = []
  for (let i = 0; i < fx.length; i++) {
    const e = fx[i]!
    const next = fx[i + 1]
    if (e.kind === "add-to-list" && next?.kind === "leave-list") {
      parts.push(`moves it to ${lists.find((l) => l.id === e.listId)?.name.trim() ?? "a list that is gone"}${home ? ` (off ${home})` : ""}`)
      i++
      continue
    }
    parts.push(describeEffect(e, lists, home))
  }
  return parts.join(", then ")
}

/** Whether a press marks items done (true), not done (false), or leaves that alone (null). Last one wins. */
export function completionOf(effects: readonly SelectionEffect[]): boolean | null {
  let out: boolean | null = null
  for (const e of effects) if (e.kind === "complete") out = true
  else if (e.kind === "reopen") out = false
  return out
}

/**
 * The item after every non-completion effect. `home` is the list ids "this list" means (the button's list and its
 * same-named twins). Adding to a list applies that list's defaults, the way dropping an item on it does. A push
 * uses the same patch as Home → To Do (`pushTaskOnePeriod`).
 */
export function nextTask(t: Task, effects: readonly SelectionEffect[], home: readonly string[], lists: readonly List[], types: ItemTypeDefinition[] = [], now: Date = new Date()): Task {
  let next: Task = t
  for (const e of effects) {
    const on = next.lists ?? []
    if (e.kind === "add-to-list") {
      if (on.includes(e.listId)) continue
      const list = lists.find((l) => l.id === e.listId)
      next = withListMembership({ ...next, lists: [...on, e.listId] }, list, types) as Task
    } else if (e.kind === "leave-list") {
      if (on.some((id) => home.includes(id))) next = { ...next, lists: on.filter((id) => !home.includes(id)) }
    } else if (e.kind === "remove-from-list") {
      if (on.includes(e.listId)) next = { ...next, lists: on.filter((id) => id !== e.listId) }
    } else if (e.kind === "set-attribute") {
      if (next.attributes?.[e.attributeId] !== e.value) next = { ...next, attributes: { ...(next.attributes ?? {}), [e.attributeId]: e.value } }
    } else if (e.kind === "add-tag") {
      const tags = next.tags ?? []
      if (!tags.some((x) => x.toLowerCase() === e.tag.toLowerCase())) next = { ...next, tags: [...tags, e.tag] }
    } else if (e.kind === "push-period") {
      next = { ...next, ...pushTaskOnePeriod(next, e.period, now) }
    }
  }
  return next
}
