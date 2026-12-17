/**
 * lib/services/completion-service.ts — Task completion workflow
 *
 * Cross-cutting completion logic in one place, on top of the repository. Points
 * awarding still happens inside the store's `updateTask` (so any completion path
 * stays consistent); this service adds the higher-level semantics: optional
 * actual-duration capture and repeated-"count" tasks that only finish once their
 * total has been reached.
 *
 * Spec: §6 (Next Actions), §9 (habits award separately).
 */
import type { MissRegretEntry, StoredBlockedReason, Task, TaskCompletionReview } from "@/lib/types"
import { taskRepository, type TaskRepository } from "@/lib/data/task-repository"
import { isClearedFromWork, isMissed, withCompleted, withStatus } from "@/lib/completion-status"
import { rememberWorld } from "@/lib/action-history"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import {
  applyClockWrite,
  clampReflectionScore,
  clockDraftFromTask,
  clockWriteFromDraft,
  formatHm,
  positiveMinutes,
  readStartCertainty,
  recordQuickReviewPoints,
  REFLECTION_SCORE_KEYS,
  type ClockWrite,
} from "@/lib/completion-review"
import type { StepTier } from "@/lib/types"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "completion" } as const

export interface CompleteOptions {
  /** Minutes actually spent; stored on the task when provided. */
  actualDuration?: number
  /** Phase 10: Done at this step level (Done at Bare minimum / Goal). The store stamps the top level otherwise. */
  level?: StepTier
}

/**
 * Mark a task complete. For a repeated task of type "count", this records one
 * occurrence (incrementing `completedCount`) and only flips `completed` once the
 * configured `totalCount` is reached.
 */
export function completeTask(
  id: string,
  options: CompleteOptions = {},
  repo: TaskRepository = taskRepository,
): Task | undefined {
  const task = repo.getById(id)
  if (!task || task.completed) return task
  rememberWorld("complete task")

  let updated: Task = { ...task }
  if (options.actualDuration !== undefined) updated.actualDuration = options.actualDuration
  if (options.level) updated.tierReached = options.level

  const repeat = task.repeatSettings
  if (task.isRepeated && repeat?.type === "count") {
    const total = repeat.totalCount ?? 1
    const nextCount = (repeat.completedCount ?? 0) + 1
    const done = nextCount >= total
    updated = {
      ...withCompleted(updated, done),
      repeatSettings: { ...repeat, completedCount: nextCount },
      ...(done ? { stage: "completed" as const } : {}),
    }
  } else {
    updated = { ...withCompleted(updated, true), stage: "completed" }
  }

  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update(updated))
}

/**
 * Mark a task a missed opportunity (too late). Clears it from To Do / Next
 * Actions the same way complete does, but it lands on Missed Opportunities
 * instead of Completed. No points, no completion popup.
 */
export function markMissedOpportunity(
  id: string,
  repo: TaskRepository = taskRepository,
  missReason?: StoredBlockedReason,
  missRegret?: number,
  at: Date = new Date(),
): Task | undefined {
  const task = repo.getById(id)
  if (!task || isClearedFromWork(task)) return task
  rememberWorld("miss opportunity")
  const stamped = withStatus({ ...task }, "missed")
  if (missReason) stamped.missReason = missReason
  const regret = clampMissRegret(missRegret)
  if (regret !== undefined) stamped.missRegretLog = [...(task.missRegretLog ?? []), { at: at.toISOString(), value: regret }]
  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update(stamped))
}

/** Highest regret a missed opportunity can carry. 0 is no regret. */
export const MISS_REGRET_MAX = 100

/** A whole score 0..MISS_REGRET_MAX, or undefined for anything that is not a number. */
export function clampMissRegret(value: number | undefined | null): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined
  return Math.min(MISS_REGRET_MAX, Math.max(0, Math.round(value)))
}

/** The most recent regret reading, or undefined when none was logged. */
export function latestMissRegret(task: Pick<Task, "missRegretLog">): MissRegretEntry | undefined {
  const log = task.missRegretLog
  if (!log || log.length === 0) return undefined
  return log.reduce((last, e) => (e.at >= last.at ? e : last))
}

/** A task can take a regret reading while it is missed, or once it has a log. */
export function canLogMissRegret(task: Pick<Task, "status" | "completed" | "missRegretLog">): boolean {
  return isMissed(task) || (task.missRegretLog?.length ?? 0) > 0
}

/**
 * Append one regret reading (0-100) to a missed opportunity, dated `at`.
 * Earlier readings stay. A task that was never missed is left alone.
 */
export function logMissRegret(
  id: string,
  value: number,
  at: Date = new Date(),
  repo: TaskRepository = taskRepository,
): Task | undefined {
  const task = repo.getById(id)
  const regret = clampMissRegret(value)
  if (!task || regret === undefined || !canLogMissRegret(task)) return task
  rememberWorld("log regret")
  const entry: MissRegretEntry = { at: at.toISOString(), value: regret }
  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update({ ...task, missRegretLog: [...(task.missRegretLog ?? []), entry] }))
}

/** Remove one regret reading, matched by its `at` stamp (a typo, a double tap). */
export function removeMissRegretEntry(
  id: string,
  at: string,
  repo: TaskRepository = taskRepository,
): Task | undefined {
  const task = repo.getById(id)
  const log = task?.missRegretLog
  if (!task || !log) return task
  const idx = log.findIndex((e) => e.at === at)
  if (idx < 0) return task
  rememberWorld("remove regret")
  const next = { ...task, missRegretLog: log.filter((_, i) => i !== idx) }
  if (next.missRegretLog.length === 0) delete (next as Partial<Task>).missRegretLog
  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update(next))
}

/** Reopen a missed-opportunity task back to active work. */
export function unmarkMissedOpportunity(id: string, repo: TaskRepository = taskRepository): Task | undefined {
  const task = repo.getById(id)
  if (!task || !isMissed(task)) return task
  rememberWorld("unmiss opportunity")
  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update(withStatus({ ...task }, "active")))
}

/** Reopen a completed task (clears the completed flag). */
export function uncompleteTask(id: string, repo: TaskRepository = taskRepository): Task | undefined {
  const task = repo.getById(id)
  if (!task || !task.completed) return task
  rememberWorld("uncomplete task")
  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update(withCompleted({ ...task, completed: false }, false)))
}

/** Toggle a task's completion state. */
export function toggleCompletion(id: string, repo: TaskRepository = taskRepository): Task | undefined {
  const task = repo.getById(id)
  if (!task) return undefined
  return task.completed ? uncompleteTask(id, repo) : completeTask(id, {}, repo)
}

const CLEARABLE_SCORE_KEYS = [...REFLECTION_SCORE_KEYS, "satisfaction", "distraction"] as const
type ClearableScoreKey = (typeof CLEARABLE_SCORE_KEYS)[number]

/**
 * Fields a save may write. `taskId` / `completedAt` are filled in.
 * A score of `null` clears that score. Omitting the key leaves the saved value.
 */
export type CompletionReviewInput = Omit<
  TaskCompletionReview,
  "taskId" | "completedAt" | "actualDuration" | ClearableScoreKey | "reflectNotes"
> & {
  completedAt?: Date
  /** Optional override; falls back to the task's existing actualDuration. */
  actualDuration?: number
  /**
   * Award 3 points plus 0.1 per word in `notes`, and store that on the review.
   * This is the only flag that writes `review:${taskId}`, `reviewWordCount`, and `reviewPoints`.
   */
  awardQuickReview?: boolean
  /** Later Reflect note. `null` or a blank string clears it. Omitted leaves the saved note. */
  reflectNotes?: string | null
} & {
  [K in ClearableScoreKey]?: number | null
}

function applyClearableScore(
  review: TaskCompletionReview,
  key: ClearableScoreKey,
  incoming: number | null | undefined,
) {
  if (incoming === undefined) return
  if (incoming === null) {
    delete review[key]
    return
  }
  const score = clampReflectionScore(incoming)
  if (score !== undefined) review[key] = score
}

function applyReflectNotes(review: TaskCompletionReview, incoming: string | null | undefined) {
  if (incoming === undefined) return
  const text = incoming === null ? "" : incoming.trim()
  if (!text) delete review.reflectNotes
  else review.reflectNotes = text
}

/**
 * What Reflect may write. Scores that dialog shows are cleared with `null`.
 * It never sends the quick-review `notes` or an award.
 */
export function postMortemReviewInput(args: {
  satisfaction?: number
  resistance?: number
  focus?: number
  distraction?: number
  note: string
}): CompletionReviewInput {
  return {
    satisfaction: args.satisfaction ?? null,
    resistance: args.resistance ?? null,
    focus: args.focus ?? null,
    distraction: args.distraction ?? null,
    reflectNotes: args.note,
  }
}

function applyReviewClockInput(task: Task, input: CompletionReviewInput): ClockWrite {
  const draft = clockDraftFromTask(task)
  if (input.durationCertainty) {
    draft.durationCertainty = input.durationCertainty
    draft.durationMinutes =
      input.durationCertainty === "unknown" || input.actualDuration === undefined
        ? ""
        : String(Math.round(input.actualDuration))
  }
  if (input.startCertainty === "unknown") {
    draft.startCertainty = "unknown"
    draft.startTime = ""
  } else if (input.startedAt || input.startCertainty) {
    draft.startCertainty = readStartCertainty(input.startCertainty) ?? "exact"
    if (input.startedAt) draft.startTime = formatHm(input.startedAt)
  }
  const write = clockWriteFromDraft(input.startedAt ? { ...task, startedAt: input.startedAt } : task, draft)
  if (!input.durationCertainty) write.writeDuration = false
  if (input.startCertainty === undefined && !input.startedAt) write.writeStart = false
  if (input.startCertainty === "unknown") {
    write.writeStart = true
    write.startedAt = undefined
    write.startCertainty = "unknown"
    const nextDuration = write.writeDuration ? write.durationCertainty : task.durationCertainty
    const nextDone = write.writeDone ? write.completedCertainty : task.completedCertainty
    write.timeRough = nextDuration === "estimated" || nextDone === "estimated" ? true : undefined
  } else if (input.startedAt && write.writeStart) {
    write.startedAt = input.startedAt
  }
  return write
}

/**
 * Persist a task post-mortem (Brain2 #40). Saves the `TaskCompletionReview`
 * onto the task via a task-store action CALL (through the repository) — this
 * service does NOT edit task-store.ts. If the task carries an `actualDuration`
 * and the review didn't capture one, the existing value is reused so the review
 * stays consistent with the completion record.
 *
 * This is intentionally separate from the hot `completeTask` path (owned by
 * Worker A): a later Reflect note is captured after the fact from Reviews/Analytics.
 * Only `awardQuickReview` writes the quick-review ledger. A score of `null` clears
 * that score; a score left off the input stays as saved.
 */
export function saveCompletionReview(
  taskId: string,
  input: CompletionReviewInput,
  repo: TaskRepository = taskRepository,
): Task | undefined {
  const task = repo.getById(taskId)
  if (!task) return undefined

  const existing = task.completionReview
  const completedAt = input.completedAt ?? existing?.completedAt ?? new Date()
  const clock =
    input.durationCertainty || input.startCertainty || input.startedAt
      ? applyReviewClockInput(task, input)
      : null

  const legacyMinutes =
    input.durationCertainty
      ? undefined
      : positiveMinutes(input.actualDuration) ??
        positiveMinutes(task.actualDuration) ??
        positiveMinutes(existing?.actualDuration)

  const review: TaskCompletionReview = {
    ...(existing ?? { taskId, completedAt }),
    taskId,
    completedAt,
    notes: input.notes !== undefined ? input.notes : existing?.notes,
  }
  if (review.notes === undefined) delete review.notes
  for (const key of CLEARABLE_SCORE_KEYS) applyClearableScore(review, key, input[key])
  applyReflectNotes(review, input.reflectNotes)

  if (input.durationCertainty === "unknown" || clock?.durationCertainty === "unknown") {
    delete review.actualDuration
    review.durationCertainty = "unknown"
  } else if (clock?.durationCertainty && clock.actualDuration) {
    review.actualDuration = clock.actualDuration
    review.durationCertainty = clock.durationCertainty
  } else if (legacyMinutes) {
    review.actualDuration = legacyMinutes
    if (existing?.durationCertainty && existing.durationCertainty !== "unknown") {
      review.durationCertainty = existing.durationCertainty
    }
  }

  if (clock?.writeStart && clock.startCertainty === "unknown") {
    delete review.startedAt
    review.startCertainty = "unknown"
  } else if (clock?.writeStart && clock.startedAt && clock.startCertainty) {
    review.startedAt = clock.startedAt
    review.startCertainty = readStartCertainty(clock.startCertainty) ?? clock.startCertainty
  }

  if (input.awardQuickReview) {
    const awarded = recordQuickReviewPoints(
      taskId,
      itemTitleOrUntitled(task, "Task"),
      review.notes,
      completedAt instanceof Date ? completedAt : new Date(completedAt),
    )
    review.reviewWordCount = awarded.reviewWordCount
    review.reviewPoints = awarded.reviewPoints
  }

  let updated: Task = { ...task, completionReview: review }
  if (clock) updated = { ...updated, ...applyClockWrite(task, clock), completionReview: review }
  else if (legacyMinutes && input.actualDuration !== undefined) updated.actualDuration = legacyMinutes

  return withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => repo.update(updated))
}
