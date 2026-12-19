/**
 * lib/attribute-log.ts — Dated history for attributes marked `keepLog` (pure)
 *
 * An attribute such as "Satisfaction" or "Ran out" can keep every value it has held. The current value stays in
 * `Task.attributes`; each change through the task store's `updateTask` appends `{ at, value }` to
 * `Task.attributeLog[id]`. The first change also keeps the value it replaces, so nothing set before the log
 * existed is lost. Clearing a value is not logged. Only list attributes (`List.itemAttributes`) are read here:
 * the task store cannot import the item-type store. Bulk writes through `setTasks` do not append.
 */

import type { AttributeLogEntry, AttributeValue, List, Task } from "@/lib/types"

const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.length === 0)
const iso = (d: unknown): string | undefined => {
  if (!d) return undefined
  const t = d instanceof Date ? d : new Date(String(d))
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString()
}

/** Ids of logged attributes on the lists this item is on. */
export function loggedAttributeIds(task: Pick<Task, "lists">, lists: List[]): Set<string> {
  const on = new Set(task.lists ?? [])
  const ids = new Set<string>()
  for (const l of lists) {
    if (!on.has(l.id)) continue
    for (const d of l.itemAttributes ?? []) if (d.keepLog) ids.add(d.id)
  }
  return ids
}

/** `next` with a log entry for every logged attribute whose value changed from `prev`. Same object when none did. */
export function withAttributeLog(prev: Task, next: Task, lists: List[], now: Date): Task {
  const ids = loggedAttributeIds(next, lists)
  if (!ids.size) return next
  let log: Record<string, AttributeLogEntry[]> | undefined
  for (const id of ids) {
    const was = prev.attributes?.[id]
    const value = next.attributes?.[id]
    if (empty(value) || JSON.stringify(was) === JSON.stringify(value)) continue
    log ??= { ...(next.attributeLog ?? prev.attributeLog ?? {}) }
    const rows = [...(log[id] ?? [])]
    if (!rows.length && !empty(was)) rows.push({ at: iso(prev.modifiedAt) ?? iso(prev.createdAt) ?? now.toISOString(), value: was as AttributeValue })
    rows.push({ at: now.toISOString(), value: value as AttributeValue })
    log[id] = rows
  }
  return log ? { ...next, attributeLog: log } : next
}

/** Every dated value an attribute held, oldest first. With no log, the current value dated by its last edit. */
export function attributeHistory(task: Task, id: string): AttributeLogEntry[] {
  const rows = task.attributeLog?.[id]
  if (rows?.length) return rows
  const v = task.attributes?.[id]
  if (empty(v)) return []
  return [{ at: iso(task.modifiedAt) ?? iso(task.createdAt) ?? new Date(0).toISOString(), value: v as AttributeValue }]
}
