/**
 * lib/operation-deadlines.ts — Deadlines as dated Items and calendar events
 *
 * A deadline is an Item with a date, linked to the operation. The same row
 * is a calendar event (`taskId` is the item). It is not a to-do whose title
 * says "deadline".
 */
import type { CalendarEvent, Task } from "@/lib/types"
import { itemTitle } from "@/lib/item-utils"

export const DEADLINE_ATTR = {
  forOperation: "deadlineFor",
  on: "deadlineOn",
  note: "deadlineNote",
} as const

/** Steel, not a warm accent. The calendar can still color it. */
const DEADLINE_EVENT_COLOR = "#3d5a73"

export function deadlineEventId(itemId: string): string {
  return `op-deadline-${itemId}`
}

/** `YYYY-MM-DD`, or null when the string is not that calendar day. */
export function parseDeadlineDate(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return `${match[1]}-${match[2]}-${match[3]}`
}

export function deadlineDateFromKey(key: string): Date | null {
  const parsed = parseDeadlineDate(key)
  if (!parsed) return null
  const [year, month, day] = parsed.split("-").map(Number)
  return new Date(year, month - 1, day)
}

export function isDeadlineItem(task: Pick<Task, "attributes">, operationId: string): boolean {
  return task.attributes?.[DEADLINE_ATTR.forOperation] === operationId
}

export function deadlineDateKey(task: Pick<Task, "attributes">): string {
  const raw = task.attributes?.[DEADLINE_ATTR.on]
  return typeof raw === "string" ? raw : ""
}

export function deadlineNote(task: Pick<Task, "attributes">): string {
  const raw = task.attributes?.[DEADLINE_ATTR.note]
  return typeof raw === "string" ? raw : ""
}

export function deadlineItems(tasks: readonly Task[], operationId: string): Task[] {
  return tasks
    .filter((task) => isDeadlineItem(task, operationId))
    .slice()
    .sort((a, b) => {
      const ad = deadlineDateKey(a) || "9999-99-99"
      const bd = deadlineDateKey(b) || "9999-99-99"
      if (ad !== bd) return ad < bd ? -1 : 1
      return (a.title || "").localeCompare(b.title || "")
    })
}

export interface DeadlineItemInput {
  id: string
  operationId: string
  name: string
  date: string
  note?: string
  now?: Date
}

/** Null when `date` is not a real calendar day. */
export function buildDeadlineItem(input: DeadlineItemInput): Task | null {
  const date = parseDeadlineDate(input.date)
  if (!date) return null
  const name = input.name.trim() || "Deadline"
  const note = input.note?.trim() ?? ""
  return {
    id: input.id,
    title: name,
    description: name,
    type: "item",
    stage: "clarified",
    createdAt: input.now ?? new Date(),
    completed: false,
    lists: [],
    tags: [],
    links: [],
    attributes: {
      [DEADLINE_ATTR.forOperation]: input.operationId,
      [DEADLINE_ATTR.on]: date,
      ...(note ? { [DEADLINE_ATTR.note]: note } : {}),
    },
  }
}

/** The calendar row for this deadline Item. Null when the date is missing. */
export function calendarEventForDeadline(item: Pick<Task, "id" | "title" | "description" | "attributes">): CalendarEvent | null {
  const date = deadlineDateFromKey(deadlineDateKey(item))
  if (!date) return null
  const note = deadlineNote(item)
  return {
    id: deadlineEventId(item.id),
    title: itemTitle(item) || "Deadline",
    date,
    startTime: "00:00",
    endTime: "23:59",
    type: "event",
    taskId: item.id,
    isScheduled: true,
    isAllDay: true,
    description: note,
    color: DEADLINE_EVENT_COLOR,
  }
}
