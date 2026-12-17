/**
 * lib/graph-integrity/undo-apply.ts — Undo a run on today's vault (G6), then send what was built on it to recheck (G7)
 *
 * `planUndo` (`undo-run.ts`) says what to undo. `undoRun` writes it through `commitItemEdit` and `deleteTask` as one
 * new run and one Undo step. The person chose it, so it is a person write: a reversal inside the G4 window counts
 * as that writer's No, the same as undoing one filing by hand.
 *
 * G7, trace forward: before it writes, `madeFrom` (`lib/correct/plan.ts`, the Correct BIMBY's walk; no second walk)
 * finds every open record made from the run (rows whose `derivedFrom` names the run, its rows, or an item it made),
 * at any depth. Each gets a `recheck` note in the same Undo step. Nothing it finds is undone or deleted.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { formatLocalDateKey } from "@/lib/date-utils"
import { allItemActivity } from "@/lib/item-activity"
import { newItemWriteRunId, registerItemWriteSurface, withItemWriteSource, type ItemWriteAttribution } from "@/lib/item-write-source"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { readClaim, type SelfClaim } from "@/lib/modas/claim"
import { madeFrom, type ClaimChange, type ReasonLedger, type RecordLike } from "@/lib/correct/plan"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { planUndo, undoLine, type RunSelect, type UndoPlan } from "./undo-run"

registerItemWriteSurface({ id: "undo-run", label: "undo run" })

export interface UndoRunDone {
  plan: UndoPlan
  /** Records made from the run, now marked to recheck. */
  recheck: ClaimChange[]
  runId: string
  line: string
}

function nameOf(sel: RunSelect): string {
  return sel.writer ? `Undo ${sel.writer} run` : "Undo run"
}

/** The plan and what G7 would mark, without writing. */
export function previewUndo(sel: RunSelect, now = new Date()): { plan: UndoPlan; recheck: ClaimChange[]; line: string } {
  const tasks = useTaskStore.getState().tasks
  const all = allItemActivity()
  const plan = planUndo(all, tasks, sel)
  const recheck = traceForward(plan, tasks, all, sel, now)
  return { plan, recheck, line: lineOf(plan, recheck) }
}

function lineOf(plan: UndoPlan, recheck: readonly ClaimChange[]): string {
  return `${undoLine(plan)}${recheck.length ? ` ${recheck.length} record${recheck.length === 1 ? "" : "s"} built on it go back to recheck.` : ""}`
}

/** G7: open records made from the run, not the ones the undo itself changes. */
function traceForward(plan: UndoPlan, tasks: readonly Task[], all: ReturnType<typeof allItemActivity>, sel: RunSelect, now: Date): ClaimChange[] {
  if (!plan.seeds.length) return []
  const touched = new Set(plan.steps.map((s) => s.itemId))
  const claims = tasks
    .filter((t) => t.type === CLAIM_TYPE_ID)
    .map(readClaim)
    .filter((c): c is SelfClaim => !!c)
  const today = formatLocalDateKey(now)
  const note = `built on a ${sel.writer ?? "machine"} run undone ${today}`
  return madeFrom(plan.seeds, tasks as unknown as RecordLike[], all as ReasonLedger, claims, today, note).filter((c) => !touched.has(c.id))
}

/** Undo the selection now: one run, one Undo step. */
export function undoRun(sel: RunSelect, now = new Date()): UndoRunDone {
  const { plan, recheck } = previewUndo(sel, now)
  const runId = newItemWriteRunId(now.getTime())
  // A person write with its own run id. No `from`: an undo stands on nothing a later walk should follow.
  const by: ItemWriteAttribution = { surface: "undo-run", name: nameOf(sel), actor: "person", runId }
  if (!plan.steps.length && !recheck.length) return { plan, recheck, runId, line: lineOf(plan, recheck) }
  runAsAction(nameOf(sel), () =>
    withItemWriteSource(by, () => {
      const store = useTaskStore.getState()
      const deletes = new Set(plan.steps.filter((s) => s.kind === "delete").map((s) => s.itemId))
      const byItem = new Map<string, UndoPlan["steps"]>()
      for (const s of plan.steps) if (!deletes.has(s.itemId)) byItem.set(s.itemId, [...(byItem.get(s.itemId) ?? []), s])
      for (const [itemId, steps] of byItem) {
        const item = store.tasks.find((t) => t.id === itemId)
        if (!item) continue
        const patch: Partial<Task> = {}
        const unlist = new Set(steps.flatMap((s) => (s.kind === "unlist" ? [s.listId] : [])))
        const unlink = new Set(steps.flatMap((s) => (s.kind === "unlink" ? [s.targetId] : [])))
        const retype = steps.find((s) => s.kind === "retype")
        if (unlist.size) patch.lists = (item.lists ?? []).filter((l) => !unlist.has(l))
        if (unlink.size) patch.links = (item.links ?? []).filter((l) => !unlink.has(l.targetId))
        if (retype?.kind === "retype") patch.type = retype.back as Task["type"]
        if (Object.keys(patch).length) commitItemEdit(itemId, patch, by, "recorded")
      }
      for (const id of deletes) if (useTaskStore.getState().tasks.some((t) => t.id === id)) useTaskStore.getState().deleteTask(id)
      for (const c of recheck) {
        const item = useTaskStore.getState().tasks.find((t) => t.id === c.id)
        if (item) commitItemEdit(c.id, { attributes: { ...(item.attributes ?? {}), ...c.set } }, by, "recorded")
      }
    }),
  )
  return { plan, recheck, runId, line: lineOf(plan, recheck) }
}
