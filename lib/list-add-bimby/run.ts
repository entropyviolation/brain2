/**
 * lib/list-add-bimby/run.ts — The List Add BIMBY: file one thing on the lists and To Do days a BIM line names
 *
 * Lane `list-add`. Code only; with LLM on, BIM chat mends the title's spelling first (`tidyTodos`). One task is
 * made (or an open one with the same words is amended), put on every list named and on the To Do day, marked
 * ASAP when you said so, with its counted steps, and your words as a dated note. One undo step.
 */

import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { runAsAction } from "@/lib/action-history"
import { skipListIdsFor } from "@/lib/bim-flow/vault-search"
import { toLocalCalendarDate } from "@/lib/date-utils"
import { matchTask } from "@/lib/dump-bimby/match"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { todoPeriodKey, withTodoCommitment } from "@/lib/todo-commitment"
import type { ItemNoteEntry, Subtask, Task } from "@/lib/types"
import { nameTokens, readListAdd, type AddAsk, type AddTarget, type NamedList } from "./parse"

export interface ListAddDeps {
  lists: () => NamedList[]
  tasks: () => readonly Task[]
  add: (t: Task) => void
  update: (t: Task) => void
}

const storeDeps: ListAddDeps = {
  lists: () => useTaskStore.getState().lists,
  tasks: () => useTaskStore.getState().tasks,
  add: (t) => useTaskStore.getState().addTask(t),
  update: (t) => useTaskStore.getState().updateTask(t),
}

/** Lists you can file to: not the app's own To Do windows ("To do 12/1", "To Do - Dec 1, 2026") or system lists. */
export function fileableLists(lists: NamedList[]): NamedList[] {
  const skip = skipListIdsFor(lists)
  return lists.filter((l) => !skip.has(l.id) && !l.id.startsWith("na-") && !/^to ?do\s*[-·]?\s*(?:week of|\d|[a-z]{3,9}\s+\d)/i.test(l.name.trim()))
}

/** The read against the live lists. Null when the line is not a filing. */
export function readFromStore(text: string, deps: ListAddDeps = storeDeps): AddAsk | null {
  const sizes = new Map<string, number>()
  for (const t of deps.tasks()) for (const id of t.lists ?? []) sizes.set(id, (sizes.get(id) ?? 0) + 1)
  return readListAdd(text, fileableLists(deps.lists()), { sizes })
}

export interface ListAddReply {
  text: string
  route: string
  kind: "todo-today"
  undoLabel: string
  taskId: string
}

const pad = (n: number) => String(n).padStart(2, "0")
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]

function stepsOf(ask: AddAsk, now: Date): Subtask[] {
  const stamp = now.getTime().toString(36)
  return ask.steps.map((s, i) => ({
    id: `st-${stamp}-${i + 1}`,
    description: s.label,
    completed: s.done,
    ...(s.done ? { completedAt: now } : {}),
  }))
}

function targetLine(t: AddTarget, ask: AddAsk): string {
  if (t.kind === "todo") return `• To Do ${t.label}${ask.urgent ? " (ASAP, required)" : ""}`
  if (t.kind === "list") {
    // Say which list it went to when the name you said was not its name.
    const exact = nameTokens(t.said).join(" ") === nameTokens(t.name).join(" ")
    return `• ${t.name}${exact ? "" : ` (closest to “${t.said}”)`}`
  }
  return ""
}

/** File the thing. `title` is the one to keep (BIM chat may have mended its spelling). */
export function fileListAdd(ask: AddAsk, now: Date, said: string, deps: ListAddDeps = storeDeps): ListAddReply {
  const title = ask.title
  const todo = ask.targets.find((t): t is Extract<AddTarget, { kind: "todo" }> => t.kind === "todo")
  const lists = ask.targets.filter((t): t is Extract<AddTarget, { kind: "list" }> => t.kind === "list")
  const missing = ask.targets.filter((t) => t.kind === "missing")
  const day = todo ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + todo.offset) : now
  const open = deps.tasks().filter((t) => !t.completed && t.type !== "person" && t.type !== "log" && !!itemTitle(t))
  const hit = matchTask(title, open.map((t) => ({ id: t.id, name: itemTitle(t) })))
  const old = hit ? open.find((t) => t.id === hit.id) : undefined
  const label = `BIM: add ${title}`
  const entry: ItemNoteEntry = {
    id: `la_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    text: said,
  }
  let taskId = old?.id ?? ""
  runAsAction(label, () => {
    const fresh = createScheduledTodoTask({ description: title, period: "day", date: day, tier: ask.urgent ? "A+" : "A" })
    if (!todo) delete fresh.scheduledDate
    const base: Task = old ?? { ...fresh, title }
    let next: Task = {
      ...base,
      lists: [...new Set([...(base.lists ?? []), ...lists.map((l) => l.ids[0]!)])],
      ...(todo ? { scheduledDate: toLocalCalendarDate(day), hiddenFromTodo: false } : {}),
      ...(ask.urgent ? { urgency: Math.max(base.urgency ?? 0, 5), importance: Math.max(base.importance ?? 0, 5) } : {}),
      ...(ask.steps.length && !base.subtasks?.length ? { subtasks: stepsOf(ask, now) } : {}),
      noteLog: [...(base.noteLog ?? []), entry],
    }
    if (todo) next = withTodoCommitment(next, "day", todoPeriodKey("day", day), { required: ask.urgent, prioritized: !ask.urgent })
    if (old) deps.update(next)
    else deps.add(next)
    taskId = next.id
  })

  const lines: string[] = []
  const filed = ask.targets.filter((t) => t.kind !== "missing")
  lines.push(old ? `“${itemTitle(old)}” was already open, so I put that one on:` : `Added “${title}”${ask.urgent ? ", marked ASAP" : ""}, to:`)
  for (const t of filed) lines.push(targetLine(t, ask))
  if (ask.steps.length && !old?.subtasks?.length) {
    const steps = ask.steps.map((s) => `${s.label}${s.done ? " (done)" : s.almost ? " (almost done)" : ""}`)
    lines.push("", `Steps: ${steps.join(", ")}.`)
    const almost = ask.steps.filter((s) => s.almost).length
    const left = ask.steps.filter((s) => !s.done && !s.almost).length
    if (almost) lines.push(`Nearly through ${almost === 1 ? "the first one" : `${WORDS[almost] ?? almost} of them`}; ${WORDS[left] ?? left} more after ${almost === 1 ? "it" : "those"}.`)
    else if (ask.steps.some((s) => s.done)) lines.push(`${WORDS[left] ?? left} to go.`.replace(/^./, (c) => c.toUpperCase()))
  }
  for (const m of missing) lines.push("", `No list matches “${m.said}”, so it is not on one by that name. I did not make a new list.`)
  lines.push("", "Your words are kept as a note on it. Send undo to reverse it.")
  const count = filed.length
  return {
    text: lines.join("\n"),
    route: `LIST ADD · ${count} place${count === 1 ? "" : "s"}${old ? " · amended" : ""} · code`,
    kind: "todo-today",
    undoLabel: label,
    taskId,
  }
}

/** Read and file in one go, with no spelling pass. Tests and Telegram-free callers use this. */
export function tryListAdd(text: string, now: Date, deps: ListAddDeps = storeDeps): ListAddReply | null {
  const ask = readFromStore(text, deps)
  return ask ? fileListAdd(ask, now, text, deps) : null
}
