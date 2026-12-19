/**
 * lib/operation-bimby/tell-apply.ts — Write a conversational tell in one undo step
 *
 * `applyTodoTell` adds the to-dos a line named (skipping one already there),
 * keeps the line on the operation's Notes, and files a "by …" deadline when it
 * names a real day. `applyBudgetTell` corrects Budget rows the line names (paid
 * / free / expected), makes a row for a name it has not seen, and links the
 * budget list on the Lists panel. Both write through the task store the same
 * way `status-update-apply.ts` does.
 */
import { attachLatestUndoHooks, discardUndo, holdUndo, runAsAction } from "@/lib/action-history"
import { runWithoutCompletionPopup } from "@/lib/completion-events"
import { makeNoteEntry, notesNewestFirst } from "@/lib/item-notes"
import { itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { buildDeadlineItem, calendarEventForDeadline, deadlineDateKey, deadlineItems } from "@/lib/operation-deadlines"
import { readIdList } from "@/lib/operation-list-links"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { useEventStore } from "@/lib/event-store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { addOperationListTask, linkChild } from "@/components/Operations/operation-actions"
import { BUDGET_ATTR, budgetListId, ensureBudgetList } from "./status-update-apply"
import { sameTodoKey, type BudgetUpdate, type TodoTell } from "./tell"
import type { OpWorld } from "./world"

export interface FiledTell {
  text: string
  wrote: string[]
  undoLabel?: string
}

const SOURCE = { surface: "bim", name: "Operation BIMBY" } as const

export function applyTodoTell(world: OpWorld, tell: TodoTell, now = new Date()): FiledTell {
  const label = `Operation BIMBY: to-dos on ${world.title}`
  const store = () => useTaskStore.getState()
  const added: string[] = []
  const kept: string[] = []
  const eventsMade: string[] = []
  const existing = new Set(world.todos.filter((t) => !t.done).map((t) => sameTodoKey(t.title)))
  const undoHold = holdUndo(label)

  withItemWriteSource(SOURCE, () =>
    runWithoutCompletionPopup(() =>
      runAsAction(label, () => {
        for (const title of tell.todos) {
          const key = sameTodoKey(title)
          if (existing.has(key)) {
            kept.push(title)
            continue
          }
          if (addOperationListTask(world.id, title)) {
            added.push(title)
            existing.add(key)
          }
        }
        // The line, kept whole on the operation's Notes.
        const op = store().tasks.find((t) => t.id === world.id)
        if (op) {
          const entry = makeNoteEntry(tell.note, { now })
          if (entry && !(op.noteLog ?? []).some((r) => r.text === tell.note)) {
            store().updateTask({ ...op, noteLog: notesNewestFirst([...(op.noteLog ?? []), entry]) })
          }
        }
        // A "by …" deadline, when it names a real day.
        if (tell.target) {
          const have = deadlineItems(store().tasks, world.id).some((d) => sameTodoKey(itemTitle(d)) === sameTodoKey(tell.target!.name) && deadlineDateKey(d) === tell.target!.date)
          if (!have) {
            const built = buildDeadlineItem({ id: `dl-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, operationId: world.id, name: tell.target.name, date: tell.target.date, note: `From the Operation BIMBY: ${tell.target.said}.`, now })
            if (built) {
              store().addTask(built)
              linkChild(world.id, "related", built.id)
              const event = calendarEventForDeadline(built)
              if (event) {
                const events = useEventStore.getState()
                if (!events.events.some((e) => e.id === event.id)) {
                  events.addEvent(event)
                  eventsMade.push(event.id)
                }
              }
            }
          }
        }
      }),
    ),
  )

  if (!added.length && !kept.length && !tell.target) {
    discardUndo(label)
    return { text: "Nothing new to add.", wrote: [] }
  }
  undoHold.commit()
  // Undo restores items, not calendar events: the deadline's event goes with it.
  if (eventsMade.length) {
    attachLatestUndoHooks({ onUndo: () => { for (const id of eventsMade) useEventStore.getState().deleteEvent(id) } })
  }
  const lines: string[] = []
  if (added.length) lines.push(`Added ${added.length} to-do${added.length === 1 ? "" : "s"}: ${added.join("; ")}.`)
  if (kept.length) lines.push(`${kept.length === 1 ? "One was" : `${kept.length} were`} already on To do, so I kept ${kept.length === 1 ? "it" : "them"}.`)
  if (tell.target) lines.push(`Deadline: ${tell.target.name} (${tell.target.said}).`)
  lines.push("Your line is on its Notes as you said it. Undo takes it all back.")
  const wrote = [...(added.length ? [`To do (${added.length}): ${added.join("; ")}`] : []), ...(tell.target ? [`Deadline: ${tell.target.name}`] : [])]
  return { text: lines.join(" "), wrote, undoLabel: label }
}

export function applyBudgetTell(world: OpWorld, updates: BudgetUpdate[], now = new Date()): FiledTell {
  const label = `Operation BIMBY: budget on ${world.title}`
  const store = () => useTaskStore.getState()
  const budgetBefore = useTaskStore.getState().lists.some((l) => l.id === budgetListId(world.id))
  let changed = false
  const wrote: string[] = []
  const undoHold = holdUndo(label)

  withItemWriteSource(SOURCE, () =>
    runWithoutCompletionPopup(() =>
      runAsAction(label, () => {
        const op = store().tasks.find((t) => t.id === world.id)
        if (!op) return
        const list = ensureBudgetList(op)
        const rows = () => store().tasks.filter((t) => (t.lists ?? []).includes(list.id))
        for (const u of updates) {
          const attrs: Record<string, string | number> = {
            [BUDGET_ATTR.amount]: u.amount,
            ...(typeof u.low === "number" ? { [BUDGET_ATTR.low]: u.low } : {}),
            ...(typeof u.high === "number" ? { [BUDGET_ATTR.high]: u.high } : {}),
            [BUDGET_ATTR.status]: u.status,
          }
          const note = `${u.status === "paid" ? "Paid" : u.status === "free" ? "Free" : "Expected"}: ${u.said}`
          const have = rows().find((t) => sameTodoKey(itemTitle(t)) === sameTodoKey(u.name))
          if (have) {
            const next: Task = { ...have, attributes: { ...(have.attributes ?? {}), ...attrs } }
            const entry = makeNoteEntry(note, { now })
            if (entry && !(have.noteLog ?? []).some((r) => r.text === note)) next.noteLog = notesNewestFirst([...(have.noteLog ?? []), entry])
            store().updateTask(next)
            changed = true
            wrote.push(`Budget: ${u.name} → ${u.amount} (${u.status})`)
          } else {
            const entry = makeNoteEntry(note, { now })
            const row: Task = { id: `cost_${crypto.randomUUID()}`, description: u.name, type: "item", stage: "list", createdAt: now, completed: false, lists: [list.id], attributes: attrs, ...(entry ? { noteLog: [entry] } : {}) }
            store().addTask(row)
            linkChild(world.id, "related", row.id)
            changed = true
            wrote.push(`Budget: ${u.name}: ${u.amount} (${u.status})`)
          }
        }
        // The budget list on the Lists panel, when it was just made.
        const op2 = store().tasks.find((t) => t.id === world.id)
        if (op2 && store().lists.some((l) => l.id === budgetListId(world.id))) {
          const linked = readIdList(op2.attributes?.[OPERATION_ATTR.linkedListIds])
          if (!linked.includes(budgetListId(world.id))) {
            store().updateTask({ ...op2, attributes: { ...(op2.attributes ?? {}), [OPERATION_ATTR.linkedListIds]: [...linked, budgetListId(world.id)] } })
          }
        }
      }),
    ),
  )

  if (!changed) {
    discardUndo(label)
    return { text: "I could not file that against the budget.", wrote: [] }
  }
  undoHold.commit()
  // Undo restores items, not lists: a budget list this turn made goes with it.
  const madeBudget = !budgetBefore && useTaskStore.getState().lists.some((l) => l.id === budgetListId(world.id))
  if (madeBudget) {
    attachLatestUndoHooks({ onUndo: () => { useTaskStore.getState().deleteList(budgetListId(world.id)) } })
  }
  return { text: `Budget updated: ${wrote.map((w) => w.replace(/^Budget:\s*/, "")).join("; ")}. Undo takes it back.`, wrote, undoLabel: label }
}
