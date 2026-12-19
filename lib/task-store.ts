/**
 * lib/task-store.ts — Tasks, lists & folders store
 *
 * The central Zustand store and source of truth for item records, their lists,
 * and folders. Powers the Inbox, Next Actions board, Scheduler funnel, and
 * the Home dashboard's To-Do/Plan panels. Persisted to localStorage under
 * `brain2-task-storage` (legacy `cogs-task-storage` is copied, never deleted)
 * with Date-aware (de)serialization and a versioned migration hook. Also
 * exposes the configurable priority formula.
 *
 * Ontology: rows are Items. The persisted field is still named `tasks` (v1);
 * `addItem` / `updateItem` / `deleteItem` / `getItems` alias `addTask` /
 * `updateTask` / `deleteTask` / `tasks`. The JSON array name stays `tasks`.
 * Hard deletes (and item/list merge discards) stamp `removedTaskIds` /
 * `removedListIds` so a hub merge that unions by id cannot resurrect a row
 * the user already removed.
 *
 * Connected lists (`List.linkedTargetListIds`) auto-join membership through
 * `addTask` / `updateTask` / `addListLink`; see `lib/list-links.ts`.
 * `updateTask` appends `Task.estimateLog` when `estimatedDuration` changes
 * (`noteTaskEstimate`). The same minutes again adds no row. A content change
 * stamps `Task.modifiedAt` (ISO string, `lib/task-modified.ts`). A no-op save leaves that clock.
 * The same write appends History (`recordRuledHistory`): one created line, then one
 * line per changed field. A rule's fields are attributed to that rule.
 *
 * Spec: §4 (Inbox), §5 (Item model), §6 (Next Actions), §7 (Scheduler). Storage
 * is localStorage today; spec §3 calls for migrating this to **MongoDB**
 * (flexible document model, text/vector search, aggregation-based routing) with
 * one-click JSON export/import (see docs/SPEC_MAPPING.md §3).
 */
"use client"

import { tombstonesReplayMass } from "@/lib/vault-guard.js"
import { create } from "zustand"
import { stampListAddedAt, stampListAddedAtAll } from "@/lib/list-added-at"
import { withAttributeLog } from "@/lib/attribute-log"
import { applyMembershipRulesToTask, applyMembershipRulesToTasks, rulesChanged } from "@/lib/list-membership-rules"
import { persist } from "zustand/middleware"
import { sanitizeEnabledDisplays, type Task, type ItemRecord, type List, type Folder, type PriorityWeights } from "@/lib/types"
import { DEFAULT_PRIORITY_WEIGHTS } from "@/lib/priority"
import { migratePersistedAttributes } from "@/lib/attribute-utils"
import {
  migrateTasksToItems,
  migrateModulePlatform,
  migrateTitleAsFieldOfRecord,
  migrateHonestItemTypes,
  migrateLegacyStageStatus,
  migrateScheduleableOptIn,
  migrateModuleListsOutOfScheduler,
  migratePastAssignmentsToUndone,
  migrateUtcMidnightScheduleDates,
  migrateParkedNoteBodyToField,
  migrateInboxLinkStarts,
} from "@/lib/migrations"
import { dispatchItemMutation } from "@/lib/workflow-hooks"
import { listItemActivity, noteCorrectedMachineWrites, recordListMembershipHistory, recordRuledHistory, type ItemActivityMeta, type RuledHistoryInput } from "@/lib/item-activity"
import { itemWriteActor, peekItemWriteAttribution, resolveItemWriteAttribution, type ItemWriteAttribution } from "@/lib/item-write-source"
import { deleteReversal } from "@/lib/graph-integrity/reversal"
import { recordReversals } from "@/lib/bim-scorecard/reversals"
import { formatLocalDateKey } from "@/lib/date-utils"
import { reviewPointsTaskId } from "@/lib/completion-review"
import { usePointsStore } from "@/lib/points-store"
import { hasStepTiers } from "@/lib/step-tiers"
import { levelReached } from "@/lib/step-progress"
import {
  resolveCompletionPoints,
  applyItemRulesTrace,
  itemTitleOrUntitled,
  syncTitleFromDescription,
} from "@/lib/item-utils"
import { emitTaskCompleted, shouldEmitCompletionPopup } from "@/lib/completion-events"
import { useItemTypeStore } from "@/lib/item-type-store"
import { normalizeTag } from "@/lib/links"
import { taskIndexOf } from "@/lib/task-index"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { setKeptLocalReader } from "@/lib/keep-local"
import { persistKey } from "@/lib/storage-keys"
import { migrateTaskFileValues, migrateTaskImageAttributes } from "@/lib/attachments"
import { migratePersonNoteLogs } from "@/lib/person-notes-fold"
import { stampUntypedOperations } from "@/lib/operation-item-stamp"
import {
  addListLinkToLists,
  applyListLinksToTask,
  applyListLinksToTasks,
  preserveLinkedTargetIds,
  removeListLinkFromLists,
  stripListLinksForDeletedList,
} from "@/lib/list-links"
import { withArchiveListMembership } from "@/lib/archive-lists"
import { keptCreatedAt } from "@/lib/date-utils"
import { keptCaptureOrigin } from "@/lib/capture-origin"
import { noteTaskEstimate } from "@/lib/task-card"
import { withModifiedStamp } from "@/lib/task-modified"
import { bindCloseNamesVault } from "@/lib/close-names"

// Date-typed fields on persisted Task / List objects. The persist reviver
// only resurrects Dates for these keys so it never converts unrelated strings
// (e.g. `scheduledTime`, `scheduledWeek`, `timeLogs[].date`).
// `estimates[].generatedAt` / `confirmedAt` are deliberately named apart from
// these keys: they stay ISO strings so the provenance array survives a round
// trip through JSON without needing Date handling everywhere it is read.
const DATE_KEYS = new Set([
  "createdAt",
  "deadline",
  "scheduledDate",
  "attachedDate",
  "completedDate",
  "missedAt",
  "startedAt",
  "completedAt",
  "mustBeDoneAfter",
  "mustBeDoneBefore",
  // `completedChunks[].date` is a real timestamp typed as `Date`. Safe to
  // revive despite `timeLogs[].date` sharing the key name: ISO_DATE_RE demands
  // a time component, which a "2026-06-20" day key does not have.
  "date",
])

// Matches ISO-8601 strings produced by `Date.prototype.toISOString()`
// (e.g. "2026-06-23T08:33:00.000Z"), including timezone offset variants.
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

interface TaskState {
  /**
   * Persisted Item records (historical field name `tasks`). JSON blob key stays
   * `tasks`; persist name is `brain2-task-storage` (`cogs-task-storage` alias). Do not rename the array
   * until a versioned migration rewrites vaults.
   */
  tasks: Task[]
  lists: List[]
  folders: Folder[]
  /**
   * Tombstones for hard-deleted item ids. Hub / phone-hub merges union rows by
   * id so a Telegram Inbox capture cannot vanish under a stale desktop push;
   * without this list, that union would also resurrect a deliberate delete.
   * Item merge stamps discarded ids here the same way `deleteTask` does.
   */
  removedTaskIds: string[]
  /**
   * Tombstones for hard-deleted / merge-discarded list ids. Same union-by-id
   * rule as `removedTaskIds` — without this, discarded lists come back on hub
   * follow after a list merge.
   */
  removedListIds: string[]
  /**
   * Tombstones for deleted folder ids. Folders union by id on the hub like
   * lists, so a delete needs its own tombstone or the other copy brings it back.
   */
  removedFolderIds: string[]
  priorityFormula: {
    urgencyWeight: number
    importanceWeight: number
    effortWeight: number
    cognitiveLoadWeight: number
  }
  /** Tunable weights for the transparent To-Do priority formula (lib/priority.ts). */
  priorityWeights: PriorityWeights
  addTask: (task: Task, attribution?: ItemWriteAttribution) => void
  updateTask: (task: Task, patch?: Record<string, unknown>, activity?: ItemActivityMeta) => void
  deleteTask: (id: string) => void
  /** Same write as `addTask` — prefer when the caller means an item record. */
  addItem: (item: ItemRecord) => void
  /** Same write as `updateTask`. */
  updateItem: (item: ItemRecord) => void
  /** Same write as `deleteTask`. */
  deleteItem: (id: string) => void
  /** Snapshot of persisted item records (same array as `tasks`). */
  getItems: () => ItemRecord[]
  updatePriorityWeights: (weights: PriorityWeights) => void
  addList: (category: List) => void
  updateList: (category: List) => void
  deleteList: (id: string) => void
  /**
   * Connect source→target so source items auto-join the target (membership,
   * not nesting). Syncs existing items; honors exclusions. See LIST_LINKS.md.
   */
  addListLink: (sourceListId: string, targetListId: string) => void
  /** Re-run every list's auto-add rules (date rules move with the clock). */
  applyListMembershipRules: (now?: Date) => void
  /** Stop future auto-adds. Does not mass-delete items already on both lists. */
  removeListLink: (sourceListId: string, targetListId: string) => void
  /**
   * Replace the tasks array. Pass `tombstoneIds` when rows were intentionally
   * removed (item merge, inbox batch delete) so vault union cannot resurrect them.
   */
  setTasks: (tasks: Task[], opts?: { tombstoneIds?: readonly string[] }) => void
  /**
   * Replace the lists array. Pass `tombstoneIds` when lists were intentionally
   * removed (list merge) so vault union cannot resurrect them.
   */
  setLists: (lists: List[], opts?: { tombstoneIds?: readonly string[] }) => void
  clearAllData: () => void
  addFolder: (folder: Folder) => void
  dedupeFolders: () => void
  dedupeLists: () => void
  updateFolder: (folder: Folder) => void
  deleteFolder: (id: string) => void
  addListToFolder: (folderId: string, categoryId: string) => void
  removeListFromFolder: (folderId: string, categoryId: string) => void
  setFolders: (folders: Folder[]) => void
  // Tag / link queries (computed over `tasks`; see lib/links.ts).
  getByTag: (tag: string) => ItemRecord[]
  getLinkedItems: (id: string, relation?: string) => ItemRecord[]
  getBacklinks: (id: string, relation?: string) => ItemRecord[]
}

// Initial lists with order
const initialLists: List[] = [
  {
    id: "example",
    name: "Example List",
    color: "#EF4444",
    description: "An example list for demonstration purposes",
    createdAt: new Date(),
    order: 0,
    scheduleable: false,
  },
]

// Initial tasks data with updated structure
const SEED_TASK_IDS = new Set(["1"])

const initialTasks: Task[] = [
  {
    id: "1",
    description: "Example task",
    stage: "inbox",
    createdAt: new Date(),
    estimatedDuration: 60,
    actualDuration: undefined,
    cognitiveLoad: 3,
    urgency: 4,
    importance: 5,
    dependencies: [],
    context: "@work",
    entropy: 0.3,
    rewardValue: 100,
    completed: false,
    lists: ["example"],
    allowPartialCompletion: false,
    minimumChunkSize: 15,
  },
]

const taskPersistStorage = createCogsJSONStorage({
  // NOTE: `JSON.stringify` invokes `Date.prototype.toJSON()` (→ ISO string)
  // BEFORE this replacer runs, so the `value instanceof Date` branch never
  // fires — Dates are already plain ISO strings here. The real rehydration
  // happens in the reviver below. We keep this branch only as defensive
  // back-compat in case a raw (non-toJSON'd) Date ever reaches the replacer.
  replacer: (_key, value) => {
    if (value instanceof Date) {
      return { __type: "Date", value: value.toISOString() }
    }
    return value
  },
  // `JSON.parse`'s reviver visits every key. We restore Date instances for
  // the known Date-typed fields whose values are ISO-8601 strings (what
  // `toJSON` produced). Restricting to DATE_KEYS avoids clobbering genuine
  // string fields like `scheduledTime` ("14:30") or `timeLogs[].date`
  // ("2026-06-20"). Nested `completedAt` (completion reviews) is revived too.
  reviver: (key, value) => {
    if (value && typeof value === "object" && (value as { __type?: string }).__type === "Date") {
      return new Date((value as { value: string }).value)
    }
    if (typeof value === "string" && DATE_KEYS.has(key) && ISO_DATE_RE.test(value)) {
      return new Date(value)
    }
    return value
  },
})

/** Cap how many tombstone ids we keep so the persist blob stays bounded. */
const TOMBSTONE_CAP = 4000

/** Append unique ids onto a tombstone list (deleteTask / merge discards). */
export function appendTombstoneIds(
  prev: string[] | undefined,
  ids: readonly string[],
  cap = TOMBSTONE_CAP,
): string[] {
  if (ids.length === 0) return prev ?? []
  const next = [...(prev ?? [])]
  const seen = new Set(next)
  for (const id of ids) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    next.push(id)
  }
  return next.slice(-cap)
}

/** Persist blob version. v20 backfills `savedLink` on inbox rows that start with a URL. v19 folds person dated notes into `noteLog`. v18 parks note prose in `body` and mirrors `description` to `title`. */
export const TASK_STORE_PERSIST_VERSION = 20

/** False until persist finishes reading disk so mount-time list sync cannot persist seed tasks over the vault. Tests persist immediately. */
let taskPersistHydrated = typeof process !== "undefined" && !!process.env.VITEST

/**
 * Ids whose delete tombstones this tab just cleared (Transfer to log undo,
 * or a failed log write putting the row back). The vault union keeps every
 * tombstone it has ever seen, so a restore would otherwise be stripped on
 * the way to disk. Baked into the next persist payloads as `restoredTaskIds`
 * and not kept on the stored snapshot. A later write that tombstones the
 * same id again still wins.
 */
const clearedTaskTombstones = new Set<string>()

export function noteClearedTaskTombstones(ids: readonly string[]): void {
  for (const id of ids) {
    if (id) clearedTaskTombstones.add(id)
  }
  const extra = clearedTaskTombstones.size - TOMBSTONE_CAP
  if (extra > 0) {
    const iter = clearedTaskTombstones.values()
    for (let i = 0; i < extra; i++) {
      const next = iter.next().value
      if (next) clearedTaskTombstones.delete(next)
    }
  }
}

export function resetClearedTaskTombstones(): void {
  clearedTaskTombstones.clear()
}

/**
 * Link expansion, then membership rules, then a second link expansion.
 * Rule lists pick the item up after the link step has recorded any manual
 * removal, so a rule never undoes "take this off".
 */
function stageMembership(task: Task, previous: Task | undefined, lists: List[]): {
  afterLinks: Task
  afterJoin: Task
  afterMembership: Task
} {
  const afterLinks = applyListLinksToTask(task, previous, lists)
  const afterJoin = applyMembershipRulesToTask(afterLinks, lists, new Date())
  const afterMembership = afterJoin === afterLinks ? afterJoin : applyListLinksToTask(afterJoin, afterJoin, lists)
  return { afterLinks, afterJoin, afterMembership }
}

function withRestoredTaskTombstones<T>(value: T): T {
  if (clearedTaskTombstones.size === 0 || !value || typeof value !== "object" || !("state" in value)) return value
  const state = (value as { state?: unknown }).state
  if (!state || typeof state !== "object") return value
  return {
    ...(value as object),
    state: { ...(state as object), restoredTaskIds: [...clearedTaskTombstones] },
  } as T
}

// Create the store with persistence
export const useTaskStore = create<TaskState>()(
  persist(
    (set, get) => ({
      tasks: initialTasks,
      lists: initialLists,
      folders: [],
      removedTaskIds: [],
      removedListIds: [],
      removedFolderIds: [],
      priorityFormula: {
        urgencyWeight: 1,
        importanceWeight: 1,
        effortWeight: 1,
        cognitiveLoadWeight: 1,
      },
      priorityWeights: { ...DEFAULT_PRIORITY_WEIGHTS },

      addTask: (task, attribution) => {
        // Captured for the workflow-hooks dispatch after the state commit (only
        // set when the task was actually added — no-op when it already exists).
        const caller = resolveItemWriteAttribution(attribution)
        let added: Task | undefined
        let history: Omit<RuledHistoryInput, "lookup"> | undefined
        set((state) => {
          // Only add if the task doesn't already exist
          if (!state.tasks.some((t) => t.id === task.id)) {
            // Ensure dates are proper Date objects
            const taskWithDates = {
              ...task,
              createdAt: task.createdAt instanceof Date ? task.createdAt : new Date(task.createdAt),
              deadline: task.deadline
                ? task.deadline instanceof Date
                  ? task.deadline
                  : new Date(task.deadline)
                : undefined,
              scheduledDate: task.scheduledDate
                ? task.scheduledDate instanceof Date
                  ? task.scheduledDate
                  : new Date(task.scheduledDate)
                : undefined,
              completedDate: task.completed
                ? task.completedDate
                  ? task.completedDate instanceof Date
                    ? task.completedDate
                    : new Date(task.completedDate)
                  : new Date()
                : undefined,
              startedAt: task.startedAt
                ? task.startedAt instanceof Date
                  ? task.startedAt
                  : new Date(task.startedAt)
                : undefined,
            }
            // Apply item-type + list rules (e.g. "when purchased, set owned").
            const userSnapshot = syncTitleFromDescription(taskWithDates)
            const traced = applyItemRulesTrace(
              userSnapshot,
              state.lists,
              useItemTypeStore.getState().types,
              "create",
            )
            const staged = stageMembership(traced.item, undefined, state.lists)
            const archived = withArchiveListMembership(staged.afterMembership, staged.afterMembership, state.lists, state.folders)
            added = archived
            history = {
              create: true,
              item: archived,
              caller,
              userSnapshot,
              rules: traced.mutations,
              suggestions: traced.suggestions,
              afterRules: traced.item,
              afterLinks: staged.afterLinks,
              afterJoin: staged.afterJoin,
              afterMembership: staged.afterMembership,
              lists: state.lists,
            }
            return {
              tasks: [...state.tasks, archived],
              removedTaskIds: (state.removedTaskIds ?? []).filter((id) => id !== archived.id),
            }
          }
          return state
        })
        if (history) {
          recordRuledHistory({ ...history, lookup: { tasks: get().tasks, lists: get().lists } })
        }
        if (added) {
          dispatchItemMutation({ trigger: "create", itemId: added.id, after: added })
        }
      },

      updateTask: (updatedTask, patch, activity) => {
        const caller = resolveItemWriteAttribution(activity?.attribution)
        // Captured for the workflow-hooks dispatch after the state commit.
        let before: Task | undefined
        let after: Task | undefined
        let history: Omit<RuledHistoryInput, "lookup"> | undefined
        let didComplete = false
        let basePoints = 0
        set((state) => {
          const index = state.tasks.findIndex((t) => t.id === updatedTask.id)
          if (index !== -1) {
            // Award points when a task transitions to completed (regardless of
            // which screen completed it). Guarded so re-saving a completed task
            // doesn't double-award.
            const prev = state.tasks[index]
            updatedTask = noteTaskEstimate(prev, updatedTask)
            // Logged attributes (`keepLog`) keep each dated value: satisfaction over time, every "ran out" day.
            updatedTask = withAttributeLog(prev, updatedTask, state.lists, new Date())
            const justCompleted = !prev.completed && updatedTask.completed
            const justReopened = prev.completed && !updatedTask.completed
            // Phase 10: Done records the step level reached; reopening clears it.
            if (justCompleted && !updatedTask.tierReached && hasStepTiers(updatedTask)) {
              const level = levelReached(updatedTask, true)
              if (level !== "none") updatedTask = { ...updatedTask, tierReached: level }
            } else if (justReopened && updatedTask.tierReached) {
              updatedTask = { ...updatedTask, tierReached: undefined }
            }
            if (justCompleted) {
              basePoints = resolveCompletionPoints(updatedTask, state.lists, state.folders)
            }
            // Central completion-date stamp: every completion path goes through
            // updateTask, so bucketing "done today/this week/this month" by when
            // the work actually finished works regardless of which screen did it.
            // Respect an explicitly-provided completedDate (e.g. retroactive logs).
            const resolveCompletedDate = (): Date | undefined => {
              if (!updatedTask.completed) return undefined
              if (updatedTask.completedDate) {
                return updatedTask.completedDate instanceof Date
                  ? updatedTask.completedDate
                  : new Date(updatedTask.completedDate)
              }
              if (prev.completedDate) {
                return prev.completedDate instanceof Date ? prev.completedDate : new Date(prev.completedDate)
              }
              return new Date()
            }
            const completedDate = justReopened ? undefined : resolveCompletedDate()
            if (justCompleted && basePoints > 0) {
              usePointsStore
                .getState()
                .addPoints(updatedTask.id, basePoints, itemTitleOrUntitled(updatedTask, "Task"), completedDate ?? new Date())
            } else if (justReopened) {
              // Reopening takes back what the finish paid, on the day it paid. Only the Completion dialog's
              // Undo used to, so complete → uncheck → complete from any other screen paid twice.
              const paidOn = prev.completedDate
                ? prev.completedDate instanceof Date
                  ? prev.completedDate
                  : new Date(prev.completedDate)
                : new Date()
              const points = usePointsStore.getState()
              points.removePointsForTask(updatedTask.id, paidOn)
              points.removePointsForTask(reviewPointsTaskId(updatedTask.id), paidOn)
            } else if (prev.completed && updatedTask.completed && prev.completedDate && completedDate) {
              const previousFinish =
                prev.completedDate instanceof Date ? prev.completedDate : new Date(prev.completedDate)
              if (formatLocalDateKey(previousFinish) !== formatLocalDateKey(completedDate)) {
                const points = usePointsStore.getState()
                points.redatePoints(updatedTask.id, previousFinish, completedDate)
                points.redatePoints(reviewPointsTaskId(updatedTask.id), previousFinish, completedDate)
              }
            }
            // Ensure dates are proper Date objects
            const taskWithDates = {
              ...updatedTask,
              // Arrival / add time does not move forward. A missing clock is
              // left missing rather than stamped with this save.
              createdAt:
                keptCreatedAt(prev.createdAt, updatedTask.createdAt) ??
                (updatedTask.createdAt instanceof Date
                  ? updatedTask.createdAt
                  : new Date(updatedTask.createdAt)),
              captureOrigin: keptCaptureOrigin(prev.captureOrigin, updatedTask.captureOrigin),
              deadline: updatedTask.deadline
                ? updatedTask.deadline instanceof Date
                  ? updatedTask.deadline
                  : new Date(updatedTask.deadline)
                : undefined,
              scheduledDate: updatedTask.scheduledDate
                ? updatedTask.scheduledDate instanceof Date
                  ? updatedTask.scheduledDate
                  : new Date(updatedTask.scheduledDate)
                : undefined,
              completedDate,
              // The work window belongs to the completion, so re-opening drops it.
              startedAt:
                justReopened || !updatedTask.startedAt
                  ? undefined
                  : updatedTask.startedAt instanceof Date
                    ? updatedTask.startedAt
                    : new Date(updatedTask.startedAt),
            }
            didComplete = justCompleted
            // Apply item-type + list rules; rules that change attributes (e.g.
            // "when purchased, set owned") follow the item across all its lists.
            const userSnapshot = syncTitleFromDescription(taskWithDates, prev)
            const traced = applyItemRulesTrace(
              userSnapshot,
              state.lists,
              useItemTypeStore.getState().types,
              didComplete ? "complete" : "update",
              prev,
            )
            const staged = stageMembership(traced.item, prev, state.lists)
            // Lists gained after creation carry a join instant (Default sort "Date added to list").
            const archived = stampListAddedAt(
              prev,
              withArchiveListMembership(staged.afterMembership, prev, state.lists, state.folders),
              new Date(),
            )
            const stamped = withModifiedStamp(prev, archived)
            before = prev
            after = stamped
            history = {
              create: false,
              item: stamped,
              caller,
              ...(activity?.order ? { order: activity.order } : {}),
              ...(activity?.derivedFrom?.length ? { derivedFrom: activity.derivedFrom } : {}),
              previous: prev,
              userSnapshot,
              rules: traced.mutations,
              suggestions: traced.suggestions,
              afterRules: traced.item,
              afterLinks: staged.afterLinks,
              afterJoin: staged.afterJoin,
              afterMembership: staged.afterMembership,
              lists: state.lists,
            }
            const newTasks = [...state.tasks]
            newTasks[index] = stamped
            return { tasks: newTasks }
          }
          return state
        })
        if (history) {
          recordRuledHistory({ ...history, lookup: { tasks: get().tasks, lists: get().lists } })
        }
        if (after) {
          dispatchItemMutation({
            trigger: didComplete ? "complete" : "update",
            itemId: after.id,
            before,
            after,
            changedAttrs: diffChangedAttrs(before, after),
            // `commitItemEdit` passes the open patch through this same call.
            // Omitting it keeps every existing update event unchanged.
            ...(patch !== undefined ? { patch } : {}),
          })
          // Notify the global completion popup on every completion transition,
          // unless a batch path asked for quiet complete (no modal stack).
          if (didComplete && shouldEmitCompletionPopup()) {
            emitTaskCompleted({ taskId: after.id, basePoints, at: new Date() })
          }
        }
      },

      deleteTask: (id) => {
        const existed = get().tasks.some((task) => task.id === id)
        set((state) => ({
          tasks: state.tasks.filter((task) => task.id !== id),
          removedTaskIds: appendTombstoneIds(state.removedTaskIds, [id]),
        }))
        // G4: deleting an item a machine made in the last 14 days is that writer's No, unless a machine frame is open.
        if (existed) {
          try {
            const frame = peekItemWriteAttribution()
            const row = deleteReversal(listItemActivity(id), id, new Date().toISOString(), frame ? itemWriteActor(frame) : undefined)
            if (row) {
              recordReversals([row])
              noteCorrectedMachineWrites([row], frame ?? undefined)
            }
          } catch {}
        }
      },

      addItem: (item) => get().addTask(item),
      updateItem: (item) => get().updateTask(item),
      deleteItem: (id) => get().deleteTask(id),
      getItems: () => get().tasks,

      updatePriorityWeights: (weights) =>
        set(() => ({
          priorityWeights: weights,
        })),

      addList: (category) =>
        set((state) => {
          if (state.lists.some((c) => c.id === category.id)) return state
          return { lists: [...state.lists, category] }
        }),

      updateList: (updatedCategory) => {
        const audit = { before: [] as Task[], after: [] as Task[], lists: [] as List[], hit: false }
        set((state) => {
          const index = state.lists.findIndex((c) => c.id === updatedCategory.id)
          if (index !== -1) {
            const newCategories = [...state.lists]
            newCategories[index] = preserveLinkedTargetIds(updatedCategory, state.lists[index])
            // New or changed auto-add rules fill (or, with sync, trim) the list now.
            if (rulesChanged(state.lists[index], newCategories[index])) {
              const ruled = applyMembershipRulesToTasks(state.tasks, newCategories, new Date())
              if (ruled !== state.tasks) {
                const tasks = stampListAddedAtAll(state.tasks, applyListLinksToTasks(ruled, newCategories), new Date())
                audit.before = state.tasks
                audit.after = tasks
                audit.lists = newCategories
                audit.hit = true
                return { lists: newCategories, tasks }
              }
            }
            return { lists: newCategories }
          }
          return state
        })
        if (audit.hit) recordListMembershipHistory(audit.before, audit.after, audit.lists, "membership-rule")
      },

      deleteList: (id) =>
        set((state) => {
          const deleted = state.lists.find((c) => c.id === id)
          // Built-in Reminders list (`lib/reminders.ts` REMINDERS_LIST_ID). Not imported: that module uses this store.
          if (deleted?.id === "reminders" || deleted?.reminderList) return state
          // Built-in People I Know list (`lib/people-i-know.ts`). Not imported: that module uses this store.
          if (deleted?.id === "people-i-know" || deleted?.peopleList) return state
          // Built-in Instagram lists (`lib/instagram-lists.ts`). Not imported: that module uses this store.
          if (deleted?.id === "people-i-follow-on-instagram" || deleted?.instagramFollowingList) return state
          if (deleted?.id === "people-who-follow-me-on-instagram" || deleted?.instagramFollowersList) return state
          if (deleted?.instagramAnalysisList) return state
          // Re-parent any sublists onto the deleted category's parent (or root)
          // so deleting a mid-tree category never orphans its descendants.
          const newParentId = deleted?.parentListId
          const lists = stripListLinksForDeletedList(
            state.lists
              .filter((category) => category.id !== id)
              .map((category) =>
                category.parentListId === id
                  ? newParentId
                    ? { ...category, parentListId: newParentId }
                    : (() => {
                        const next = { ...category }
                        delete next.parentListId
                        return next
                      })()
                  : category,
              ),
            id,
          )
          return {
            lists,
            removedListIds: appendTombstoneIds(state.removedListIds, [id]),
          }
        }),

      applyListMembershipRules: (now) => {
        const audit = { before: [] as Task[], after: [] as Task[], lists: [] as List[], hit: false }
        set((state) => {
          const ruled = applyMembershipRulesToTasks(state.tasks, state.lists, now ?? new Date())
          if (ruled === state.tasks) return state
          const tasks = stampListAddedAtAll(state.tasks, applyListLinksToTasks(ruled, state.lists), new Date())
          audit.before = state.tasks
          audit.after = tasks
          audit.lists = state.lists
          audit.hit = true
          return { tasks }
        })
        if (audit.hit) recordListMembershipHistory(audit.before, audit.after, audit.lists, "membership-rule")
      },

      addListLink: (sourceListId, targetListId) => {
        const audit = { before: [] as Task[], after: [] as Task[], lists: [] as List[], hit: false }
        set((state) => {
          const lists = addListLinkToLists(state.lists, sourceListId, targetListId)
          if (lists === state.lists) return state
          const tasks = stampListAddedAtAll(state.tasks, applyListLinksToTasks(state.tasks, lists), new Date())
          if (tasks !== state.tasks) {
            audit.before = state.tasks
            audit.after = tasks
            audit.lists = lists
            audit.hit = true
          }
          return tasks === state.tasks ? { lists } : { lists, tasks }
        })
        if (audit.hit) recordListMembershipHistory(audit.before, audit.after, audit.lists, "list-link")
      },

      removeListLink: (sourceListId, targetListId) =>
        set((state) => {
          const lists = removeListLinkFromLists(state.lists, sourceListId, targetListId)
          return lists === state.lists ? state : { lists }
        }),

      setTasks: (incoming, opts) =>
        set((state) => {
          const tasks = stampListAddedAtAll(state.tasks, incoming, new Date())
          const tombstoneIds = opts?.tombstoneIds
          if (!tombstoneIds?.length) return { tasks }
          return {
            tasks,
            removedTaskIds: appendTombstoneIds(state.removedTaskIds, tombstoneIds),
          }
        }),
      setLists: (lists, opts) =>
        set((state) => {
          const tombstoneIds = opts?.tombstoneIds
          if (!tombstoneIds?.length) return { lists }
          return {
            lists,
            removedListIds: appendTombstoneIds(state.removedListIds, tombstoneIds),
          }
        }),
      clearAllData: () =>
        set(() => ({ tasks: [], lists: [], folders: [], removedTaskIds: [], removedListIds: [], removedFolderIds: [] })),
      addFolder: (folder) =>
        set((state) => {
          if (state.folders.some((f) => f.id === folder.id)) return state
          return { folders: [...state.folders, folder] }
        }),
      dedupeFolders: () =>
        set((state) => {
          const seen = new Set<string>()
          const deduped = state.folders.filter((f) => {
            if (seen.has(f.id)) return false
            seen.add(f.id)
            return true
          })
          return deduped.length === state.folders.length ? state : { folders: deduped }
        }),
      dedupeLists: () =>
        set((state) => {
          const seen = new Set<string>()
          const dedupedCategories = state.lists.filter((c) => {
            if (seen.has(c.id)) return false
            seen.add(c.id)
            return true
          })
          const dedupedFolders = state.folders.map((f) => ({
            ...f,
            listIds: [...new Set(f.listIds)],
          }))
          const categoriesChanged = dedupedCategories.length !== state.lists.length
          const foldersChanged = dedupedFolders.some(
            (f, i) => f.listIds.length !== state.folders[i]?.listIds.length,
          )
          return categoriesChanged || foldersChanged
            ? { lists: dedupedCategories, folders: dedupedFolders }
            : state
        }),
      updateFolder: (folder) => set((state) => {
        const index = state.folders.findIndex((f) => f.id === folder.id)
        if (index !== -1) {
          const newFolders = [...state.folders]
          newFolders[index] = folder
          return { folders: newFolders }
        }
        return state
      }),
      deleteFolder: (id) =>
        set((state) => ({
          folders: state.folders.filter((f) => f.id !== id),
          removedFolderIds: appendTombstoneIds(state.removedFolderIds ?? [], [id]),
        })),
      addListToFolder: (folderId, categoryId) => set((state) => {
        // Already filed: keep the same state so nothing re-renders or re-persists.
        // Module Lists sync calls this for every module list on each Lists mount.
        const target = state.folders.find((folder) => folder.id === folderId)
        if (!target || target.listIds.includes(categoryId)) return state
        const folders = state.folders.map((folder) =>
          folder.id === folderId && !folder.listIds.includes(categoryId)
            ? { ...folder, listIds: [...folder.listIds, categoryId] }
            : folder
        )
        return { folders }
      }),
      removeListFromFolder: (folderId, categoryId) => set((state) => {
        const target = state.folders.find((folder) => folder.id === folderId)
        if (!target || !target.listIds.includes(categoryId)) return state
        const folders = state.folders.map((folder) =>
          folder.id === folderId
            ? { ...folder, listIds: folder.listIds.filter((id) => id !== categoryId) }
            : folder
        )
        return { folders }
      }),
      setFolders: (folders) => set(() => ({ folders })),

      getByTag: (tag) => {
        const wanted = normalizeTag(tag)
        if (!wanted) return []
        return taskIndexOf(get().tasks).byTag.get(wanted) ?? []
      },

      getLinkedItems: (id, relation) => {
        const indexed = taskIndexOf(get().tasks)
        const source = indexed.byId.get(id)
        if (!source) return []
        const out: typeof source[] = []
        for (const link of source.links ?? []) {
          if (relation && link.relation !== relation) continue
          const target = indexed.byId.get(link.targetId)
          if (target) out.push(target)
        }
        return out
      },

      getBacklinks: (id, relation) => {
        const hits = taskIndexOf(get().tasks).backlinks.get(id) ?? []
        if (!relation) return hits
        return hits.filter((item) => (item.links ?? []).some((link) => link.targetId === id && link.relation === relation))
      },
    }),
    {
      name: persistKey("task-storage"),
      storage: {
        getItem: async (name) => {
          const value = await taskPersistStorage.getItem(name)
          // A capture that landed while this read was in flight has to be
          // allowed to write. The seed-overwrite guard only covers the wait.
          taskPersistHydrated = true
          return value
        },
        setItem: (name, value) => {
          if (!taskPersistHydrated) return
          return taskPersistStorage.setItem(name, withRestoredTaskTombstones(value))
        },
        removeItem: (name) => taskPersistStorage.removeItem(name),
      },
      merge: (persisted, current) => {
        const disk = (persisted ?? {}) as {
          tasks?: Task[]
          lists?: List[]
          removedTaskIds?: string[]
          removedListIds?: string[]
          folders?: Folder[]
          removedFolderIds?: string[]
        }
        const live = current.tasks ?? []
        const diskTasks = Array.isArray(disk.tasks) ? disk.tasks : []
        // A running copy that still holds an old wipe's tombstones must not
        // kill the rows of a restored disk copy on rehydrate.
        const liveTombs = tombstonesReplayMass(current, disk) ? { removedTaskIds: [], removedListIds: [] } : current
        const removed = new Set([...(disk.removedTaskIds ?? []), ...(liveTombs.removedTaskIds ?? [])])
        const byId = new Map(diskTasks.filter((task) => task?.id && !removed.has(task.id)).map((task) => [task.id, task]))
        for (const task of live) {
          if (!task?.id || byId.has(task.id) || SEED_TASK_IDS.has(task.id) || removed.has(task.id)) continue
          byId.set(task.id, task)
        }
        const removedLists = new Set([...(disk.removedListIds ?? []), ...(liveTombs.removedListIds ?? [])])
        const diskLists = Array.isArray(disk.lists) ? disk.lists : current.lists
        const lists = (Array.isArray(diskLists) ? diskLists : []).filter(
          (list) => list?.id && !removedLists.has(list.id),
        )
        const removedFolders = new Set([...(disk.removedFolderIds ?? []), ...(current.removedFolderIds ?? [])])
        const diskFolders = Array.isArray(disk.folders) ? disk.folders : current.folders
        const folders = (Array.isArray(diskFolders) ? diskFolders : []).filter(
          (folder) => folder?.id && !removedFolders.has(folder.id),
        )
        return {
          ...current,
          ...disk,
          tasks: [...byId.values()],
          lists,
          folders,
          removedTaskIds: [...removed].slice(-TOMBSTONE_CAP),
          removedListIds: [...removedLists].slice(-TOMBSTONE_CAP),
          removedFolderIds: [...removedFolders].slice(-TOMBSTONE_CAP),
        }
      },
      // Add version to handle schema changes
      version: TASK_STORE_PERSIST_VERSION,
      // Migrate function to handle old data
      migrate: (persistedState: any, version: number) => {
        if (version < 2) {
          // Convert string dates to Date objects for old data
          if (persistedState.tasks) {
            persistedState.tasks = persistedState.tasks.map((task: any) => ({
              ...task,
              createdAt: typeof task.createdAt === "string" ? new Date(task.createdAt) : task.createdAt,
              deadline: task.deadline && typeof task.deadline === "string" ? new Date(task.deadline) : task.deadline,
              scheduledDate:
                task.scheduledDate && typeof task.scheduledDate === "string"
                  ? new Date(task.scheduledDate)
                  : task.scheduledDate,
              // Add new fields with defaults
              rewardValue: task.rewardValue || 50,
              allowPartialCompletion: task.allowPartialCompletion || false,
              minimumChunkSize: task.minimumChunkSize || 15,
            }))
          }
          if (persistedState.categories) {
            persistedState.categories = persistedState.categories.map((category: any, index: number) => ({
              ...category,
              createdAt: typeof category.createdAt === "string" ? new Date(category.createdAt) : category.createdAt,
              order: category.order !== undefined ? category.order : index,
            }))
          }
        }
        if (version < 3) {
          // Add folders if missing
          if (!persistedState.folders) {
            persistedState.folders = []
          }
        }
        if (version < 4) {
          // Lists default to scheduleable so existing items keep appearing in
          // the Scheduler. (Legacy data still keys these as `categories`.)
          if (persistedState.categories) {
            persistedState.categories = persistedState.categories.map((category: any) => ({
              ...category,
              scheduleable: category.scheduleable !== undefined ? category.scheduleable : true,
            }))
          }
          // Folders gain default settings inherited by lists created inside them.
          if (persistedState.folders) {
            persistedState.folders = persistedState.folders.map((folder: any) => ({
              ...folder,
              scheduleable: folder.scheduleable !== undefined ? folder.scheduleable : true,
            }))
          }
        }
        if (version < 5) {
          persistedState = migratePersistedAttributes(persistedState)
        }
        if (version < 6) {
          const seen = new Set<string>()
          if (persistedState.categories) {
            persistedState.categories = persistedState.categories.filter((c: any) => {
              if (seen.has(c.id)) return false
              seen.add(c.id)
              return true
            })
          }
          if (persistedState.folders) {
            // Legacy data still keys folder membership as `categoryIds`; the
            // rename to `listIds` happens in the v9 step below.
            persistedState.folders = persistedState.folders.map((f: any) => ({
              ...f,
              categoryIds: [...new Set(f.categoryIds ?? [])],
            }))
          }
        }
        if (version < 7) {
          // Unified Item model (spec §5): backfill type/title/tags/links.
          persistedState = migrateTasksToItems(persistedState)
        }
        if (version < 8) {
          // Module platform foundation (Phase 0): additive, no-op transform.
          persistedState = migrateModulePlatform(persistedState)
        }
        if (version < 9) {
          // category→list migration. Rename persisted field keys to the new
          // in-memory vocabulary so existing localStorage/backups keep loading:
          //   List.parentCategoryId → parentListId
          //   Folder.categoryIds    → listIds
          //   Task.category         → stage
          //   Task.categories       → lists
          //   state.categories      → state.lists
          persistedState = migrateCategoryToList(persistedState)
        }
        if (version < 10) {
          persistedState = migrateStripKanbanListDisplays(persistedState)
        }
        if (version < 11) {
          // `title` becomes the field of record. Heals records whose
          // `description` drifted ahead of their mirrored `title`; never
          // clears `description`. See lib/migrations.ts.
          persistedState = migrateTitleAsFieldOfRecord(persistedState)
        }
        if (version < 12) {
          // Honest type on old rows: fill missing `type` only. Next Actions
          // or inbox → "task"; else "item". Never overwrite an explicit type.
          persistedState = migrateHonestItemTypes(persistedState)
        }
        if (version < 13) {
          // `status` held the lifecycle bucket (`clarified`, `inbox`, …) or
          // the word `completed`. Completion status is a different axis.
          persistedState = migrateLegacyStageStatus(persistedState)
        }
        if (version < 14) {
          // Folder Send-to-Scheduler defaults turn off. Lists already marked
          // schedulable stay in the Scheduler.
          persistedState = migrateScheduleableOptIn(persistedState)
        }
        if (version < 15) {
          // Module-created lists (itineraries) leave the Scheduler. A person
          // can turn Send to Scheduler back on. Other lists stay as they are.
          persistedState = migrateModuleListsOutOfScheduler(persistedState)
        }
        if (version < 16) {
          // Unfinished live assignments whose period has ended get an Undone
          // placement. The schedule fields stay.
          persistedState = migratePastAssignmentsToUndone(persistedState)
        }
        if (version < 17) {
          // Date inputs stored as UTC midnight move to local midnight of that
          // UTC date. Only the four schedule fields. Nothing is deleted.
          persistedState = migrateUtcMidnightScheduleDates(persistedState)
        }
        if (version < 18) {
          // Parked-note prose moves from description → body. description
          // becomes a pure title mirror. Search indexes body.
          persistedState = migrateParkedNoteBodyToField(persistedState)
        }
        if (version < 19) {
          // Person dated notes (personProfile.noteLog) fold into task.noteLog,
          // the Notes tab. Deduped by id; nothing is deleted.
          persistedState = migratePersonNoteLogs(persistedState)
        }
        if (version < 20) {
          // Inbox titles that start with a link move to Inbox → Links (`savedLink`).
          persistedState = migrateInboxLinkStarts(persistedState)
        }
        if (!Array.isArray(persistedState.removedTaskIds)) {
          persistedState.removedTaskIds = []
        }
        if (!Array.isArray(persistedState.removedListIds)) {
          persistedState.removedListIds = []
        }
        if (!Array.isArray(persistedState.removedFolderIds)) {
          persistedState.removedFolderIds = []
        }
        return persistedState
      },
      onRehydrateStorage: () => (state) => {
        taskPersistHydrated = true
        if (!state?.tasks?.length) return
        const stamped = stampUntypedOperations(state.tasks)
        if (stamped !== state.tasks) useTaskStore.setState({ tasks: stamped })
        // Attachment bytes leave the blob: `FileValue` data URLs first, then
        // pictures pasted into `image` / `multiimage` attributes. One 592KB PNG
        // in a custom attribute was filling the origin for every other vault.
        void migrateTaskFileValues(state.tasks)
          .then(async (files) => {
            const images = await migrateTaskImageAttributes(files.tasks)
            return { tasks: images.tasks, migrated: files.migrated + images.migrated }
          })
          .then(({ tasks, migrated }) => {
            if (migrated > 0) useTaskStore.setState({ tasks })
          })
      },
    },
  ),
)

registerPersistRehydrator(persistKey("task-storage"), () => useTaskStore.persist.rehydrate())

// Close names are read from this user's own People rows (`lib/close-names.ts`).
bindCloseNamesVault(() => useTaskStore.getState().tasks)

/**
 * Best-effort diff of the flexible `attributes` record between two task
 * snapshots, returning the ids of attributes whose values changed. Used only to
 * annotate workflow-hook events; shallow value comparison is sufficient.
 */
function diffChangedAttrs(before?: Task, after?: Task): string[] {
  const prev = before?.attributes ?? {}
  const next = after?.attributes ?? {}
  const ids = new Set<string>([...Object.keys(prev), ...Object.keys(next)])
  const changed: string[] = []
  for (const id of ids) {
    if (!shallowAttrEqual(prev[id], next[id])) changed.push(id)
  }
  return changed
}

function shallowAttrEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  // Cheap structural compare for arrays/objects (FileValue, string[], GoalValue).
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

/**
 * v9 — category→list rename. Maps legacy persisted field keys to the new
 * in-memory vocabulary so existing localStorage payloads and old backups keep
 * loading without data loss:
 *   List.parentCategoryId → parentListId
 *   Folder.categoryIds    → listIds
 *   Task.category         → stage
 *   Task.categories       → lists
 *   state.categories      → state.lists
 * Pure and defensive (operates on `any`); tolerates partial/legacy shapes.
 * Exported for migration unit tests.
 */
export function migrateCategoryToList(state: any): any {
  if (!state || typeof state !== "object") return state
  const renameList = (c: any) => {
    if (!c || typeof c !== "object") return c
    const { parentCategoryId, ...rest } = c
    return parentCategoryId !== undefined ? { ...rest, parentListId: parentCategoryId } : rest
  }
  const renameFolder = (f: any) => {
    if (!f || typeof f !== "object") return f
    const { categoryIds, ...rest } = f
    return categoryIds !== undefined ? { ...rest, listIds: categoryIds } : rest
  }
  const renameTask = (t: any) => {
    if (!t || typeof t !== "object") return t
    const { category, categories, ...rest } = t
    const out: any = { ...rest }
    if (category !== undefined) out.stage = category
    if (categories !== undefined) out.lists = categories
    return out
  }
  const next: any = { ...state }
  if (Array.isArray(state.categories)) next.lists = state.categories.map(renameList)
  delete next.categories
  if (Array.isArray(state.folders)) next.folders = state.folders.map(renameFolder)
  if (Array.isArray(state.tasks)) next.tasks = state.tasks.map(renameTask)
  return next
}

/**
 * v10 — Kanban is no longer a Lists-tab display mode (Modules workspace only).
 * Strip `"kanban"` from persisted `List.enabledDisplays`.
 */
export function migrateStripKanbanListDisplays(state: any): any {
  if (!state || typeof state !== "object") return state
  const lists = state.lists
  if (!Array.isArray(lists)) return state
  return {
    ...state,
    lists: lists.map((list: any) => {
      if (!list || typeof list !== "object" || !Array.isArray(list.enabledDisplays)) return list
      const enabledDisplays = sanitizeEnabledDisplays(list.enabledDisplays)
      if (!enabledDisplays) {
        const { enabledDisplays: _dropped, ...rest } = list
        return rest
      }
      return { ...list, enabledDisplays }
    }),
  }
}


// Kept-local scrub (`lib/keep-local.ts`): the model gate reads the items here without importing this store.
setKeptLocalReader(() => useTaskStore.getState().tasks)
