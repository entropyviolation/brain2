/**
 * components/Operations/panels/OperationDeadlinesPanel.tsx — Dated rows and calendar events
 *
 * Each deadline is an Item with a date, linked to the operation, and a
 * calendar event whose `taskId` is that item.
 */
"use client"

import { useEffect, useMemo, useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import { useEventStore } from "@/lib/event-store"
import { IsolatedInput } from "@/components/ui/isolated-text-field"
import {
  buildDeadlineItem,
  calendarEventForDeadline,
  deadlineDateKey,
  deadlineEventId,
  deadlineItems,
  deadlineNote,
} from "@/lib/operation-deadlines"
import type { Task } from "@/lib/types"
import { linkChild, unlinkChild } from "../operation-actions"

function newId(): string {
  return `due_${crypto.randomUUID()}`
}

function syncEvent(item: Task) {
  const event = calendarEventForDeadline(item)
  if (!event) return
  const store = useEventStore.getState()
  if (store.events.some((row) => row.id === event.id)) store.updateEvent(event)
  else store.addEvent(event)
}

export function OperationDeadlinesPanel({
  operation,
  onOpenItem,
}: {
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  const tasks = useTaskStore((s) => s.tasks)
  const rows = useMemo(() => deadlineItems(tasks, operation.id), [tasks, operation.id])
  const [name, setName] = useState("")
  const [date, setDate] = useState("")
  const [note, setNote] = useState("")
  const rowKey = rows.map((row) => `${row.id}:${row.title}:${deadlineDateKey(row)}:${deadlineNote(row)}`).join("|")

  useEffect(() => {
    for (const row of rows) syncEvent(row)
  }, [rowKey, rows])

  const add = () => {
    const item = buildDeadlineItem({
      id: newId(),
      operationId: operation.id,
      name,
      date,
      note,
    })
    if (!item) return
    useTaskStore.getState().addTask(item)
    linkChild(operation.id, "related", item.id)
    syncEvent(item)
    setName("")
    setDate("")
    setNote("")
  }

  const patch = (row: Task, next: { name?: string; date?: string; note?: string }) => {
    const title = (next.name ?? row.title ?? "").trim() || "Deadline"
    const on = next.date !== undefined ? next.date : deadlineDateKey(row)
    const built = buildDeadlineItem({
      id: row.id,
      operationId: operation.id,
      name: title,
      date: on,
      note: next.note !== undefined ? next.note : deadlineNote(row),
      now: row.createdAt,
    })
    if (!built) return
    useTaskStore.getState().updateTask({ ...row, ...built, id: row.id, createdAt: row.createdAt })
    syncEvent({ ...row, ...built, id: row.id })
  }

  const remove = (id: string) => {
    unlinkChild(operation.id, "related", id)
    useTaskStore.getState().deleteTask(id)
    useEventStore.getState().deleteEvent(deadlineEventId(id))
  }

  return (
    <div className="ops-panel">
      <div className="ops-deck">
        <div className="ops-deck-head">Deadlines</div>
        <p className="ops-hint">A date on the calendar for this operation. Not a to-do titled deadline.</p>
        {rows.length === 0 ? (
          <p className="ops-hint">No deadlines yet.</p>
        ) : (
          <ul className="ops-res-list">
            {rows.map((row) => (
              <li key={row.id} className="ops-res">
                <div className="ops-res-head">
                  {onOpenItem ? (
                    <button type="button" className="ops-item-hit ops-res-name" data-no95="" onClick={() => onOpenItem(row.id)}>
                      {row.title}
                    </button>
                  ) : (
                    <span className="ops-res-name">{row.title}</span>
                  )}
                  <button type="button" className="ops-btn ops-icon-btn" aria-label={`Remove ${row.title}`} onClick={() => remove(row.id)}>
                    ×
                  </button>
                </div>
                <IsolatedInput
                  value={row.title || ""}
                  onCommit={(value) => patch(row, { name: value })}
                  aria-label={`Name for ${row.title}`}
                  className="ops-input"
                />
                <input
                  className="ops-input"
                  type="date"
                  value={deadlineDateKey(row)}
                  aria-label={`Date for ${row.title}`}
                  onChange={(e) => patch(row, { date: e.target.value })}
                />
                <IsolatedInput
                  value={deadlineNote(row)}
                  onCommit={(value) => patch(row, { note: value })}
                  placeholder="Note"
                  aria-label={`Note for ${row.title}`}
                  className="ops-input"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ops-add-row">
        <input className="ops-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Deadline name" />
        <input className="ops-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Deadline date" />
        <input className="ops-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" aria-label="Deadline note" />
        <button type="button" className="ops-btn ops-btn-default ops-keycap is-primary" data-no95="" onClick={add} disabled={!name.trim() || !date}>
          Add
        </button>
      </div>
    </div>
  )
}
