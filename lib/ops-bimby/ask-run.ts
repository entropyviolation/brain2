/**
 * lib/ops-bimby/ask-run.ts — Lane `ops-ask`: questions and status updates about an operation you have
 *
 * Code only, so it works with LLM off. Runs before `notes`, so a question that names an operation is not answered
 * from an old note about it.
 * - "how much time have i spent on the lighthouse film?" adds up its time the way the Operations board does
 *   (`operationTimeContributors`: its tree, the pens named for it with their variants and child pens, and the items
 *   clocked on them), says each source, the days, and when it was last worked.
 * - "where am i with the lighthouse film?" says its stage, progress, what is still open (grouped by part), its last
 *   status note, and its time.
 * - "for the lighthouse film i need to redo the titles, add a dedication and submit, everything else is done" puts each
 *   on its To do, checks off every other open to-do and phase, and keeps the line on its Notes. One undo step.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { runWithoutCompletionPopup } from "@/lib/completion-events"
import { withCompleted } from "@/lib/completion-status"
import { itemTitle } from "@/lib/item-utils"
import { makeNoteEntry } from "@/lib/item-notes"
import { withItemWriteSource } from "@/lib/item-write-source"
import { getPhases, isOperation, isArchivedOperation } from "@/lib/operations"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { operationProgressPercent } from "@/lib/operation-card"
import { operationTime, type OperationTime } from "@/lib/operation-links"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { findOperationTaskList } from "@/lib/operation-lists"
import { formatDuration } from "@/lib/time-entries"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { addOperationListTask } from "@/components/Operations/operation-actions"
import { namedIn, readOpsQuestion, readOpsRanking, readOpsUpdate, type OpsUpdate } from "./ask"
import { nameKey } from "./read"
import { rememberOperation, type OpsReply } from "./run"

const tasks = (): Task[] => useTaskStore.getState().tasks
const byId = (id: string) => tasks().find((t) => t.id === id) ?? null
const say = (text: string, route: string, extra: Partial<OpsReply> = {}): OpsReply => ({ text, route: `OPS · ${route} · code`, ...extra })
const write = <T>(label: string, fn: () => T): T => withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () => runAsAction(label, fn))

function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

function daysAgo(key: string, now: Date): string {
  const [y, m, d] = key.split("-").map(Number)
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(y!, m! - 1, d!).getTime()) / 86_400_000)
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`
}

/** The operation's time, read the way the Operations board reads it. */
export function readTime(op: Task): OperationTime {
  const { entries, scopes } = useTimeTrackingStore.getState()
  return operationTime(op, tasks(), scopes, entries)
}

function timeLines(op: Task, t: OperationTime, now: Date): string[] {
  const title = itemTitle(op)
  if (t.total <= 0) {
    return [
      `${title}: no time logged yet.`,
      t.pens.length ? `It counts blocks painted with ${t.pens.map((p) => p.pen.name).join(", ")}, and none have any.` : "No Tracking pen is named for it, and it has no clock time.",
    ]
  }
  const first = t.days[0]
  const lastDay = t.days.at(-1)
  const lines = [
    `${title}: ${formatDuration(t.total)} in all, over ${t.days.length} day${t.days.length === 1 ? "" : "s"}${first && lastDay && first !== lastDay ? `, ${dayLabel(first)} to ${dayLabel(lastDay)}` : first ? `, on ${dayLabel(first)}` : ""}.`,
    ...(lastDay ? [`Last worked ${daysAgo(lastDay, now)}.`] : []),
    ...t.sources.map((s) => `- ${s.label}: ${formatDuration(s.minutes)}`),
  ]
  if (t.sources.reduce((n, s) => n + s.minutes, 0) > t.total) lines.push("A minute on two of these counts once in the total.")
  return lines
}

/** Open to-dos, "Titles — mockup" and "Titles — clean" said as "Titles: mockup, clean". */
function groupedTitles(list: readonly Task[], max = 8): string[] {
  const groups = new Map<string, string[]>()
  const order: string[] = []
  for (const t of list) {
    const title = itemTitle(t)
    const m = /^(.+?)\s+[—–-]\s+(.+)$/.exec(title)
    const key = m ? m[1]! : title
    if (!groups.has(key)) {
      groups.set(key, [])
      order.push(key)
    }
    if (m) groups.get(key)!.push(m[2]!)
  }
  const out = order.map((k) => (groups.get(k)!.length ? `${k}: ${groups.get(k)!.join(", ")}` : k))
  return out.length > max ? [...out.slice(0, max), `and ${out.length - max} more`] : out
}

function todosOf(op: Task): Task[] {
  const listId = findOperationTaskList(op, useTaskStore.getState().lists)?.id ?? null
  return collectOperationTodoTasks(op.id, tasks(), listId)
}

function statusAnswer(op: Task, now: Date): OpsReply {
  const title = itemTitle(op)
  const all = tasks()
  const todos = todosOf(op)
  const open = todos.filter((t) => !t.completed)
  const phases = getPhases(op.id, all)
  const phaseDone = phases.filter((p) => p.completed).length
  const percent = operationProgressPercent({ done: phaseDone, total: phases.length }, todos.length - open.length, todos.length)
  const stage = String(op.attributes?.[OPERATION_ATTR.stage] ?? "planning")
  const statusNote = [...(op.noteLog ?? [])].reverse().find((n) => /^status:/i.test(n.text ?? ""))
  const time = readTime(op)
  const lines = [
    `${title}: ${stage}, ${percent}% done (${todos.length - open.length} of ${todos.length} to-dos${phases.length ? `, ${phaseDone} of ${phases.length} phases` : ""}).`,
    ...(open.length ? ["Still open:", ...groupedTitles(open).map((s) => `- ${s}`)] : todos.length ? ["Nothing is open on its To do."] : []),
    ...(statusNote ? [`Last status you gave: ${statusNote.text.replace(/^status:\s*/i, "")}`] : []),
    time.total > 0 ? `${formatDuration(time.total)} logged; last worked ${daysAgo(time.days.at(-1)!, now)}.` : "No time logged yet.",
  ]
  return say(lines.join("\n"), "status", { show: { title, itemIds: [op.id] }, evidence: [`Operation: ${title}`, ...time.sources.map((s) => `${s.label}: ${formatDuration(s.minutes)}`)] })
}

function timeAnswer(op: Task, now: Date): OpsReply {
  const title = itemTitle(op)
  const time = readTime(op)
  return say(timeLines(op, time, now).join("\n"), "time", {
    show: { title, itemIds: [op.id] },
    evidence: [`Operation: ${title}`, ...time.pens.map((p) => `Pen: ${p.pen.name}${p.why === "linked" ? " (linked)" : p.why === "named" ? " (named for it)" : " (under a pen named for it)"}`), ...time.items.map((t) => `Item: ${itemTitle(t)}`)],
  })
}

function applyUpdate(op: Task, update: OpsUpdate, raw: string, now: Date): OpsReply {
  const title = itemTitle(op)
  const label = `BIM: status of ${title}`
  const added: string[] = []
  const kept: string[] = []
  const checked: Task[] = []
  let phasesChecked = 0
  // No completion popup per to-do (points and archive still run), as the Operation BIMBY tab does.
  runWithoutCompletionPopup(() => write(label, () => {
    const before = todosOf(op)
    const keep = new Set<string>()
    for (const what of update.todo) {
      const have = before.find((t) => !t.completed && nameKey(itemTitle(t)) === nameKey(what))
      if (have) {
        keep.add(have.id)
        kept.push(itemTitle(have))
        continue
      }
      const item = addOperationListTask(op.id, what)
      if (item) {
        keep.add(item.id)
        added.push(what)
      }
    }
    if (update.restDone) {
      const store = useTaskStore.getState()
      for (const t of before) {
        if (t.completed || keep.has(t.id)) continue
        const cur = byId(t.id)
        if (!cur) continue
        // "Everything else is done" says nothing of when: the time of telling, marked unknown.
        store.updateTask({ ...withCompleted(cur, true), completed: true, stage: "completed", completedDate: now, completedCertainty: "unknown" })
        checked.push(cur)
      }
      for (const ph of getPhases(op.id, tasks())) {
        if (ph.completed) continue
        store.updateTask({ ...withCompleted(ph, true), completed: true, stage: "completed", completedDate: now, completedCertainty: "unknown" })
        phasesChecked++
      }
    }
    const fresh = byId(op.id)
    const entry = makeNoteEntry(`Status: ${raw.trim()}`, { now })
    if (fresh && entry) useTaskStore.getState().updateTask({ ...fresh, noteLog: [...(fresh.noteLog ?? []), entry] })
  }))
  rememberOperation(op.id, now)

  const left = [...added, ...kept]
  const lines = [`${title}: ${left.length} left on its To do.`, ...left.map((t) => `- ${t}`)]
  if (kept.length) lines.push(`${kept.length === 1 ? "One was" : `${kept.length} were`} already there, so I kept ${kept.length === 1 ? "it" : "them"}.`)
  if (update.restDone) {
    lines.push(
      checked.length || phasesChecked
        ? `Checked off the rest${checked.length ? ` (${checked.length} to-do${checked.length === 1 ? "" : "s"})` : ""}${phasesChecked ? `${checked.length ? " and" : ""} ${phasesChecked} phase${phasesChecked === 1 ? "" : "s"}` : ""}:`
        : "Nothing else was open, so nothing was checked off.",
      ...groupedTitles(checked).map((s) => `- ${s}`),
    )
  }
  const openItems = readTime(op).items.filter((t) => !t.completed)
  if (update.restDone && openItems.length) lines.push(`${openItems.map(itemTitle).join(", ")} (clocked on its pens, not on its To do) is left as it was.`)
  lines.push("Your words are on its Notes as a status. Undo takes it all back.")
  return say(lines.join("\n"), update.restDone ? "status update · rest done" : "status update", {
    undoLabel: label,
    show: { title, itemIds: [op.id] },
    openItemId: op.id,
    evidence: [`Operation: ${title}`, ...added.map((a) => `To do added: ${a}`), ...checked.map((c) => `Checked: ${itemTitle(c)}`)],
  })
}

/**
 * Every operation's time, each counted as the Operations board counts it, biggest first ("most", "all") or smallest
 * first among those with any ("least"). Archived ones are in it, marked.
 */
function rankAnswer(all: readonly Task[], order: "most" | "least" | "all", now: Date): OpsReply {
  const rows = all.map((op) => ({ op, time: readTime(op) })).filter((r) => r.time.total > 0)
  if (!rows.length) {
    return say(
      all.length ? `None of your ${all.length} operation${all.length === 1 ? " has" : "s have"} any time logged yet.` : "You have no operations yet.",
      "time · ranked",
    )
  }
  rows.sort((a, b) => (order === "least" ? a.time.total - b.time.total : b.time.total - a.time.total))
  const top = rows[0]!
  const name = (op: Task) => `${itemTitle(op)}${isArchivedOperation(op) ? " (archived)" : ""}`
  const last = (t: OperationTime) => (t.days.length ? `, last ${daysAgo(t.days.at(-1)!, now)}` : "")
  const shown = rows.slice(0, 8)
  const lines = [
    order === "least"
      ? `Least time, of the ${rows.length} with any: ${name(top.op)}, ${formatDuration(top.time.total)}.`
      : `Most time: ${name(top.op)}, ${formatDuration(top.time.total)} over ${top.time.days.length} day${top.time.days.length === 1 ? "" : "s"}${last(top.time)}.`,
    "",
    ...shown.map((r, i) => `${i + 1}. ${name(r.op)}: ${formatDuration(r.time.total)}, ${r.time.days.length} day${r.time.days.length === 1 ? "" : "s"}${last(r.time)}`),
    ...(rows.length > shown.length ? [`and ${rows.length - shown.length} more with less.`] : []),
    ...(all.length > rows.length ? [`${all.length - rows.length} other operation${all.length - rows.length === 1 ? " has" : "s have"} no time logged.`] : []),
    "Counted as the Operations board counts it: its own clock and logs, pens named for it, and items clocked on them.",
  ]
  return say(lines.join("\n"), `time · ranked · ${order}`, {
    show: { title: "Operations by time", itemIds: shown.map((r) => r.op.id) },
    evidence: shown.map((r) => `${itemTitle(r.op)}: ${formatDuration(r.time.total)} (${r.time.sources.map((s) => `${s.label} ${formatDuration(s.minutes)}`).join("; ")})`),
  })
}

/** The lane body. Null leaves the line for the next lane. */
export function tryOpsAsk(text: string, now = new Date()): OpsReply | null {
  const all = tasks().filter((t) => isOperation(t))
  const ranking = readOpsRanking(text)
  if (ranking && !namedIn(text, all, itemTitle)) return rankAnswer(all, ranking, now)
  // A live operation wins a tie with an archived one by the same name.
  const ordered = [...all.filter((t) => !isArchivedOperation(t)), ...all.filter((t) => isArchivedOperation(t))]
  const named = namedIn(text, ordered, itemTitle)
  if (!named) return null
  const op = named.op
  const question = readOpsQuestion(text)
  if (question) {
    rememberOperation(op.id, now)
    return question === "time" ? timeAnswer(op, now) : statusAnswer(op, now)
  }
  const update = readOpsUpdate(text, named.at, named.end)
  return update ? applyUpdate(op, update, text, now) : null
}
