/**
 * lib/list-actions-bimby/press.ts — Run a list button on the selected items (browser)
 *
 * One press is one undo step (`runAsAction`), the same door as the Lists bulk edit: field and list changes through
 * `updateTask`, done and not done through the completion service, so points and finish stamps match a checkbox.
 */

import { peekUndoLabel, runAsAction, undoLastAction } from "@/lib/action-history"
import { useItemTypeStore } from "@/lib/item-type-store"
import { withItemWriteSource } from "@/lib/item-write-source"
import { completeTask, uncompleteTask } from "@/lib/services/completion-service"
import { useTaskStore } from "@/lib/task-store"
import type { SelectionEffect } from "@/lib/types"
import { completionOf, nextTask } from "./actions"

/** History reads "agent · List Actions BIMBY" on every item a press changes. */
export const LIST_ACTIONS_ATTRIBUTION = { surface: "agent", name: "List Actions BIMBY" } as const

/** Applies the effects to each item. `home` is what "this list" means. Returns the undo label and how many changed. */
export function pressButton(label: string, effects: readonly SelectionEffect[], itemIds: readonly string[], home: readonly string[]): { undo: string; changed: number } {
  const undo = `${label} (${itemIds.length})`
  let changed = 0
  runAsAction(undo, () => withItemWriteSource(LIST_ACTIONS_ATTRIBUTION, () => {
    const done = completionOf(effects)
    for (const id of itemIds) {
      const s = useTaskStore.getState()
      const t = s.tasks.find((x) => x.id === id)
      if (!t) continue
      const next = nextTask(t, effects, home, s.lists, useItemTypeStore.getState().types, new Date())
      let hit = next !== t
      if (hit) s.updateTask(next)
      if (done === true && !t.completed) hit = !!completeTask(id) || hit
      if (done === false && t.completed) hit = !!uncompleteTask(id) || hit
      if (hit) changed++
    }
  }))
  return { undo, changed }
}

/** Undo that press, if it is still the last step. */
export function undoPress(undo: string): boolean {
  return peekUndoLabel() === undo ? undoLastAction() : false
}
