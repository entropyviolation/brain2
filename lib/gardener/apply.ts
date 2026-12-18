/**
 * lib/gardener/apply.ts — Write accepted tidy-ups, as one Undo step
 *
 * The only place a tidy-up is written. `rememberWorld` snapshots the world first (tasks included), so one Undo
 * puts every item back. Lists, folders, and the delete tombstones are not in that snapshot, so the step also
 * carries `onUndo` / `onRedo` hooks that swap them. Item writes go through the write door (`commitItemEdit`)
 * with attribution `{ surface: "agent", name: "Gardener" }`, order `recorded` (the person said yes), and
 * `derivedFrom` `gardener:<tidy-up id>` on the ledger line. A merge's
 * discarded items leave through `deleteTask`, which tombstones them as the Lists merge does. A tidy-up whose
 * items or lists are gone since the night pass is skipped, never guessed at.
 */
"use client"

import { attachLatestUndoHooks, discardUndo, peekUndoSeq, rememberWorld } from "@/lib/action-history"
import { commitItemEdit, itemEditPatchBetween } from "@/lib/commit-item-edit"
import { buildMergedItem, defaultItemMergePlan, retargetTasksForItemMerge } from "@/lib/item-merge"
import { applyListMerge, defaultMergePlan } from "@/lib/list-merge"
import { addLink } from "@/lib/links"
import { sameAsMerge } from "@/lib/graph/formulation"
import { formatLocalDateKey } from "@/lib/date-utils"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { useTaskStore } from "@/lib/task-store"
import { withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import type { List, Task } from "@/lib/types"
import type { TidyUp } from "./types"

export const GARDENER_WRITE: ItemWriteAttribution = { surface: "agent", name: "Gardener" }

export interface ApplyResult {
  applied: string[]
  /** Ids whose items or lists were gone, or that changed nothing. */
  skipped: string[]
}

/** What a Gardener write stands on (law 2): the tidy-up it came from, whose id names the items and lists it read. */
export function gardenerReasons(t: TidyUp): string[] {
  return [`gardener:${t.id}`]
}

function commitDiff(before: Task, after: Task, why: readonly string[]): void {
  const patch = itemEditPatchBetween(before, after)
  delete patch.modifiedAt
  if (Object.keys(patch).length) commitItemEdit(before.id, patch, GARDENER_WRITE, "recorded", why)
}

function applyOne(t: TidyUp, now: Date): boolean {
  const store = useTaskStore.getState()
  const why = gardenerReasons(t)
  const byId = new Map(store.tasks.map((x) => [x.id, x]))
  switch (t.kind) {
    case "merge-items": {
      const items = [t.survivorId, ...t.discardedIds].map((id) => byId.get(id))
      if (items.some((x) => !x)) return false
      const plan = defaultItemMergePlan(items as Task[], store.lists)
      if (!plan) return false
      const merged = buildMergedItem(store.tasks, plan)
      if (!merged) return false
      commitDiff(byId.get(t.survivorId)!, merged, why)
      const retargeted = retargetTasksForItemMerge(store.tasks, plan)
      store.tasks.forEach((before, i) => {
        const after = retargeted[i]!
        if (after !== before && before.id !== t.survivorId && !plan.discardedIds.includes(before.id)) commitDiff(before, after, why)
      })
      // Inside the Gardener's frame, so the merge's own deletes are not read as the person reverting (G4).
      withItemWriteSource(GARDENER_WRITE, () => {
        for (const id of plan.discardedIds) useTaskStore.getState().deleteTask(id)
      })
      return true
    }
    case "merge-lists": {
      const ordered = [t.survivorId, ...t.discardedIds].map((id) => store.lists.find((l) => l.id === id))
      if (ordered.some((l) => !l)) return false
      const plan = defaultMergePlan(ordered as List[], store.folders)
      if (!plan) return false
      const next = applyListMerge({ lists: store.lists, folders: store.folders, tasks: store.tasks }, plan)
      store.tasks.forEach((before, i) => {
        if (next.tasks[i] !== before) commitDiff(before, next.tasks[i]!, why)
      })
      useTaskStore.getState().setLists(next.lists, { tombstoneIds: plan.discardedIds })
      useTaskStore.getState().setFolders(next.folders)
      return true
    }
    case "file": {
      const item = byId.get(t.itemId)
      if (!item || !store.lists.some((l) => l.id === t.listId) || item.lists?.includes(t.listId)) return false
      commitItemEdit(item.id, { lists: [...(item.lists ?? []), t.listId] }, GARDENER_WRITE, "recorded", why)
      return true
    }
    case "link-group": {
      const hub = byId.get(t.hubId)
      const members = t.memberIds.filter((id) => id !== t.hubId && byId.has(id))
      if (!hub || !members.length) return false
      let links = hub.links
      for (const id of members) links = addLink(links, t.relation, id, hub.id)
      if (links === (hub.links ?? [])) return false
      commitItemEdit(hub.id, { links }, GARDENER_WRITE, "recorded", why)
      return true
    }
    case "link": {
      const item = byId.get(t.sourceId)
      if (!item || !byId.has(t.targetId)) return false
      const merged = sameAsMerge(item, t.relation, byId.get(t.targetId), formatLocalDateKey(new Date()))
      if (merged) {
        commitItemEdit(item.id, { links: merged.survivor.links }, GARDENER_WRITE, "recorded", why)
        commitItemEdit(t.targetId, { attributes: merged.retired.attributes }, GARDENER_WRITE, "recorded", why)
        return true
      }
      const links = addLink(item.links, t.relation, t.targetId, item.id)
      if (links === (item.links ?? [])) return false
      commitItemEdit(item.id, { links }, GARDENER_WRITE, "recorded", why)
      return true
    }
    case "unlink": {
      const item = byId.get(t.sourceId)
      if (!item) return false
      const links = item.links ?? []
      const id = String(t.linkId)
      // A gone target: take every edge that still points at it, not only the one id.
      const targetGone = !byId.has(t.targetId)
      const next = links.filter((l) => String(l.id) !== id && !(targetGone && l.targetId === t.targetId))
      if (next.length === links.length) return !links.some((l) => String(l.id) === id || (targetGone && l.targetId === t.targetId))
      commitItemEdit(item.id, { links: next }, GARDENER_WRITE, "recorded", why)
      return true
    }
    case "retire-list": {
      if (!store.lists.some((l) => l.id === t.listId && !l.archived)) return false
      store.setLists(store.lists.map((l) => (l.id === t.listId ? { ...l, archived: true, archivedAt: now.toISOString() } : l)))
      return true
    }
    case "retire-project": {
      if (!byId.has(t.itemId)) return false
      commitItemEdit(t.itemId, { attributes: { [OPERATION_ATTR.stage]: "paused" } }, GARDENER_WRITE, "recorded", why)
      return true
    }
  }
}

/**
 * Apply tidy-ups as one Undo step labelled `label`. Returns which were written. An empty accept pushes nothing.
 */
export function applyTidyUps(tidyUps: readonly TidyUp[], label = "Gardener tidy-ups", now = new Date()): ApplyResult {
  const result: ApplyResult = { applied: [], skipped: [] }
  if (!tidyUps.length) return result

  const before = useTaskStore.getState()
  const prior = { lists: before.lists, folders: before.folders, removedTaskIds: before.removedTaskIds, removedListIds: before.removedListIds }
  const seqBefore = peekUndoSeq()
  rememberWorld(label)
  const pushed = peekUndoSeq() !== seqBefore

  for (const t of tidyUps) {
    try {
      if (applyOne(t, now)) result.applied.push(t.id)
      else result.skipped.push(t.id)
    } catch (e) {
      console.warn("[gardener] apply", t.id, e)
      result.skipped.push(t.id)
    }
  }

  if (pushed && !result.applied.length) {
    discardUndo(label)
    return result
  }
  const after = useTaskStore.getState()
  const later = { lists: after.lists, folders: after.folders, removedTaskIds: after.removedTaskIds, removedListIds: after.removedListIds }
  if (pushed) {
    attachLatestUndoHooks({
      onUndo: () => useTaskStore.setState(prior),
      onRedo: () => useTaskStore.setState(later),
    })
  }
  return result
}
