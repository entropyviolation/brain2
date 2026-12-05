/**
 * components/Home/ToDo/todo-utils.ts — Pure To-Do helpers
 *
 * Tier/importance derivation, schedule labelling, `createScheduledTodoTask`
 * (shared with Plan's day sidebar), and the task→TodoItem build + filter/sort
 * pipeline. Pure functions (a `now` is injectable) so they're unit-testable
 * independent of React. See spec §8.4.
 */
import {
  format,
  differenceInDays,
  differenceInWeeks,
  differenceInMonths,
} from "date-fns"
import {
  formatLocalDateKey,
  getWeekString,
  parseWeekString,
  parseLocalDate,
  sameCalendarDay,
  sameWeekKey,
  taskScheduledOnDay,
  taskScheduledInWeek,
  taskScheduledInMonth,
  toLocalCalendarDate,
} from "@/lib/date-utils"
import type { CompletionStatus, PriorityWeights, Task, TaskCompletionReview, Folder, TodoItem } from "@/lib/types"
import { isAvailableNow } from "@/lib/available-tasks"
import { computePriorityScore } from "@/lib/priority"
import { unlockContextFor, urgencyFloorForDue } from "@/lib/unlock-value"
import { effectiveStatus, getTaskCompletionDate, isClearedFromWork, isMissed, isOpen, isPartial } from "@/lib/completion-status"
import { tasksCompletedInPeriod, tasksUndoneForPeriod } from "@/lib/period-ledger"
import {
  isPastFunnelPeriod,
  nextOpenPeriodValue,
  priorityDateOf,
} from "@/lib/scheduling"

export { getTaskCompletionDate }
import { formatLocalMonthKey } from "@/lib/date-utils"
import { effectiveDurationMinutes } from "@/lib/todo-steps"

export type TodoPeriod = "day" | "week" | "month"
export type TodoSortMode = "tier" | "priority" | "name" | "created" | "added" | "pushed" | "duration"
export type TodoSortOrder = "asc" | "desc"

export const TODO_SORT_OPTIONS: { value: TodoSortMode; label: string }[] = [
  { value: "tier", label: "Tier" },
  { value: "priority", label: "Priority" },
  { value: "name", label: "Name" },
  { value: "created", label: "Date created" },
  { value: "added", label: "Date added" },
  { value: "pushed", label: "Days pushed" },
  { value: "duration", label: "Duration" },
]

/** Natural direction for each sort key — matches the previous Tier / Priority defaults. */
export const DEFAULT_TODO_SORT_ORDER: Record<TodoSortMode, TodoSortOrder> = {
  tier: "asc",
  priority: "desc",
  name: "asc",
  created: "asc",
  added: "asc",
  pushed: "desc",
  duration: "asc",
}

export function getTodoSortOptionLabel(mode: TodoSortMode, period: TodoPeriod): string {
  if (mode !== "pushed") {
    return TODO_SORT_OPTIONS.find((option) => option.value === mode)?.label ?? mode
  }
  return period === "day" ? "Days pushed" : period === "week" ? "Weeks pushed" : "Months pushed"
}

/**
 * Completion-status lens for the To-Do lists (Feature 9). "open" (active +
 * partial) is the default — it preserves the panel's original behaviour of
 * surfacing only work that still needs doing. The richer lenses let the user
 * drill into a single status or to just the dependency-unblocked work.
 */
export type TodoStatusFilter = "open" | "available" | "active" | "partial" | "deferred" | "cancelled" | "all"

export const TODO_STATUS_FILTERS: { value: TodoStatusFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "available", label: "Active & available" },
  { value: "active", label: "Active" },
  { value: "partial", label: "Partial" },
  { value: "deferred", label: "Deferred" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
]

/**
 * Filter a TodoItem list by completion status, resolving each row back to its
 * underlying Task (TodoItem has no status field). Pure (no React/store). Rows
 * whose task can't be found are kept only by the "all" lens.
 */
export function filterTodosByStatus(
  todos: TodoItem[],
  tasks: Task[],
  filter: TodoStatusFilter,
): TodoItem[] {
  if (filter === "all") return todos
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return todos.filter((todo) => {
    const task = byId.get(todo.taskId ?? todo.id)
    if (!task) return false
    switch (filter) {
      case "open":
        return isOpen(task)
      case "available":
        return isOpen(task) && isAvailableNow(task, tasks)
      default:
        return effectiveStatus(task) === filter
    }
  })
}

/** When enabled, drop rows whose task still has unmet dependencies. */
export function filterTodosAvailableNow(todos: TodoItem[], tasks: Task[], enabled: boolean): TodoItem[] {
  if (!enabled) return todos
  return todos.filter((todo) => {
    const task = tasks.find((t) => t.id === (todo.taskId ?? todo.id))
    if (!task) return true
    return isAvailableNow(task, tasks)
  })
}

/**
 * The row's active lamp. Active ↔ partial, and both stay on the Open list.
 * Anything else (deferred, cancelled, …) returns to active.
 *
 * The old cycle was active → partial → deferred → cancelled. The second click
 * landed on deferred, and the default Open lens then hid the row.
 */
export function toggleTodoActiveLamp(status: CompletionStatus): CompletionStatus {
  return status === "active" ? "partial" : "active"
}

/** In progress = Partial (started, not finished). Soft WIP count. */
export function countInProgress(tasks: Task[]): number {
  return tasks.filter((task) => !task.completed && isPartial(task)).length
}

/** Chrome line when the count is over the cap; null when within the cap. */
export function formatWipWarning(count: number, limit: number): string | null {
  if (count <= limit) return null
  return `${count} in progress (cap ${limit}) — warning only, not a block`
}

export const TIER_ORDER: Record<TodoItem["tier"], number> = {
  "A+": 0,
  A: 1,
  "A/B": 2,
  B: 3,
  C: 4,
  D: 5,
}

export function getTierFromTask(task: Pick<Task, "urgency" | "importance">): TodoItem["tier"] {
  const score = (task.urgency ?? 3) + (task.importance ?? 3)
  if (score >= 9) return "A+"
  if (score >= 7) return "A"
  if (score >= 5) return "A/B"
  if (score >= 3) return "B"
  return "C"
}

/**
 * Map a chosen tier back to the urgency/importance pair persisted on the task,
 * so the To-Do "Add Task" tier picker is honoured. The values are chosen so
 * `getTierFromTask` round-trips for A+ … C.
 */
export function tierToUrgencyImportance(tier: TodoItem["tier"]): { urgency: number; importance: number } {
  switch (tier) {
    case "A+":
      return { urgency: 5, importance: 5 }
    case "A":
      return { urgency: 4, importance: 4 }
    case "A/B":
      return { urgency: 3, importance: 3 }
    case "B":
      return { urgency: 2, importance: 2 }
    case "C":
    case "D":
    default:
      return { urgency: 1, importance: 1 }
  }
}

export function getTierColor(tier: TodoItem["tier"]): string {
  switch (tier) {
    case "A+":
      return "bg-red-100 text-red-800 border-red-200"
    case "A":
      return "bg-violet-100 text-violet-800 border-violet-200"
    case "A/B":
      return "bg-yellow-100 text-yellow-800 border-yellow-200"
    case "B":
      return "bg-blue-100 text-blue-800 border-blue-200"
    case "C":
      return "bg-gray-100 text-gray-800 border-gray-200"
    case "D":
      return "bg-gray-50 text-gray-600 border-gray-100"
    default:
      return "bg-gray-100 text-gray-800 border-gray-200"
  }
}

export function getScheduleLabel(todo: TodoItem): string {
  if (todo.scheduledDate) return `Scheduled: ${format(todo.scheduledDate, "MMM d, yyyy")}`
  if (todo.scheduledWeek) {
    const range = parseWeekString(todo.scheduledWeek)
    if (range) return `Scheduled: week of ${format(range.start, "MMM d, yyyy")}`
  }
  if (todo.scheduledMonth) {
    const parsed = new Date(`${todo.scheduledMonth}-01T00:00:00`)
    if (!isNaN(parsed.getTime())) return `Scheduled: ${format(parsed, "MMMM yyyy")}`
  }
  if (todo.scheduledYear) return `Scheduled: ${todo.scheduledYear}`
  return "Not scheduled"
}

function isTaskScheduled(task: Task, now: Date): boolean {
  const monthKey = getMonthKey(now)
  const weekKey = getWeekString(now)
  return (
    taskScheduledOnDay(task, now) ||
    taskScheduledInWeek(task, weekKey) ||
    taskScheduledInMonth(task, monthKey) ||
    !!task.scheduledYear
  )
}

/**
 * Date overdue counts measure from. The earlier of the priority date (live
 * scheduled day, or an earlier Undone period) and the deadline.
 */
function overdueAnchor(task: Pick<Task, "schedulePlacements" | "scheduledDate" | "deadline">): Date | null {
  const priority = priorityDateOf(task)
  const deadline = task.deadline ? parseLocalDate(task.deadline) : null
  if (priority && deadline) return priority.getTime() <= deadline.getTime() ? priority : deadline
  return priority ?? deadline
}

/** Build the TodoItem mirror list from tasks (overdue counts, tier, Q/I). */
export function buildTodoItems(tasks: Task[], showAllTasks: boolean, now: Date = new Date()): TodoItem[] {
  return tasks
    .filter((task) => !isClearedFromWork(task) && !task.hiddenFromTodo && (showAllTasks || isTaskScheduled(task, now)))
    .map((task) => {
      const scheduledDate = task.scheduledDate
        ? parseLocalDate(task.scheduledDate) ?? new Date(task.scheduledDate)
        : task.deadline
          ? parseLocalDate(task.deadline) ?? new Date(task.deadline)
          : null

      let daysOverdue = 0
      let weeksOverdue = 0
      let monthsOverdue = 0
      const anchor = overdueAnchor(task)
      if (anchor && !isClearedFromWork(task)) {
        daysOverdue = Math.max(0, differenceInDays(now, anchor))
        weeksOverdue = Math.max(0, differenceInWeeks(now, anchor))
        monthsOverdue = Math.max(0, differenceInMonths(now, anchor))
      }

      return {
        id: task.id,
        description: task.description,
        tier: getTierFromTask(task),
        scheduledDate,
        createdDate: task.createdAt,
        daysOverdue,
        weeksOverdue,
        monthsOverdue,
        daysPushed: task.daysPushed ?? 0,
        weeksPushed: task.weeksPushed ?? 0,
        monthsPushed: task.monthsPushed ?? 0,
        hiddenFromTodo: task.hiddenFromTodo,
        completed: task.completed,
        taskId: task.id,
        estimatedDuration: task.estimatedDuration,
        rewardValue: task.rewardValue,
        scheduledWeek: task.scheduledWeek,
        scheduledMonth: task.scheduledMonth,
        scheduledYear: task.scheduledYear,
      }
    })
}

export function pushedKeyForPeriod(period: TodoPeriod): "daysPushed" | "weeksPushed" | "monthsPushed" {
  return period === "day" ? "daysPushed" : period === "week" ? "weeksPushed" : "monthsPushed"
}

/** Filter the TodoItem list to a period and sort by tier then push count. */
export function filterAndSortTodos(
  todoItems: TodoItem[],
  period: TodoPeriod,
  showAllTasks: boolean,
  now: Date = new Date(),
): TodoItem[] {
  const hasSchedule = (item: TodoItem) =>
    !!(item.scheduledDate || item.scheduledWeek || item.scheduledMonth || item.scheduledYear)

  return todoItems
    .filter((item) => {
      if (isClearedFromWork(item) || item.completed) return false
      if (!hasSchedule(item)) return showAllTasks
      switch (period) {
        case "day":
          return taskScheduledOnDay(item, now)
        case "week":
          return taskScheduledInWeek(item, getWeekString(now))
        case "month":
          return taskScheduledInMonth(item, getMonthKey(now))
        default:
          return true
      }
    })
    .sort((a, b) => {
      const tierDiff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier]
      if (tierDiff !== 0) return tierDiff
      const pushedKey = pushedKeyForPeriod(period)
      return b[pushedKey] - a[pushedKey]
    })
}

function toTimestamp(value: Date | string | null | undefined): number {
  if (!value) return 0
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? 0 : date.getTime()
}

/**
 * When this item landed on the period list being viewed. Day uses the scheduled
 * day; week/month fall back from a concrete date to the period key, then created.
 */
export function getTodoAddedAt(todo: TodoItem, period: TodoPeriod): number {
  const scheduled = toTimestamp(todo.scheduledDate)
  if (period === "day") return scheduled || toTimestamp(todo.createdDate)
  if (period === "week") {
    if (scheduled) return scheduled
    const range = todo.scheduledWeek ? parseWeekString(todo.scheduledWeek) : null
    if (range) return range.start.getTime()
    return toTimestamp(todo.createdDate)
  }
  if (scheduled) return scheduled
  if (todo.scheduledMonth) {
    const parsed = new Date(`${todo.scheduledMonth}-01T00:00:00`)
    if (!Number.isNaN(parsed.getTime())) return parsed.getTime()
  }
  return toTimestamp(todo.createdDate)
}

function compareSortValues(a: number | string, b: number | string, order: TodoSortOrder): number {
  if (a < b) return order === "asc" ? -1 : 1
  if (a > b) return order === "asc" ? 1 : -1
  return 0
}

export interface PriorityUnlockOptions {
  /** Reference time for inherited due dates. */
  now?: Date
  /** Task ids marked Required or Prioritized this period; they count as full value. */
  markedIds?: ReadonlySet<string>
}

/**
 * Re-order a TodoItem list by the transparent priority formula (lib/priority.ts),
 * resolving each item back to its underlying Task for the signal values. Stable
 * for ties. Items whose task can't be found sort last. Pure (no React/store).
 *
 * Phase 14: `tasks` is the whole task list, so what waits on a row counts even
 * when the waiting task is not on this list. Unlock value and an inherited due
 * date join the score (`lib/unlock-value.ts`); a row with nothing waiting scores
 * as before. Then an open prerequisite on the list moves above the first row
 * that waits on it (`blockersFirst`).
 */
export function sortTodosByPriority(
  todos: TodoItem[],
  tasks: Task[],
  weights: PriorityWeights,
  order: TodoSortOrder = "desc",
  opts: PriorityUnlockOptions = {},
): TodoItem[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const now = opts.now ?? new Date()
  const unlock = unlockContextFor(tasks, { markedIds: opts.markedIds, now })
  const dir = order === "asc" ? 1 : -1
  const sorted = todos
    .map((todo, index) => {
      const task = byId.get(todo.taskId ?? todo.id)
      const ctx = task ? unlock.get(task.id) : undefined
      const context = ctx
        ? { unlocks: ctx.unlocks, urgencyFloor: ctx.inherited ? urgencyFloorForDue(ctx.inherited.due, now) : undefined }
        : undefined
      return {
        todo,
        index,
        score: task ? computePriorityScore(task, weights, context) : order === "asc" ? Infinity : -Infinity,
      }
    })
    .sort((a, b) => (a.score - b.score) * dir || a.index - b.index)
    .map((x) => x.todo)
  return blockersFirst(sorted, tasks)
}

/**
 * Move each open prerequisite that is on the list to just above the first row
 * waiting on it (through chains too). Rows with no prerequisites on the list
 * keep their order. Pure.
 */
export function blockersFirst(todos: readonly TodoItem[], tasks: readonly Task[]): TodoItem[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const rowOf = new Map<string, TodoItem[]>()
  for (const todo of todos) {
    const id = todo.taskId ?? todo.id
    rowOf.set(id, [...(rowOf.get(id) ?? []), todo])
  }
  const placed = new Set<string>()
  const out: TodoItem[] = []
  const place = (id: string) => {
    if (placed.has(id)) return
    placed.add(id)
    for (const dep of byId.get(id)?.dependencies ?? []) {
      const blocker = byId.get(dep)
      if (rowOf.has(dep) && blocker && !isClearedFromWork(blocker)) place(dep)
    }
    out.push(...(rowOf.get(id) ?? []))
  }
  for (const todo of todos) place(todo.taskId ?? todo.id)
  return out
}

/**
 * Keep prioritized rows at the front of Assigned while preserving the caller's
 * sort order inside each partition (prioritized block, then the rest).
 */
export function pinPrioritizedFirst<T>(
  items: readonly T[],
  isPrioritized: (item: T) => boolean,
): T[] {
  const prioritized: T[] = []
  const rest: T[] = []
  for (const item of items) {
    if (isPrioritized(item)) prioritized.push(item)
    else rest.push(item)
  }
  return prioritized.length === 0 ? [...items] : [...prioritized, ...rest]
}

export function sortTodos(
  todos: TodoItem[],
  opts: {
    mode: TodoSortMode
    order: TodoSortOrder
    period: TodoPeriod
    tasks: Task[]
    weights: PriorityWeights
  } & PriorityUnlockOptions,
): TodoItem[] {
  const { mode, order, period, tasks, weights } = opts
  if (mode === "priority") {
    return sortTodosByPriority(todos, tasks, weights, order, { now: opts.now, markedIds: opts.markedIds })
  }

  const pushedKey = pushedKeyForPeriod(period)
  const taskById = mode === "duration" ? new Map(tasks.map((t) => [t.id, t])) : undefined
  // Duration: the task's estimate, steps included (same as the card). No estimate sorts last either way.
  const minutesOf = (todo: TodoItem): number | undefined => {
    const t = taskById?.get(todo.taskId ?? todo.id)
    const m = t ? effectiveDurationMinutes(t.estimatedDuration, t.subtasks) : (todo.estimatedDuration ?? 0)
    return m > 0 ? m : undefined
  }
  return [...todos]
    .map((todo, index) => ({ todo, index }))
    .sort((a, b) => {
      let primary = 0
      switch (mode) {
        case "name": {
          const nameDiff = a.todo.description.localeCompare(b.todo.description, undefined, { sensitivity: "base" })
          primary = order === "asc" ? nameDiff : -nameDiff
          break
        }
        case "created":
          primary = compareSortValues(toTimestamp(a.todo.createdDate), toTimestamp(b.todo.createdDate), order)
          break
        case "added":
          primary = compareSortValues(getTodoAddedAt(a.todo, period), getTodoAddedAt(b.todo, period), order)
          break
        case "pushed":
          primary = compareSortValues(a.todo[pushedKey], b.todo[pushedKey], order)
          break
        case "duration": {
          const am = minutesOf(a.todo)
          const bm = minutesOf(b.todo)
          if (am === undefined || bm === undefined) primary = am === bm ? 0 : am === undefined ? 1 : -1
          else primary = compareSortValues(am, bm, order)
          break
        }
        case "tier":
        default: {
          const tierDiff = TIER_ORDER[a.todo.tier] - TIER_ORDER[b.todo.tier]
          primary = order === "asc" ? tierDiff : -tierDiff
          if (primary === 0) {
            // Same as filterAndSortTodos: more pushes first, independent of direction.
            primary = b.todo[pushedKey] - a.todo[pushedKey]
          }
          break
        }
      }
      return primary || a.index - b.index
    })
    .map((x) => x.todo)
}

/** Local YYYY-MM month key (avoids UTC drift). */
export function getMonthKey(date: Date): string {
  return formatLocalMonthKey(date)
}

/**
 * Canonical Home/To-Do item. Plan's day sidebar and the To-Do "Add Task"
 * dialog both call this so a new item is the same record in both views.
 * The id includes a counter so several lines added in one turn do not collide.
 */
let todoSeq = 0
function todoIdSeq(): number {
  todoSeq += 1
  return todoSeq
}

export function createScheduledTodoTask(opts: {
  description: string
  /** `year` comes from the Year lens and writes `scheduledYear`. */
  period: TodoPeriod | "year"
  date: Date
  tier?: TodoItem["tier"]
}): Task {
  const refDate = toLocalCalendarDate(opts.date)
  const { urgency, importance } = tierToUrgencyImportance(opts.tier ?? "A")
  const task: Task = {
    id: `todo-${Date.now()}-${todoIdSeq()}`,
    description: opts.description.trim(),
    type: "task",
    stage: "clarified",
    createdAt: refDate,
    completed: false,
    lists: [],
    // Surface To-Do-created tasks in the Scheduler too (and keep them there if
    // later unscheduled). The Scheduler gate is list-based by default, so an
    // explicit task-level flag is required for tasks created without a list.
    scheduleable: true,
    urgency,
    importance,
    estimatedDuration: 30,
    cognitiveLoad: 2,
    dependencies: [],
    context: "@general",
    entropy: 0.5,
    rewardValue: 1,
    allowPartialCompletion: false,
    minimumChunkSize: 15,
  }

  if (opts.period === "day") {
    task.scheduledDate = refDate
  } else if (opts.period === "year") {
    task.scheduledYear = String(refDate.getFullYear())
  } else if (opts.period === "week") {
    task.scheduledWeek = getWeekString(refDate)
  } else {
    task.scheduledMonth = getMonthKey(refDate)
  }

  return task
}

export function taskCompletedOnDay(task: Task, day: Date): boolean {
  if (!task.completed) return false
  const d = getTaskCompletionDate(task)
  return !!d && sameCalendarDay(d, day)
}

export function taskCompletedInWeek(task: Task, weekValue: string): boolean {
  if (!task.completed) return false
  const d = getTaskCompletionDate(task)
  return !!d && getWeekString(d) === weekValue
}

export function taskCompletedInMonth(task: Task, monthValue: string): boolean {
  if (!task.completed) return false
  const d = getTaskCompletionDate(task)
  return !!d && getMonthKey(d) === monthValue
}

/** When the task was marked too late. */
export function getTaskMissedDate(task: Task): Date | null {
  if (task.missedAt) {
    const d = task.missedAt instanceof Date ? task.missedAt : new Date(task.missedAt)
    if (!isNaN(d.getTime())) return d
  }
  if (!isMissed(task)) return null
  return task.createdAt instanceof Date ? task.createdAt : new Date(task.createdAt)
}

export function taskMissedOnDay(task: Task, day: Date): boolean {
  if (!isMissed(task)) return false
  const d = getTaskMissedDate(task)
  return !!d && sameCalendarDay(d, day)
}

export function taskMissedInWeek(task: Task, weekValue: string): boolean {
  if (!isMissed(task)) return false
  const d = getTaskMissedDate(task)
  return !!d && getWeekString(d) === weekValue
}

export function taskMissedInMonth(task: Task, monthValue: string): boolean {
  if (!isMissed(task)) return false
  const d = getTaskMissedDate(task)
  return !!d && getMonthKey(d) === monthValue
}

/**
 * Minimal post-mortem stub so completion timestamps persist on quick-complete paths.
 * The length is unknown — no minutes, and no invented 1–10 scores.
 */
export function defaultCompletionReview(taskId: string, completedAt: Date): TaskCompletionReview {
  return {
    taskId,
    completedAt,
    durationCertainty: "unknown",
  }
}

function taskToTodoItem(task: Task, now: Date): TodoItem {
  const scheduledDate = task.scheduledDate
    ? parseLocalDate(task.scheduledDate) ?? new Date(task.scheduledDate)
    : task.deadline
      ? parseLocalDate(task.deadline) ?? new Date(task.deadline)
      : null

  let daysOverdue = 0
  let weeksOverdue = 0
  let monthsOverdue = 0
  const anchor = overdueAnchor(task)
  if (anchor && !task.completed) {
    daysOverdue = Math.max(0, differenceInDays(now, anchor))
    weeksOverdue = Math.max(0, differenceInWeeks(now, anchor))
    monthsOverdue = Math.max(0, differenceInMonths(now, anchor))
  }

  return {
    id: task.id,
    description: task.description,
    tier: getTierFromTask(task),
    scheduledDate,
    createdDate: task.createdAt,
    daysOverdue,
    weeksOverdue,
    monthsOverdue,
    daysPushed: task.daysPushed ?? 0,
    weeksPushed: task.weeksPushed ?? 0,
    monthsPushed: task.monthsPushed ?? 0,
    hiddenFromTodo: task.hiddenFromTodo,
    completed: task.completed,
    taskId: task.id,
    estimatedDuration: task.estimatedDuration,
    rewardValue: task.rewardValue,
    scheduledWeek: task.scheduledWeek,
    scheduledMonth: task.scheduledMonth,
    scheduledYear: task.scheduledYear,
  }
}

/** Completed task-type items for a period, sorted by completion time (most recent first). */
export function buildDoneTodoItems(
  tasks: Task[],
  period: TodoPeriod,
  refDate: Date = new Date(),
  folders: Folder[] = [],
): TodoItem[] {
  const filtered = tasksCompletedInPeriod(tasks, period, todoPeriodValue(period, refDate), folders)

  return filtered
    .map((task) => taskToTodoItem(task, refDate))
    .sort((a, b) => {
      const ta = tasks.find((t) => t.id === a.id)
      const tb = tasks.find((t) => t.id === b.id)
      const da = ta ? getTaskCompletionDate(ta)?.getTime() ?? 0 : 0
      const db = tb ? getTaskCompletionDate(tb)?.getTime() ?? 0 : 0
      return db - da
    })
}

/** Missed-opportunity items for a period, sorted by when they were marked too late. */
export function buildMissedTodoItems(
  tasks: Task[],
  period: TodoPeriod,
  refDate: Date = new Date(),
): TodoItem[] {
  const filtered = tasks.filter((task) => {
    if (!isMissed(task)) return false
    switch (period) {
      case "day":
        return taskMissedOnDay(task, refDate)
      case "week":
        return taskMissedInWeek(task, getWeekString(refDate))
      case "month":
        return taskMissedInMonth(task, getMonthKey(refDate))
      default:
        return false
    }
  })

  return filtered
    .map((task) => taskToTodoItem(task, refDate))
    .sort((a, b) => {
      const ta = tasks.find((t) => t.id === a.id)
      const tb = tasks.find((t) => t.id === b.id)
      const da = ta ? getTaskMissedDate(ta)?.getTime() ?? 0 : 0
      const db = tb ? getTaskMissedDate(tb)?.getTime() ?? 0 : 0
      return db - da
    })
}

/** Day key, week range, or month key for the focused To Do period. */
export function todoPeriodValue(period: TodoPeriod, refDate: Date): string {
  switch (period) {
    case "day":
      return formatLocalDateKey(refDate)
    case "week":
      return getWeekString(refDate)
    case "month":
      return getMonthKey(refDate)
  }
}

/** True when the focused day / week / month has already ended. Today is not past. */
export function isPastTodoPeriod(period: TodoPeriod, refDate: Date, now: Date = new Date()): boolean {
  return isPastFunnelPeriod(period, todoPeriodValue(period, refDate), now)
}

/**
 * Open tasks that were scheduled for a past period and were not finished.
 * Current and future periods return nothing — that work is the open list.
 * A triaged placement (assimilated, pushed, discarded) stays in history and
 * leaves this list.
 */
export function buildUndoneTodoItems(
  tasks: Task[],
  period: TodoPeriod,
  refDate: Date,
  now: Date = new Date(),
): TodoItem[] {
  if (!isPastTodoPeriod(period, refDate, now)) return []
  return tasksUndoneForPeriod(tasks, period, todoPeriodValue(period, refDate), now)
    .map((task) => taskToTodoItem(task, now))
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.description.localeCompare(b.description))
}

/** Where an undone task lives now, after roll-up or a later schedule. */
export function undoneLivesOnLabel(task: Pick<Task, "scheduledDate" | "scheduledWeek" | "scheduledMonth" | "scheduledYear">, now: Date = new Date()): string {
  if (task.scheduledDate) {
    const date = parseLocalDate(task.scheduledDate)
    if (date && sameCalendarDay(date, now)) return "Now on today"
    if (date) return `Now on ${format(date, "MMM d")}`
  }
  if (task.scheduledWeek) {
    if (sameWeekKey(task.scheduledWeek, getWeekString(now))) return "Now on this week"
    const range = parseWeekString(task.scheduledWeek)
    return range ? `Now on week of ${format(range.start, "MMM d")}` : "Now on a week"
  }
  if (task.scheduledMonth) {
    if (task.scheduledMonth === getMonthKey(now)) return "Now on this month"
    const parsed = parseLocalDate(`${task.scheduledMonth}-01`)
    return parsed ? `Now on ${format(parsed, "MMMM yyyy")}` : "Now on a month"
  }
  if (task.scheduledYear) {
    return task.scheduledYear === String(now.getFullYear()) ? "Now on this year" : `Now on ${task.scheduledYear}`
  }
  return "Unscheduled"
}

/** Button title for pushing an undone row onto the next period that is still open. */
export function undonePushTitle(period: TodoPeriod, refDate: Date, now: Date = new Date()): string {
  const dest = nextOpenPeriodValue(period, refDate, now)
  if (period === "day") {
    if (dest === formatLocalDateKey(now)) return "Push to today"
    const date = parseLocalDate(dest)
    return date ? `Push to ${format(date, "MMM d")}` : "Push to the next day"
  }
  if (period === "week") {
    return sameWeekKey(dest, getWeekString(now)) ? "Push to this week" : "Push to the next open week"
  }
  return dest === getMonthKey(now) ? "Push to this month" : "Push to the next open month"
}

export function isCurrentPeriod(period: TodoPeriod, refDate: Date, now: Date = new Date()): boolean {
  switch (period) {
    case "day":
      return sameCalendarDay(refDate, now)
    case "week":
      return getWeekString(refDate) === getWeekString(now)
    case "month":
      return getMonthKey(refDate) === getMonthKey(now)
    default:
      return false
  }
}

export function getTodoOpenTitle(period: TodoPeriod, refDate: Date, now: Date = new Date()): string {
  const current = isCurrentPeriod(period, refDate, now)
  switch (period) {
    case "day":
      return current ? "Today's Tasks" : `${format(refDate, "MMM d")}'s Tasks`
    case "week": {
      const range = parseWeekString(getWeekString(refDate))
      const label = range ? formatDateRangeShort(range.start, range.end) : format(refDate, "MMM d")
      return current ? "This Week's Tasks" : `Week of ${label}`
    }
    case "month":
      return current ? "This Month's Tasks" : format(refDate, "MMMM yyyy")
    default:
      return "Tasks"
  }
}

export function getTodoDoneTitle(period: TodoPeriod, refDate: Date, now: Date = new Date()): string {
  const current = isCurrentPeriod(period, refDate, now)
  switch (period) {
    case "day":
      return current ? "Done Today" : `Done ${format(refDate, "MMM d")}`
    case "week":
      return current ? "Done this week" : "Done that week"
    case "month":
      return current ? "Done this month" : format(refDate, "MMMM yyyy")
    default:
      return "Done"
  }
}

export function getTodoUndoneTitle(): string {
  return "Undone"
}

export function getTodoMissedTitle(period: TodoPeriod, refDate: Date, now: Date = new Date()): string {
  const current = isCurrentPeriod(period, refDate, now)
  switch (period) {
    case "day":
      return current ? "Missed opportunities today" : `Missed opportunities ${format(refDate, "MMM d")}`
    case "week":
      return current ? "Missed opportunities this week" : "Missed opportunities that week"
    case "month":
      return current ? "Missed opportunities this month" : `Missed opportunities ${format(refDate, "MMMM yyyy")}`
    default:
      return "Missed opportunities"
  }
}

function formatDateRangeShort(start: Date, end: Date): string {
  if (start.getMonth() === end.getMonth()) {
    return `${format(start, "MMM d")}–${format(end, "d")}`
  }
  return `${format(start, "MMM d")}–${format(end, "MMM d")}`
}

export function getPeriodNavLabel(period: TodoPeriod | "year", refDate: Date): string {
  switch (period) {
    case "day":
      return format(refDate, "EEEE, MMM d, yyyy")
    case "week": {
      const range = parseWeekString(getWeekString(refDate))
      return range ? formatDateRangeShort(range.start, range.end) : format(refDate, "MMM d, yyyy")
    }
    case "month":
      return format(refDate, "MMMM yyyy")
    case "year":
      return format(refDate, "yyyy")
    default:
      return format(refDate, "PPP")
  }
}
