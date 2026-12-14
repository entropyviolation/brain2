/**
 * lib/head-list-bimby/run.ts — Lane `head-list`: a "<things> to <verb>:" list as To Dos, their operations, and a goal date
 *
 * Code only, so it works with LLM off. Every write is one undo step.
 * - "apps to launch: lighthouse film, moth parade site, brain2 (private beta)" → one To Do per thing ("Launch lighthouse film").
 *   A thing that names an operation you have puts its To Do on that operation. For the rest, one key offers to
 *   make an operation each; nothing is made until you tap it or say so (law 6 of `docs/BRAIN_MODEL_PLAN.md`).
 * - "make sure all of those have associated operations" → the operations made, each To Do linked to its own.
 * - "goal: launch all apps before my flight home for christmas" → the event's day read from your flights, calendar
 *   and To Dos (the same match as "when am I going home for Christmas?"), set as each To Do's deadline, and each put
 *   on your list of things to do before it (the closest list you have, else a new one). With no day found BIM asks
 *   once, and a bare day said next ("the 23rd") finishes it.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { createOperation, linkChild } from "@/components/Operations/operation-actions"
import { FLIGHT_TYPE_ID } from "@/lib/flight-types"
import { draftFromItem, flightTitle } from "@/lib/flight-bimby/file"
import { itemTitle, itemTitleOrUntitled } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { ensureOperationTaskList } from "@/lib/operation-lists"
import { OP_REL, isArchivedOperation, isOperation } from "@/lib/operations"
import { spellingFor } from "@/lib/ops-bimby/run"
import { clearedScheduleFields } from "@/lib/scheduling"
import { datedThings } from "@/lib/self-ask/run"
import { matchWhen, type Dated } from "@/lib/self-ask/answer"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { findDay } from "@/lib/ingest/bim-tell"
import { bareDay, coreName, opForThing, readGoalBefore, readHeadList, readOpsForThose, todoTitle, type GoalBefore } from "./read"

export interface HeadListReply {
  text: string
  route: string
  undoLabel?: string
  choices?: { label: string; text: string }[]
  evidence?: string[]
}

interface Kept {
  verb: string
  noun: string
  items: { thing: string; taskId: string; opId?: string }[]
  at: number
}

/** The last list filed. "Those", "them" and a goal's "all apps" mean it. */
let last: Kept | null = null
/** A goal whose day BIM asked for. */
let waitingGoal: { goal: GoalBefore; at: number } | null = null
export const KEPT_MS = 6 * 60 * 60_000
export const GOAL_WAIT_MS = 30 * 60_000

export function resetHeadListForTests(): void {
  last = null
  waitingGoal = null
}

const tasks = (): Task[] => useTaskStore.getState().tasks
const byId = (id: string) => tasks().find((t) => t.id === id) ?? null
const liveOps = () => tasks().filter((t) => isOperation(t) && !t.completed && !isArchivedOperation(t))
const write = <T>(label: string, fn: () => T): T => withItemWriteSource({ surface: "bim", name: "Head list BIMBY" }, () => runAsAction(label, fn))
const say = (text: string, route: string, extra: Partial<HeadListReply> = {}): HeadListReply => ({ text, route: `HEAD LIST · ${route} · code`, ...extra })
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const nice = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })

/** Put an existing To Do on an operation: its Tasks list and a has-part link, as `addOperationListTask` does for new ones. */
function joinOperation(taskId: string, opId: string): void {
  const list = ensureOperationTaskList(opId)
  const cur = byId(taskId)
  if (cur && list && !(cur.lists ?? []).includes(list.id)) useTaskStore.getState().updateTask({ ...cur, lists: [...(cur.lists ?? []), list.id] })
  linkChild(opId, OP_REL.hasPart, taskId)
}

function fileList(verb: string, noun: string, things: string[], now: Date): HeadListReply {
  const label = `BIM: ${noun} to ${verb}`
  const ops = liveOps()
  const rows: Kept["items"] = []
  const had: string[] = []
  write(label, () => {
    for (const thing of things) {
      const title = todoTitle(verb, thing)
      const op = opForThing(thing, ops, itemTitle)
      const open = tasks().find((t) => !t.completed && t.type !== "operation" && norm(itemTitleOrUntitled(t, "")) === norm(title))
      let id = open?.id
      if (open) had.push(title)
      else {
        const task = { ...createScheduledTodoTask({ description: title, period: "day", date: now }), ...clearedScheduleFields(), title, hiddenFromTodo: false } as Task
        useTaskStore.getState().addTask(task)
        id = task.id
      }
      if (op) joinOperation(id!, op.id)
      rows.push({ thing, taskId: id!, ...(op ? { opId: op.id } : {}) })
    }
  })
  last = { verb, noun, items: rows, at: now.getTime() }
  const linked = rows.filter((r) => r.opId)
  const missing = rows.filter((r) => !r.opId)
  const lines = [
    `On your To Do, ${rows.length} ${noun} to ${verb}:`,
    ...rows.map((r) => `• ${todoTitle(verb, r.thing)}${r.opId ? ` → on ${itemTitle(byId(r.opId)!)}` : ""}`),
  ]
  if (had.length) lines.push(`${had.length === 1 ? "One was" : `${had.length} were`} already on To Do, so I used ${had.length === 1 ? "it" : "them"}.`)
  if (missing.length) lines.push("", `No operation yet for ${missing.map((m) => coreName(m.thing)).join(", ")}. Make one for each?`)
  else if (linked.length) lines.push("", "Each is on its operation.")
  return say(lines.join("\n"), `to do ×${rows.length}${linked.length ? ` · ${linked.length} on operations` : ""}`, {
    undoLabel: label,
    ...(missing.length ? { choices: [{ label: `make ${missing.length} operation${missing.length === 1 ? "" : "s"}`, text: "make operations for those" }] } : {}),
    evidence: rows.map((r) => `${todoTitle(verb, r.thing)}${r.opId ? ` · operation ${itemTitle(byId(r.opId)!)}` : ""}`),
  })
}

function makeOps(kept: Kept, now: Date): HeadListReply {
  const label = `BIM: operations for ${kept.noun} to ${kept.verb}`
  const made: string[] = []
  const found: string[] = []
  write(label, () => {
    for (const row of kept.items) {
      if (row.opId && byId(row.opId)) continue
      if (!byId(row.taskId)) continue
      const have = opForThing(row.thing, liveOps(), itemTitle)
      const op = have ?? createOperation(spellingFor(coreName(row.thing)))
      ;(have ? found : made).push(itemTitle(op))
      joinOperation(row.taskId, op.id)
      row.opId = op.id
    }
  })
  kept.at = now.getTime()
  if (!made.length && !found.length) return say(`Each of those already has its operation: ${kept.items.map((r) => itemTitle(byId(r.opId!) ?? ({} as Task))).filter(Boolean).join(", ")}.`, "operations · all had one")
  const lines = [
    ...(made.length ? [`Made ${made.length} operation${made.length === 1 ? "" : "s"} in Operations: ${made.join(", ")}.`] : []),
    ...(found.length ? [`Linked to the one you had: ${found.join(", ")}.`] : []),
    "Each To Do is on its operation's Tasks now. Undo takes it back.",
  ]
  return say(lines.join("\n"), `operations · ${made.length} made`, { undoLabel: label })
}

/** Upcoming flights as dated rows, so "my flight home for christmas" finds one. */
function flightRows(now: Date): Dated[] {
  const today = iso(now)
  return tasks()
    .filter((t) => t.type === FLIGHT_TYPE_ID && !t.completed)
    .map(draftFromItem)
    .filter((d) => d.departDate && d.departDate >= today)
    .map((d) => ({ title: `Flight ${flightTitle(d)}`, date: d.departDate!, ...(d.departTime ? { start: d.departTime } : {}), from: "calendar" as const }))
}

/** The day of the event a goal names, from flights, the calendar and dated To Dos. */
export function eventDay(event: string, now: Date): Dated | null {
  return matchWhen(`going ${event}`, [...flightRows(now), ...datedThings(now)], now)[0] ?? null
}

/** The list for things before the event: one whose name says "before" and a word of the event, else a new one. */
function beforeList(event: string): { list: List; made: boolean } {
  const store = useTaskStore.getState()
  const words = norm(event).split(" ").filter((w) => w.length > 3 && !["home", "with", "from", "flight", "trip"].includes(w))
  const hit = store.lists.find((l) => {
    const n = norm(l.name)
    return /\b(?:before|pre)\b/.test(n) && (words.some((w) => n.includes(w)) || n.includes(norm(event)))
  })
  if (hit) return { list: hit, made: false }
  const list: List = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: `Before ${event}`.replace(/\bchristmas\b/i, "Christmas"), color: "#6B7280", createdAt: new Date() }
  store.addList(list)
  return { list, made: true }
}

/** The To Dos a goal is about: the list just filed when its verb or noun fits, else open To Dos that start with the verb. */
function goalScope(goal: GoalBefore, now: Date): Task[] {
  if (last && now.getTime() - last.at <= KEPT_MS && (last.verb === goal.verb || norm(goal.what).includes(norm(last.noun)))) {
    return last.items.map((r) => byId(r.taskId)).filter((t): t is Task => !!t && !t.completed)
  }
  const lead = new RegExp(`^${goal.verb}\\b`, "i")
  return tasks().filter((t) => !t.completed && t.type !== "operation" && lead.test(itemTitleOrUntitled(t, "")))
}

function applyGoal(goal: GoalBefore, day: Dated, now: Date, from: string): HeadListReply {
  const scope = goalScope(goal, now)
  if (!scope.length) return say(`I found ${day.title} on ${nice(day.date)}, but no open To Do to "${goal.what}". Send the list first ("${goal.verb} …: a, b, c").`, "goal · nothing to date")
  const label = `BIM: goal ${goal.what}`
  const [y, m, d] = day.date.split("-").map(Number)
  const due = new Date(y!, m! - 1, d!, 0, 0, 0)
  let listName = ""
  let made = false
  write(label, () => {
    const { list, made: fresh } = beforeList(goal.event)
    listName = list.name
    made = fresh
    for (const t of scope) {
      const cur = byId(t.id)
      if (!cur) continue
      useTaskStore.getState().updateTask({ ...cur, deadline: due, lists: [...new Set([...(cur.lists ?? []), list.id])] })
    }
  })
  waitingGoal = null
  return say(
    [
      `${day.title}: ${nice(day.date)}${day.start ? ` at ${day.start}` : ""} (${from}).`,
      `Due ${nice(day.date)} now, and on ${made ? "a new list, " : ""}${listName}:`,
      ...scope.map((t) => `• ${itemTitleOrUntitled(t)}`),
      "Undo takes it back.",
    ].join("\n"),
    `goal · ${scope.length} due`,
    { undoLabel: label, evidence: [`Event: ${day.title} on ${day.date} (${from})`, ...scope.map((t) => `To do: ${itemTitleOrUntitled(t)}`)] },
  )
}

/** The lane body. Null leaves the line for the next lane. */
export function tryHeadList(text: string, now = new Date()): HeadListReply | null {
  const t = text.trim()
  if (!t) return null
  if (waitingGoal && now.getTime() - waitingGoal.at > GOAL_WAIT_MS) waitingGoal = null
  if (waitingGoal && bareDay(t)) {
    const hit = findDay(t, now, "future")
    if (hit) return applyGoal(waitingGoal.goal, { title: waitingGoal.goal.event, date: hit.iso, from: "fact" }, now, "as you said")
  }
  const list = readHeadList(t)
  if (list) return fileList(list.verb, list.noun, list.things, now)
  if (readOpsForThose(t) && last && now.getTime() - last.at <= KEPT_MS) return makeOps(last, now)
  const goal = readGoalBefore(t)
  if (goal) {
    // "goal: … then … then …" with no "before" is the Operations BIMBY's phases; this is only a goal with a day.
    const inline = findDay(goal.event, now, "future")
    if (inline) return applyGoal(goal, { title: goal.event, date: inline.iso, from: "fact" }, now, "the day you said")
    const day = eventDay(goal.event, now)
    if (day) return applyGoal(goal, day, now, day.title.startsWith("Flight ") ? "your flights" : `your ${day.from}`)
    if (!goalScope(goal, now).length) return null
    waitingGoal = { goal, at: now.getTime() }
    return say(`I found nothing for ${goal.event} on your flights, calendar or To Do. What day is it? Say it ("the 23rd") and I'll set it as the due date and make the before list.`, "goal · asked")
  }
  return null
}
