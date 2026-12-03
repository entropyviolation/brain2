/**
 * lib/pen-merge-apply.ts — Run a pen merge across the stores that name pens.
 *
 * `useTimeTrackingStore.mergePens` rewrites pens and blocks (`lib/pen-merge.ts`).
 * This also repoints task clock links (`Task.penLinks`) and a running pen
 * clock (`usePenColorSessionStore`) from the dropped pen to the kept one, so
 * nothing is left pointing at a pen that no longer exists.
 */
import { runAsAction } from "@/lib/action-history"
import type { PenFace } from "@/lib/pen-merge"
import { usePenColorSessionStore } from "@/lib/pen-color-session-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"

export function mergePensEverywhere(scopeId: string, keepId: string, dropId: string, face?: PenFace): number {
  if (keepId === dropId) return 0
  return runAsAction("merge pens", () => {
    const moved = useTimeTrackingStore.getState().mergePens(scopeId, keepId, dropId, face)

    const tasks = useTaskStore.getState()
    for (const task of tasks.tasks) {
      if (!task.penLinks?.some((link) => link.penId === dropId)) continue
      const seen = new Set<string>()
      const penLinks = task.penLinks
        .map((link) => (link.penId === dropId ? { scopeId, penId: keepId } : link))
        .filter((link) => {
          const key = `${link.scopeId}:${link.penId}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
      tasks.updateTask({ ...task, penLinks })
    }

    const clock = usePenColorSessionStore.getState()
    if (clock.session?.penId === dropId) {
      const pen = useTimeTrackingStore
        .getState()
        .scopes.find((s) => s.id === scopeId)
        ?.pens.find((p) => p.id === keepId)
      clock.setSession({ ...clock.session, penId: keepId, title: pen?.name ?? clock.session.title })
    }
    return moved
  })
}
