/**
 * lib/filing-bimby/apply.ts — Write one accepted Filing BIMBY change (`file` effect)
 *
 * Tracking and Inbox filings are executor lines (`line` effects, `lib/stream-bimby/apply.ts`). The rest is
 * written here, reading the card's fields as they are at accept:
 * - `todo`: a To Do on its day (`due`), else this week; on a list, under a project, linked to items by name.
 * - `item`: found by title, or made on its list (made when missing); a note and links added.
 * - `note`: a dated row on the item's Notes log; the item is made on its list when there is none yet.
 * - `event`: an all-day event on its day, and the people linked from a note.
 * - `close`: an open to-do of that title checked off now.
 * Links are found by title when accepted, so the order you accept in does not matter, and an item accepted
 * later picks up a link to one accepted before. One undo step each (`runAsAction`).
 */
"use client"

import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { runAsAction } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { toLocalCalendarDate } from "@/lib/date-utils"
import { useEventStore } from "@/lib/event-store"
import { createListItem, itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { addLink } from "@/lib/links"
import { fieldValue, type Effect } from "@/lib/report-bimby/types"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"

const SOURCE = { surface: "llm-suggestion", name: "Filing BIMBY" } as const

export interface FilingApplied {
  ok: boolean
  message: string
}

const fail = (message: string): FilingApplied => ({ ok: false, message })
const pad = (n: number) => String(n).padStart(2, "0")
const norm = (s: string) => s.trim().toLowerCase().replace(/[’']/g, "'")

function live(id: string): Task | undefined {
  return useTaskStore.getState().tasks.find((t) => t.id === id)
}

/** An item whose title is this, newest first; a person matches on the first name too. */
export function itemNamed(title: string): Task | undefined {
  const want = norm(title)
  const tasks = useTaskStore.getState().tasks.filter((t) => !(t as { deleted?: boolean }).deleted)
  const exact = tasks.filter((t) => norm(itemTitle(t)) === want)
  if (exact.length) return exact[exact.length - 1]
  return tasks.find((t) => (t.personProfile || t.type === "person") && norm(itemTitle(t)).split(/\s+/)[0] === want)
}

function ensureList(name: string): List {
  const store = useTaskStore.getState()
  const hit = store.lists.find((l) => norm(l.name) === norm(name))
  if (hit) return hit
  const list = { id: `list-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, color: "#5b7a99", createdAt: new Date(), description: "Made by BIM's Filing BIMBY." } as List
  store.addList(list)
  return list
}

function noteRow(text: string, at: Date) {
  return { id: `fb-${at.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`, time: `${pad(at.getHours())}:${pad(at.getMinutes())}`, text }
}

/** Links to every item named in the field (" · " between titles) that exists now. Missing ones are said. */
function linkUp(task: Task, field: string): { task: Task; linked: string[]; missing: string[] } {
  const linked: string[] = []
  const missing: string[] = []
  let links = task.links
  for (const name of field.split(/\s*·\s*/).map((s) => s.trim()).filter(Boolean)) {
    const other = itemNamed(name)
    if (!other || other.id === task.id) {
      if (!other) missing.push(name)
      continue
    }
    links = addLink(links, "about", other.id, task.id)
    linked.push(itemTitle(other))
  }
  return { task: { ...task, links }, linked, missing }
}

function said(base: string, linked: string[], missing: string[]): string {
  return `${base}${linked.length ? `, linked to ${linked.join(", ")}` : ""}.${missing.length ? ` Not found yet to link: ${missing.join(", ")}.` : ""}`
}

function write(label: string, fn: () => FilingApplied): FilingApplied {
  return runAsAction(`Filing BIMBY: ${label}`, () => withItemWriteSource(SOURCE, fn))
}

function dueDate(raw: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim())
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null
}

function applyTodo(effect: Effect, now: Date): FilingApplied {
  const title = fieldValue(effect, "title").trim()
  if (!title) return fail("The to-do is empty.")
  const dueRaw = fieldValue(effect, "due")
  const due = dueRaw ? dueDate(dueRaw) : null
  if (dueRaw && !due) return fail("Due must look like 2026-12-07.")
  return write(`to do ${title}`, () => {
    let task = createScheduledTodoTask({ description: title, period: due ? "day" : "week", date: due ?? now, tier: fieldValue(effect, "priority") === "yes" ? "A" : "B" })
    const listName = fieldValue(effect, "list").trim()
    if (listName) task = { ...task, lists: [...(task.lists ?? []), ensureList(listName).id] }
    const under = fieldValue(effect, "under").trim()
    const parent = under ? itemNamed(under) : undefined
    if (parent) task = { ...task, parentTaskId: parent.id }
    const note = fieldValue(effect, "note").trim()
    if (note) task = { ...task, noteLog: [...(task.noteLog ?? []), noteRow(note, now)] }
    const up = linkUp(task, fieldValue(effect, "links"))
    useTaskStore.getState().addTask(up.task)
    return { ok: true, message: said(`To Do ${due ? `on ${toLocalCalendarDate(due)}` : "this week"}: ${title}${listName ? ` (${listName})` : ""}${parent ? `, under ${itemTitle(parent)}` : under ? ` (${under} not found, kept on its own)` : ""}`, up.linked, up.missing) }
  })
}

function applyItem(effect: Effect, now: Date, noteOnly: boolean): FilingApplied {
  const title = fieldValue(effect, "title").trim()
  if (!title) return fail("The item has no title.")
  const note = fieldValue(effect, "note").trim()
  if (noteOnly && !note) return fail("The note is empty.")
  return write(`${noteOnly ? "note on" : "item"} ${title}`, () => {
    const had = itemNamed(title)
    const listName = fieldValue(effect, "list").trim()
    const under = fieldValue(effect, "under").trim()
    const parent = under ? itemNamed(under) : undefined
    let task: Task = had ?? ({ ...createListItem(title, listName ? [ensureList(listName).id] : []), ...(parent ? { parentTaskId: parent.id } : {}) } as Task)
    if (note) task = { ...task, noteLog: [...(task.noteLog ?? []), noteRow(note, now)] }
    const up = linkUp(task, fieldValue(effect, "links"))
    if (had) useTaskStore.getState().updateTask(up.task)
    else useTaskStore.getState().addTask(up.task)
    const base = had ? `${noteOnly ? "Note kept on" : "Already had"} ${itemTitle(had)}${!noteOnly && note ? "; note added" : ""}` : `New item: ${title}${listName ? ` on ${listName}` : ""}${parent ? `, under ${itemTitle(parent)}` : ""}`
    return { ok: true, message: said(base, up.linked, up.missing) }
  })
}

function applyEvent(effect: Effect): FilingApplied {
  const title = fieldValue(effect, "title").trim()
  const day = dueDate(fieldValue(effect, "due"))
  if (!title) return fail("The event has no title.")
  if (!day) return fail("Due must look like 2026-12-07.")
  const note = fieldValue(effect, "note").trim()
  const people = fieldValue(effect, "links").trim()
  useEventStore.getState().addEvent({ id: `fb-ev-${Date.now().toString(36)}`, title, startTime: "18:00", endTime: "21:00", date: day, type: "event", isScheduled: true, isAllDay: true, description: [note, people ? `With: ${people}` : "", "From BIM chat."].filter(Boolean).join("\n") })
  return { ok: true, message: `On the calendar: ${title}, ${toLocalCalendarDate(day)}.` }
}

function applyClose(effect: Effect, now: Date): FilingApplied {
  const title = fieldValue(effect, "title").trim()
  const open = useTaskStore.getState().tasks.filter((t) => !t.completed && norm(itemTitle(t)) === norm(title))
  const hit = open[open.length - 1]
  if (!hit) return fail(`"${title}" is not an open to-do yet. Accept it on its own card first, or it is already done.`)
  runAsAction(`Filing BIMBY: done ${title}`, () => commitItemEdit(hit.id, { completed: true, completedDate: now, status: "completed" }, SOURCE))
  const note = fieldValue(effect, "note").trim()
  if (note) {
    const now0 = live(hit.id)
    if (now0) useTaskStore.getState().updateTask({ ...now0, noteLog: [...(now0.noteLog ?? []), noteRow(note, now)] })
  }
  return { ok: true, message: `Done: ${title}.` }
}

/** Apply one `file` effect with its current fields. Never throws. */
export function applyFilingEffect(effect: Effect, now = new Date()): FilingApplied {
  try {
    switch (fieldValue(effect, "as")) {
      case "todo":
        return applyTodo(effect, now)
      case "item":
        return applyItem(effect, now, false)
      case "note":
        return applyItem(effect, now, true)
      case "event":
        return applyEvent(effect)
      case "close":
        return applyClose(effect, now)
      default:
        return fail(`Not a filing: ${fieldValue(effect, "as") || "nothing"}.`)
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}
