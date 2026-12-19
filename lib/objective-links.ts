/**
 * lib/objective-links.ts — Standing objective links
 *
 * An objective can name operations, items, and habits it always serves
 * (`Objective.linkedItemIds`, `Objective.linkedHabitIds`). Every finished task
 * under one of them counts toward that objective without being picked by hand:
 * the completion popup pre-ticks it, and Skip still records it.
 *
 * "Under" is read from what the vault already holds, nothing new:
 * - the item itself (a repeated item keeps its link on every finish),
 * - its `parentTaskId` chain,
 * - `part-of` / `phase-of` / `resource-of` links up (and the matching
 *   `has-*` links down from the parent),
 * - an operation whose To do list (`taskListId`) the task is filed on,
 * - a habit: its standing item and Done rows carry `sourceHabitId`, and a
 *   habit's list link names a list whose finished items check it.
 *
 * Pure. No store reads.
 */
import type { List, Objective, Task, WeeklyTask } from "@/lib/types"
import { OPERATION_ATTR } from "@/lib/operation-types"

// Same strings as `OP_REL` in `lib/operations.ts`; kept here so the goals store does not pull that file in.
const UP_RELATIONS = new Set<string>(["part-of", "phase-of", "resource-of"])
const DOWN_RELATIONS = new Set<string>(["has-part", "has-phase", "has-resource"])

/** Max hops up the tree, so a looped link cannot spin. */
const MAX_DEPTH = 12

export type ObjectiveLinkSource =
  | { kind: "item"; id: string; objectiveId: string }
  | { kind: "habit"; id: string; objectiveId: string }

export interface StandingObjectives {
  /** Objective ids the links add, in objective order. Archived objectives are left out. */
  objectiveIds: string[]
  /** Why each one applies (the linked item or habit), first match per objective. */
  sources: ObjectiveLinkSource[]
}

type TaskLike = Pick<Task, "id" | "parentTaskId" | "links" | "lists" | "attributes">

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

/** The task's own id, then every item above it, nearest first. */
export function itemsAbove(task: TaskLike, allTasks: TaskLike[]): string[] {
  const byId = new Map(allTasks.map((t) => [t.id, t]))
  const parentsOf = new Map<string, string[]>()
  const addParent = (child: string, parent: string) => {
    if (!child || !parent || child === parent) return
    const list = parentsOf.get(child) ?? []
    if (!list.includes(parent)) list.push(parent)
    parentsOf.set(child, list)
  }
  for (const t of allTasks) {
    if (t.parentTaskId) addParent(t.id, t.parentTaskId)
    for (const link of t.links ?? []) {
      if (UP_RELATIONS.has(link.relation)) addParent(t.id, link.targetId)
      else if (DOWN_RELATIONS.has(link.relation)) addParent(link.targetId, t.id)
    }
    const listId = t.attributes?.[OPERATION_ATTR.taskListId]
    if (typeof listId === "string" && listId) {
      for (const other of allTasks) {
        if (other.id !== t.id && other.lists?.includes(listId)) addParent(other.id, t.id)
      }
    }
  }
  if (!byId.has(task.id)) {
    if (task.parentTaskId) addParent(task.id, task.parentTaskId)
    for (const link of task.links ?? []) if (UP_RELATIONS.has(link.relation)) addParent(task.id, link.targetId)
  }

  const out: string[] = [task.id]
  let frontier = [task.id]
  for (let depth = 0; depth < MAX_DEPTH && frontier.length; depth++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const parent of parentsOf.get(id) ?? []) {
        if (out.includes(parent)) continue
        out.push(parent)
        next.push(parent)
      }
    }
    frontier = next
  }
  return out
}

/** Habits a finished task stands for or checks. */
export function habitsForTask(
  task: TaskLike,
  habits: Pick<WeeklyTask, "id" | "listLink">[],
  lists: Pick<List, "id" | "name">[] = [],
): string[] {
  const out: string[] = []
  // Same join as `sourceHabitIdOf` in `lib/habit-list-item.ts` (that file reads stores).
  const raw = task.attributes?.sourceHabitId
  const own = typeof raw === "string" ? raw.trim() : ""
  if (own) out.push(own)
  const names = new Set(
    (task.lists ?? [])
      .map((id) => lists.find((l) => l.id === id)?.name)
      .filter((n): n is string => !!n)
      .map(normalizeName),
  )
  if (names.size) {
    for (const habit of habits) {
      const linked = habit.listLink?.listName
      if (linked && names.has(normalizeName(linked)) && !out.includes(habit.id)) out.push(habit.id)
    }
  }
  return out
}

/** Objectives the standing links add to this task. */
export function standingObjectives(
  task: TaskLike,
  ctx: {
    tasks: TaskLike[]
    objectives: Pick<Objective, "id" | "archived" | "linkedItemIds" | "linkedHabitIds">[]
    habits?: Pick<WeeklyTask, "id" | "listLink">[]
    lists?: Pick<List, "id" | "name">[]
  },
): StandingObjectives {
  const linked = ctx.objectives.filter((o) => !o.archived && (o.linkedItemIds?.length || o.linkedHabitIds?.length))
  if (!linked.length) return { objectiveIds: [], sources: [] }
  const above = itemsAbove(task, ctx.tasks)
  const habitIds = habitsForTask(task, ctx.habits ?? [], ctx.lists ?? [])
  const objectiveIds: string[] = []
  const sources: ObjectiveLinkSource[] = []
  for (const o of linked) {
    const item = above.find((id) => o.linkedItemIds?.includes(id))
    if (item) {
      objectiveIds.push(o.id)
      sources.push({ kind: "item", id: item, objectiveId: o.id })
      continue
    }
    const habit = habitIds.find((id) => o.linkedHabitIds?.includes(id))
    if (habit) {
      objectiveIds.push(o.id)
      sources.push({ kind: "habit", id: habit, objectiveId: o.id })
    }
  }
  return { objectiveIds, sources }
}

/** Own picks first, then standing ones not already there. */
export function withStandingObjectives(own: string[] | undefined, standing: string[]): string[] {
  const out = [...(own ?? [])]
  for (const id of standing) if (!out.includes(id)) out.push(id)
  return out
}

/** Add or remove one standing link. Returns the new id list. */
export function toggleLinkId(ids: string[] | undefined, id: string): string[] {
  const list = ids ?? []
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
}
