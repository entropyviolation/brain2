/**
 * lib/inbox-bimby/apply.ts — Using a suggestion (pure)
 *
 * File: adds the list to the idea and takes it out of the Inbox.
 * Merge: the item the idea matches survives; the Inbox idea is folded into it
 * (`lib/item-merge.ts`, every detail kept). The caller remembers the world first,
 * so Cmd/Ctrl-Z undoes, and passes `discardedIds` to the store as tombstones.
 */

import { applyListsToInboxItems, clarifyInboxItems } from "@/lib/inbox-batch"
import { withCompleted } from "@/lib/completion-status"
import { applyItemMerge, defaultItemMergePlan, type ItemMergePlan } from "@/lib/item-merge"
import type { List, Task } from "@/lib/types"

export function applyFile(tasks: Task[], taskId: string, listId: string): Task[] {
  return clarifyInboxItems(applyListsToInboxItems(tasks, [taskId], [listId]), [taskId])
}

/**
 * The plan that folds `taskId` (and any same-title `copies`) into `targetId`, or null when the
 * idea or the target is gone. Copies already gone are skipped.
 */
export function mergePlan(tasks: readonly Task[], lists: readonly List[], taskId: string, targetId: string, copies: readonly string[] = []): ItemMergePlan | null {
  const idea = tasks.find((t) => t.id === taskId)
  const target = tasks.find((t) => t.id === targetId)
  if (!idea || !target || idea.id === target.id) return null
  const more = copies.filter((id) => id !== taskId && id !== targetId).map((id) => tasks.find((t) => t.id === id)).filter((t): t is Task => !!t)
  return defaultItemMergePlan([target, ...more, idea], [...lists])
}

/**
 * Split: each part becomes its own Inbox idea, with the capture's time, door and pile. The
 * capture itself is kept as the first part, so its notes, links and history stay.
 */
export function applySplit(tasks: Task[], taskId: string, parts: readonly string[], newId: () => string): Task[] {
  const at = tasks.findIndex((t) => t.id === taskId)
  const src = tasks[at]
  const clean = parts.map((p) => p.trim()).filter(Boolean)
  if (!src || clean.length < 2) return tasks
  const first = { ...src, title: clean[0]!, description: clean[0]! }
  const rest = clean.slice(1).map(
    (title): Task => ({
      id: newId(),
      title,
      description: title,
      stage: "inbox",
      completed: false,
      createdAt: src.createdAt,
      lists: [],
      ...(src.monkeyBrain ? { monkeyBrain: true } : {}),
      ...(src.captureOrigin ? { captureOrigin: src.captureOrigin } : {}),
    }) as Task,
  )
  return [...tasks.slice(0, at), first, ...rest, ...tasks.slice(at + 1)]
}

/** Done: a passed reminder is finished and leaves the Inbox. */
export function applyDone(tasks: Task[], taskId: string, now: Date): Task[] {
  return clarifyInboxItems(
    tasks.map((t) => (t.id === taskId ? { ...withCompleted(t, true), completedDate: now } : t)),
    [taskId],
  )
}

export function applyMerge(tasks: Task[], plan: ItemMergePlan): Task[] {
  return applyItemMerge(tasks, plan)
}
