/**
 * lib/item-expert-bimby/apply.ts — Write the proposals the person ticked onto the item
 *
 * One undo step, one `commitItemEdit` with surface `item-expert`, so the
 * item's history says the Item Expert wrote it. A note is dated now, or the day it is about when the card has one. A new
 * step goes under its parent, or at the end. A ticked step is finished the
 * way the step list finishes it (`finishStep`: a parent whose steps are all
 * done is done too). An attribute is set as text, or as a number when the
 * attribute is a number. A folder is added to `watchedFolders` from now, or
 * from 30 days back when `backfill` is on.
 */

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { formatLocalDateKey, formatLocalHhmm } from "@/lib/date-utils"
import { registerItemWriteSurface } from "@/lib/item-write-source"
import { resolveItemSchema } from "@/lib/item-types"
import { useItemTypeStore } from "@/lib/item-type-store"
import { finishStep } from "@/lib/next-step"
import { useTaskStore } from "@/lib/task-store"
import { addNestedStep } from "@/lib/todo-steps"
import type { AttributeValue, Task, WatchedFolder } from "@/lib/types"
import type { ExpertProposal } from "./propose"

registerItemWriteSurface({ id: "item-expert", label: "Item Expert BIMBY" })

export interface ApplyOptions {
  now?: Date
  /** Count folder changes from 30 days back instead of from now. */
  backfill?: boolean
  /** Activity pen for a new folder's Tracking blocks. */
  penId?: string
}

/** The item patch for these proposals. Pure, apart from reading the schema for an attribute's kind. */
export function proposalPatch(item: Task, picks: readonly ExpertProposal[], opts: ApplyOptions = {}): Record<string, unknown> {
  const now = opts.now ?? new Date()
  const patch: Record<string, unknown> = {}
  let steps = item.subtasks
  const notes = [...(item.noteLog ?? [])]
  const attrs: Record<string, AttributeValue> = { ...(item.attributes ?? {}) }
  const folders: WatchedFolder[] = [...(item.watchedFolders ?? [])]
  let n = 0
  for (const p of picks) {
    if (p.kind === "note" && p.text.trim()) {
      // A note about another day takes that day, as the Notes composer's Day does, and no clock (the clock was now, not then).
      const on = p.on && /^\d{4}-\d{2}-\d{2}$/.test(p.on) && p.on !== formatLocalDateKey(now) ? p.on : null
      notes.push({ id: `note-${now.getTime().toString(36)}-${(n++).toString(36)}`, date: on ?? formatLocalDateKey(now), ...(on ? {} : { time: formatLocalHhmm(now) }), text: p.text.trim() })
      patch.noteLog = notes
    } else if (p.kind === "add_step" && p.text.trim()) {
      steps = addNestedStep(steps, p.ref ?? null, { description: p.text.trim() })
      patch.subtasks = steps
    } else if (p.kind === "step_done" && p.ref) {
      steps = finishStep(steps, p.ref, undefined, now)
      patch.subtasks = steps
    } else if (p.kind === "attribute" && p.ref) {
      const def = resolveItemSchema(item, useTaskStore.getState().lists, useItemTypeStore.getState().types).find((d) => d.id === p.ref)
      // Files, images, item links, goals and formulas are not set from words.
      if (def && !["string", "number", "selection", "boolean", "datetime"].includes(def.type)) continue
      const asNumber = Number(p.text.replace(/[, ]/g, ""))
      attrs[p.ref] =
        def?.type === "boolean"
          ? /^(yes|true|done|on|1)$/i.test(p.text.trim())
          : (def?.type === "number" || typeof attrs[p.ref] === "number") && Number.isFinite(asNumber)
            ? asNumber
            : p.text.trim()
      patch.attributes = attrs
    } else if (p.kind === "watch_folder" && p.text.trim() && !folders.some((f) => f.path === p.text.trim())) {
      const since = opts.backfill ? new Date(now.getTime() - 30 * 86_400_000) : now
      folders.push({ path: p.text.trim(), since: since.toISOString(), ...(opts.penId ? { penId: opts.penId } : {}) })
      patch.watchedFolders = folders
    }
  }
  return patch
}

/** Apply the ticked proposals. Returns a short line for the chat. */
export function applyProposals(itemId: string, picks: readonly ExpertProposal[], opts: ApplyOptions = {}): { ok: boolean; message: string } {
  const item = useTaskStore.getState().tasks.find((t) => t.id === itemId)
  if (!item) return { ok: false, message: "The item is gone." }
  const patch = proposalPatch(item, picks, opts)
  if (!Object.keys(patch).length) return { ok: false, message: "Nothing to write." }
  try {
    runAsAction("Item Expert", () => commitItemEdit(itemId, patch, { surface: "item-expert", name: "Item Expert BIMBY" }))
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
  const count = (k: ExpertProposal["kind"]) => picks.filter((p) => p.kind === k).length
  const parts = [
    count("note") ? "a note" : "",
    count("add_step") ? `${count("add_step")} new step${count("add_step") === 1 ? "" : "s"}` : "",
    count("step_done") ? `${count("step_done")} step${count("step_done") === 1 ? "" : "s"} done` : "",
    count("attribute") ? `${count("attribute")} attribute${count("attribute") === 1 ? "" : "s"}` : "",
    count("watch_folder") ? "a watched folder" : "",
  ].filter(Boolean)
  return { ok: true, message: `Wrote ${parts.join(", ")}.` }
}
