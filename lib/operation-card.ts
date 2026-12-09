/**
 * lib/operation-card.ts — the facts an Operations board card shows
 *
 * One reading per operation, from the same sources the workspace Home uses:
 * progress (phases + to-do list, `operationProgressPercent`), hours
 * (`trackedTimeForItems`: time logs plus Tracking blocks), the last day any
 * work landed, the target date, and whether the operation looks neglected.
 * Pure: the board passes the stores in.
 */
import type { List, Task } from "@/lib/types"
import type { TimeEntry } from "@/lib/time-entries"
import { DEFAULT_OPERATION_STAGE, OPERATION_ATTR, getOperationCategories } from "@/lib/operation-types"
import {
  getPhases,
  isArchivedOperation,
  minutesToHours,
  operationProgress,
  type PhaseProgress,
} from "@/lib/operations"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { findOperationTaskList } from "@/lib/operation-lists"
import { trackedTimeForItems } from "@/lib/tracked-time"
import { operationTimeContributors } from "@/lib/operation-links"
import type { TrackScope } from "@/lib/time-tracking-store"

/** Days without any logged work before a live operation reads as neglected. */
export const OPERATION_NEGLECT_DAYS = 14

/**
 * The progress bar: the mean of the phase rollup and the to-do list, skipping a
 * side whose total is zero so an empty list does not drag the other to 0%.
 */
export function operationProgressPercent(phase: Pick<PhaseProgress, "done" | "total">, todoDone: number, todoTotal: number): number {
  const fractions: number[] = []
  if (phase.total > 0) fractions.push(phase.done / phase.total)
  if (todoTotal > 0) fractions.push(todoDone / todoTotal)
  if (fractions.length === 0) return 0
  return Math.round((fractions.reduce((sum, fraction) => sum + fraction, 0) / fractions.length) * 100)
}

export interface OperationCardFacts {
  percent: number
  todoDone: number
  todoTotal: number
  hours: number
  /** `YYYY-MM-DD` of the newest day with logged work, or null when none. */
  lastWorked: string | null
  /** Whole days since `lastWorked` (0 = today), or null when never worked. */
  daysSinceWorked: number | null
  /** `YYYY-MM-DD`, or null when unset. */
  targetDate: string | null
  /** Whole days until the target (negative = overdue), or null when unset. */
  daysToTarget: number | null
  /** Days untouched when a live (planning / active) operation passed the neglect line; otherwise null. */
  neglectedFor: number | null
}

function dayKey(value: unknown): string | null {
  if (typeof value !== "string") return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  return match ? match[1] : null
}

function localDayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number)
  const [ty, tm, td] = to.split("-").map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000)
}

export function operationCardFacts(
  operation: Task,
  allTasks: Task[],
  lists: List[],
  entries: readonly TimeEntry[],
  now: Date = new Date(),
  scopes: readonly TrackScope[] = [],
): OperationCardFacts {
  const today = localDayKey(now)
  // The tree, plus the pens and items named for it (`lib/operation-links.ts`).
  const { contributors } = operationTimeContributors(operation, allTasks, scopes, entries)
  const tracked = trackedTimeForItems(contributors, entries)

  const phase =
    getPhases(operation.id, allTasks).length > 0 ? operationProgress(operation.id, allTasks) : { done: 0, total: 0 }
  const listId = findOperationTaskList(operation, lists)?.id ?? null
  const todos = collectOperationTodoTasks(operation.id, allTasks, listId)
  const todoDone = todos.filter((task) => task.completed).length

  let lastWorked: string | null = null
  const consider = (key: string | null) => {
    if (key && key <= today && (!lastWorked || key > lastWorked)) lastWorked = key
  }
  for (const task of contributors) {
    for (const log of task.timeLogs ?? []) {
      if ((log.durationMinutes ?? 0) > 0) consider(dayKey(log.date))
    }
  }
  for (const entry of tracked.entries) consider(dayKey(entry.date))

  const targetDate = dayKey(operation.attributes?.[OPERATION_ATTR.targetDate])
  const daysSinceWorked = lastWorked ? daysBetween(lastWorked, today) : null

  const live = !isArchivedOperation(operation)
  const createdAt = operation.createdAt ? new Date(operation.createdAt) : null
  const created = createdAt && !isNaN(createdAt.getTime()) ? localDayKey(createdAt) : null
  const untouched = daysSinceWorked ?? (created ? daysBetween(created, today) : null)
  const neglectedFor = live && untouched !== null && untouched >= OPERATION_NEGLECT_DAYS ? untouched : null

  return {
    percent: operationProgressPercent(phase, todoDone, todos.length),
    todoDone,
    todoTotal: todos.length,
    hours: minutesToHours(tracked.total),
    lastWorked,
    daysSinceWorked,
    targetDate,
    daysToTarget: targetDate ? daysBetween(today, targetDate) : null,
    neglectedFor,
  }
}

/** "today", "yesterday", "3 days ago". */
export function lastWorkedLabel(days: number | null): string {
  if (days === null) return "Never worked"
  if (days <= 0) return "Worked today"
  if (days === 1) return "Worked yesterday"
  return `Worked ${days} days ago`
}

/** "Due today", "Due in 5 days", "3 days overdue". */
export function targetLabel(days: number | null): string | null {
  if (days === null) return null
  if (days === 0) return "Due today"
  if (days === 1) return "Due tomorrow"
  if (days > 1) return `Due in ${days} days`
  return days === -1 ? "1 day overdue" : `${-days} days overdue`
}

/**
 * What an operation's row says in a list's Default display: stage, progress
 * (phases + to-do, no Tracking read, so a long list stays cheap), the target
 * countdown, its categories, and the mission. Pure.
 */
export interface OperationRowFacts {
  stage: string
  /** Null when the operation has no phases and no to-dos yet. */
  percent: number | null
  todoDone: number
  todoTotal: number
  /** "Due in 5 days", "3 days overdue", or null when unset. */
  target: string | null
  overdue: boolean
  categories: string[]
  mission: string
}

export function operationRowFacts(operation: Task, allTasks: Task[], lists: List[], now: Date = new Date()): OperationRowFacts {
  const attrs = operation.attributes ?? {}
  const stage = typeof attrs[OPERATION_ATTR.stage] === "string" && attrs[OPERATION_ATTR.stage] ? String(attrs[OPERATION_ATTR.stage]) : DEFAULT_OPERATION_STAGE
  const phase = getPhases(operation.id, allTasks).length > 0 ? operationProgress(operation.id, allTasks) : { done: 0, total: 0 }
  const listId = findOperationTaskList(operation, lists)?.id ?? null
  const todos = collectOperationTodoTasks(operation.id, allTasks, listId)
  const todoDone = todos.filter((task) => task.completed).length
  const targetDate = dayKey(attrs[OPERATION_ATTR.targetDate])
  const days = targetDate ? daysBetween(localDayKey(now), targetDate) : null
  const live = !isArchivedOperation(operation)
  const mission = typeof attrs[OPERATION_ATTR.mission] === "string" ? String(attrs[OPERATION_ATTR.mission]).trim() : ""
  return {
    stage,
    percent: phase.total > 0 || todos.length > 0 ? operationProgressPercent(phase, todoDone, todos.length) : null,
    todoDone,
    todoTotal: todos.length,
    // A finished operation's date is history, not a countdown.
    target: live ? targetLabel(days) : null,
    overdue: live && days !== null && days < 0,
    categories: getOperationCategories(operation),
    mission,
  }
}
