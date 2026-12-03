/**
 * lib/recap-bimby/apply.ts — Write one accepted Recap change through the app's own doors
 *
 * Tracking rows through the Tracking store (`updateEntry`, `removeEntry`, `layerEntries`), a habit cell through
 * the Habits BIMBY's `applyProposals`, a To Do through `commitItemEdit`, a note through the Day Log BIMBY's
 * `amendDayLog`. Each is one undo step (`runAsAction`). Fields are read as they are at accept time, so an
 * edit on the card is honored. Never throws.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { parseLocalDate } from "@/lib/date-utils"
import { amendDayLog } from "@/lib/day-log-bimby/run"
import { applyProposals } from "@/lib/habit-helper/accept"
import type { Proposal } from "@/lib/habit-helper/types"
import { useHabitsStore } from "@/lib/habits-store"
import { withItemWriteSource } from "@/lib/item-write-source"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { parseDateTime } from "@/lib/report-bimby/time"
import { fieldValue, type Effect } from "@/lib/report-bimby/types"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { TimeEntry } from "@/lib/time-entries"
import { TaskType } from "@/lib/types"

export interface Applied {
  ok: boolean
  message: string
}

const fail = (message: string): Applied => ({ ok: false, message })
const SOURCE = { surface: "llm-suggestion", name: "Recap BIMBY" }

/** "15:30" → 930; "24:00" → 1440. Null when it is not a clock. */
export function minOf(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim())
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return Number(m[2]) < 60 && v <= 1440 ? v : null
}

const penByName = (scopeId: string, name: string) => {
  const scope = useTimeTrackingStore.getState().scopes.find((s) => s.id === scopeId)
  return scope?.pens.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase())
}

function applyEdit(effect: Effect): Applied {
  const tt = useTimeTrackingStore.getState()
  const entry = tt.entries.find((e) => e.id === effect.ref)
  if (!entry) return fail("That row is gone: it was changed or removed since the recap. Ask for the recap again.")
  const start = minOf(fieldValue(effect, "start"))
  const end = minOf(fieldValue(effect, "end"))
  if (start === null || end === null) return fail("Start and end must look like 15:30.")
  const instant = entry.kind === "instant" || entry.endMin <= entry.startMin
  if (!instant && end <= start) return fail("The end must be after the start.")
  const penName = fieldValue(effect, "pen")
  const pen = penName ? penByName(entry.scopeId, penName) : undefined
  if (penName && !pen) return fail(`No pen called “${penName}” on that view.`)
  const patch: Partial<Omit<TimeEntry, "id">> = {
    startMin: start,
    endMin: instant ? start : end,
    ...(pen && pen.id !== entry.penId ? { penId: pen.id, secondaryPenIds: (entry.secondaryPenIds ?? []).filter((id) => id !== pen.id) } : {}),
    ...(entry.precision === "estimated" ? { precision: undefined } : {}),
  }
  runAsAction(`Recap: edit block`, () => withItemWriteSource(SOURCE, () => useTimeTrackingStore.getState().updateEntry(entry.id, patch)))
  const after = useTimeTrackingStore.getState().entries.find((e) => e.id === entry.id)
  if (!after || after.startMin !== patch.startMin) return fail("The Tracking store did not keep the change.")
  return { ok: true, message: `Saved: ${fieldValue(effect, "start")}–${fieldValue(effect, "end")}${pen ? ` on ${pen.name}` : ""}.` }
}

function applyDelete(effect: Effect): Applied {
  const entry = useTimeTrackingStore.getState().entries.find((e) => e.id === effect.ref)
  if (!entry) return fail("That row is already gone.")
  runAsAction(`Recap: remove block`, () => withItemWriteSource(SOURCE, () => useTimeTrackingStore.getState().removeEntry(entry.id)))
  return useTimeTrackingStore.getState().entries.some((e) => e.id === entry.id) ? fail("The Tracking store kept the row.") : { ok: true, message: "Removed." }
}

function applyAdd(effect: Effect): Applied {
  const date = fieldValue(effect, "date").trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Day must look like 2026-11-30.")
  const scope = useTimeTrackingStore.getState().scopes.find((s) => s.name === fieldValue(effect, "view"))
  if (!scope) return fail("Pick a view.")
  const pen = penByName(scope.id, fieldValue(effect, "pen"))
  if (!pen) return fail(`No ${scope.name} pen called “${fieldValue(effect, "pen")}”. Pick one that exists.`)
  const start = minOf(fieldValue(effect, "start"))
  const end = minOf(fieldValue(effect, "end"))
  if (start === null || end === null || end <= start) return fail("Start and end must look like 15:30, the end after the start.")
  const note = fieldValue(effect, "note").trim()
  const ids = runAsAction(`Recap: add ${pen.name}`, () =>
    withItemWriteSource(SOURCE, () =>
      useTimeTrackingStore.getState().layerEntries([
        {
          date,
          scopeId: scope.id,
          penId: pen.id,
          startMin: start,
          endMin: end,
          generatedBy: { kind: "llm", id: `recap-bimby:${effect.id}` },
          notes: `Created from the Recap BIMBY.${note ? ` ${note}` : ""}`,
        } as Omit<TimeEntry, "id">,
      ]),
    ),
  )
  return ids.length ? { ok: true, message: `Added ${pen.name} ${fieldValue(effect, "start")}–${fieldValue(effect, "end")}.` } : fail("Nothing was painted.")
}

function applyHabit(effect: Effect): Applied {
  const day = fieldValue(effect, "day")
  const task = useHabitsStore.getState().tasks.find((t) => t.id === effect.ref)
  if (!task) return fail("That habit is gone.")
  if (!parseLocalDate(day)) return fail("Day must look like 2026-11-30.")
  const done = fieldValue(effect, "done") === "yes"
  const amount = Number(fieldValue(effect, "amount"))
  const yesno = task.type === TaskType.BOOLEAN
  const text = task.type === TaskType.TEXT
  if (done && !yesno && !text && !(Number.isFinite(amount) && amount > 0)) return fail("Type an amount above 0.")
  const write = yesno ? { completed: done } : text ? (done ? { text: fieldValue(effect, "name") || "done" } : { text: "" }) : { value: done ? amount : 0 }
  const p: Proposal = { id: effect.id, kind: "set", habitId: task.id, habit: task.name, day, from: "", to: done ? "done" : "not done", write, words: effect.reasoning[0] ?? "" }
  const res = runAsAction(`Recap: ${task.name} ${day}`, () => applyProposals([p], { noteOf: () => effect.reasoning[0]?.replace(/^You said: /, "") ?? "Recap BIMBY" }))
  return res.wrote.length ? { ok: true, message: `${task.name} on ${day}: ${done ? "done" : "not done"}.` } : fail(res.message)
}

function applyTodo(effect: Effect): Applied {
  const done = fieldValue(effect, "done") === "yes"
  const at = parseDateTime(fieldValue(effect, "at"))
  if (done && Number.isNaN(at)) return fail("When must look like 2026-11-30T15:30.")
  try {
    runAsAction(`Recap: To Do ${done ? "finished" : "open"}`, () =>
      commitItemEdit(effect.ref!, done ? { completed: true, completedDate: new Date(at), status: "completed" } : { completed: false, completedDate: undefined }, SOURCE),
    )
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
  return { ok: true, message: done ? `Finished at ${fieldValue(effect, "at").replace("T", " ")}.` : "Open again." }
}

function applyDayNote(effect: Effect): Applied {
  const date = fieldValue(effect, "date").trim()
  const text = fieldValue(effect, "text").trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Day must look like 2026-11-30.")
  if (!text) return fail("The words are empty.")
  void amendDayLog(date, text, "bim", { llm: useBimLlmMode.getState().on })
  return { ok: true, message: `Kept on the ${date} Day Log; it is rebuilding.` }
}

/** Apply one Recap effect. Never throws. */
export function applyRecapEffect(effect: Effect): Applied {
  try {
    switch (effect.kind) {
      case "entry-edit":
        return applyEdit(effect)
      case "entry-delete":
        return applyDelete(effect)
      case "entry-add":
        return applyAdd(effect)
      case "habit-cell":
        return applyHabit(effect)
      case "todo-done":
        return applyTodo(effect)
      case "day-note":
        return applyDayNote(effect)
      default:
        return fail("Not a Recap change.")
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}
