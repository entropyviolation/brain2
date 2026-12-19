/**
 * lib/operation-bimby/status-update-apply.ts — File a status update onto one operation
 *
 * The plan from `status-update.ts`, written in one undo step:
 *   - done lines tick the open to-dos they plainly name (noon that day, estimated)
 *     with the line on the to-do's notes; a to-do named only in part gets a note;
 *   - a done line that says it did not finish puts Status: Blocked on its to-do;
 *   - next, still-needed and later lines become to-dos, each under a phase named
 *     for its section, in the order said; a to-do already there gets the note
 *     and joins the phase instead of getting a twin;
 *   - a risk or "check this first" line is a note on the step it is about;
 *   - costs are rows on the operation's Budget list (an `item` per cost, with
 *     amount, low, high, cadence, kind and status), linked on its Lists panel;
 *   - the Brief (living status) and pinned Info are rewritten from the update,
 *     and what they said before is kept on the notes;
 *   - one row goes on the activity log for the day, listing what got done;
 *   - the whole paste is kept on the notes word for word, decisions each as their own note.
 * Saying it again adds nothing.
 */

import { attachLatestUndoHooks, discardUndo, holdUndo, runAsAction } from "@/lib/action-history"
import { runWithoutCompletionPopup } from "@/lib/completion-events"
import { withCompleted } from "@/lib/completion-status"
import { makeNoteEntry, notesNewestFirst } from "@/lib/item-notes"
import { itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { readIdList } from "@/lib/operation-list-links"
import { readExtraPanelIds } from "@/lib/operation-extra-panels"
import { ensureOperationTaskList, OPERATIONS_FOLDER_ID } from "@/lib/operation-lists"
import { OPERATION_ATTR, resolveOperationPanels, sortOperationPanelIds } from "@/lib/operation-types"
import { getPhases, OP_REL } from "@/lib/operations"
import { buildDeadlineItem, calendarEventForDeadline, deadlineDateKey, deadlineItems } from "@/lib/operation-deadlines"
import { useEventStore } from "@/lib/event-store"
import { TASK_STATUS_ATTR } from "@/lib/ops-bimby/task-status"
import { useTaskStore } from "@/lib/task-store"
import { minutesToTimeString } from "@/lib/time-entries"
import type { AttributeDefinition, FieldEstimate, List, Task, TimeLogEntry } from "@/lib/types"
import { addOperationListTask, addPhase, addPhaseStep, linkChild } from "@/components/Operations/operation-actions"
import { BUDGET_ATTR, budgetListId, FROM_UPDATE, planStatusUpdate, readStatusUpdate, words, type CostLine, type PlannedTodo, type StatusPlan } from "./status-update"

export { BUDGET_ATTR, budgetListId, FROM_UPDATE }
import type { OpWorld } from "./world"

const BASIS = "Status update pasted to the Operation BIMBY"

const SOURCE = { surface: "bim", name: "Operation BIMBY" } as const

const BUDGET_COLUMNS: AttributeDefinition[] = [
  { id: BUDGET_ATTR.amount, name: "Amount", type: "string" },
  { id: BUDGET_ATTR.low, name: "Low $", type: "number" },
  { id: BUDGET_ATTR.high, name: "High $", type: "number" },
  { id: BUDGET_ATTR.cadence, name: "Cadence", type: "string" },
  { id: BUDGET_ATTR.kind, name: "Kind", type: "string" },
  { id: BUDGET_ATTR.status, name: "Status", type: "string" },
]

export function budgetListName(title: string): string {
  return `${title.trim() || "Operation"} budget`
}

export interface FiledUpdate {
  text: string
  wrote: string[]
  undoLabel?: string
  choices?: { label: string; text: string }[]
}

function key(text: string): string {
  return words(text).join(" ")
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`
}

function noonOf(date: string, now: Date): Date {
  const [y, m, d] = date.split("-").map(Number)
  const noon = new Date(y!, (m ?? 1) - 1, d ?? 1, 12)
  return noon.getTime() > now.getTime() ? now : noon
}

function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/** Add a dated note unless the item already holds that text. Returns the item, changed or not. */
function withNote(task: Task, text: string, date: string, time: string, now: Date): { task: Task; added: boolean } {
  if (!text.trim() || (task.noteLog ?? []).some((row) => row.text === text)) return { task, added: false }
  const entry = makeNoteEntry(text, { date, time, now })
  if (!entry) return { task, added: false }
  return { task: { ...task, noteLog: notesNewestFirst([...(task.noteLog ?? []), entry]) }, added: true }
}

function costLabel(cost: CostLine): string {
  return `${cost.name}: ${cost.amount || "no amount"}${cost.cadence && !/month|year|per|variable/.test(cost.amount) ? ` (${cost.cadence})` : ""}`
}

function costsNote(plan: StatusPlan, date: string): string {
  const { costs, costNotes } = plan.update
  if (!costs.length && !costNotes.length) return ""
  const group = (kind: CostLine["kind"], head: string) => {
    const rows = costs.filter((c) => c.kind === kind)
    return rows.length ? [head, ...rows.map((c) => `- ${costLabel(c)} · ${c.status}`)] : []
  }
  return [
    `Costs (${shortDate(date)})`,
    ...group("spent", "Spent so far"),
    ...group("monthly", "Monthly going forward"),
    ...group("per use", "Per use"),
    ...group("other", "Other"),
    ...(costNotes.length ? ["Totals and notes", ...costNotes.map((n) => `- ${n}`)] : []),
  ].join("\n")
}

function minClock(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`
}

/** A day and clock from the update, never after now. */
function atOf(at: { date: string; min?: number }, now: Date): Date {
  const [y, m, d] = at.date.split("-").map(Number)
  const min = at.min ?? 12 * 60
  const t = new Date(y!, (m ?? 1) - 1, d ?? 1, Math.floor(min / 60), min % 60)
  return t.getTime() > now.getTime() ? now : t
}

const STATUS_WORD: Partial<Record<NonNullable<PlannedTodo["status"]>, string>> = { blocked: "Blocked", in_progress: "In progress" }

function infoText(title: string, plan: StatusPlan, date: string): string {
  const u = plan.update
  const out: string[] = [`${u.name ?? title}, as of ${shortDate(date)}`]
  if (plan.info.length) out.push("", "What it is", ...plan.info)
  if (plan.decisions.length) out.push("", "Decisions", ...plan.decisions.map((d) => `- ${d}`))
  if (plan.blocked.length) out.push("", "Blocked", ...plan.blocked.map((b) => `- ${b.line}`))
  if (plan.state.length) out.push("", "Where things stand", ...plan.state.map((s) => `- ${s}`))
  const totals = u.costNotes.filter((n) => /\btotal\b|so far/i.test(n))
  if (totals.length) out.push("", "Costs", ...totals.map((t) => `- ${t}`))
  if (u.links.length) out.push("", "Links", ...u.links.map((l) => `- ${l.label ? `${l.label.replace(/[:\s]+$/, "")}: ` : ""}${l.url}`))
  return out.join("\n")
}

function briefText(plan: StatusPlan, date: string): string {
  const doneCount = plan.doneLines.length
  const parts: string[] = [`${shortDate(date)}:`]
  if (doneCount) parts.push(`${doneCount} done.`)
  // A few decisions are named; a log of many is counted (each is its own note and in Info).
  if (plan.decisions.length > 2) parts.push(`${plan.decisions.length} decisions.`)
  for (const d of plan.decisions.length > 2 ? [] : plan.decisions) {
    const said = d.replace(/^[^:\d]{2,48}:\s+/, "").replace(/^(?:you|we|i)\s+(?:picked|chose|decided on|decided|went with|settled on)\s+/i, "")
    parts.push(`Decided: ${clip(said, 90).replace(/[.]$/, "")}.`)
  }
  if (plan.blocked.length) parts.push(`Blocked: ${plan.blocked.map((b) => b.title ?? b.line.split(":")[0]).join(", ")}.`)
  const phases = new Map<string, number>()
  for (const t of plan.todos) if (t.phase) phases.set(t.phase, (phases.get(t.phase) ?? 0) + 1)
  const [first, ...rest] = [...phases]
  if (first) parts.push(`Next: ${first[0]} (${first[1]} step${first[1] === 1 ? "" : "s"}).`)
  for (const [name, n] of rest) parts.push(`${name}: ${n}.`)
  const monthly = plan.update.costNotes.find((n) => /\btotal\b.*month|month.*\btotal\b/i.test(n))
  if (monthly) parts.push(`${clip(monthly.replace(/^total\s*[·:]\s*/i, "Monthly total: ").split(" · ")[0]!, 90)}.`)
  return parts.join(" ").replace(/\.\./g, ".")
}

function doneTask(task: Task, stamp: Date, now: Date): Task {
  const estimate: FieldEstimate = { field: "completedDate", kind: "anchor", basis: BASIS, generatedAt: now.toISOString() }
  return {
    ...withCompleted(task, true),
    completed: true,
    stage: "completed",
    completedDate: stamp,
    completedCertainty: "estimated",
    estimates: [...(task.estimates ?? []).filter((e) => e.field !== "completedDate"), estimate],
  }
}

export function ensureBudgetList(op: Task): List {
  const store = useTaskStore.getState()
  const id = budgetListId(op.id)
  const have = store.lists.find((l) => l.id === id)
  if (have) {
    const own = have.itemAttributes ?? []
    const missing = BUDGET_COLUMNS.filter((c) => !own.some((o) => o.id === c.id))
    if (missing.length) store.updateList({ ...have, itemAttributes: [...own, ...missing] })
    return useTaskStore.getState().lists.find((l) => l.id === id)!
  }
  ensureOperationTaskList(op.id)
  const name = budgetListName(itemTitle(op))
  const list: List = {
    id,
    name,
    color: "#475569",
    createdAt: new Date(),
    description: `What the "${itemTitle(op)}" operation has cost and is expected to cost.`,
    itemTypeId: "item",
    itemLabel: "cost",
    scheduleable: false,
    hiddenFromGlobalAll: true,
    itemAttributes: BUDGET_COLUMNS,
    enabledDisplays: ["table", "default", "spreadsheet"],
  }
  store.addList(list)
  const folder = useTaskStore.getState().folders.find((f) => f.id === OPERATIONS_FOLDER_ID)
  if (folder && !folder.listIds.includes(id)) useTaskStore.getState().addListToFolder(OPERATIONS_FOLDER_ID, id)
  return useTaskStore.getState().lists.find((l) => l.id === id)!
}

function costAttrs(cost: CostLine): Record<string, string | number> {
  return {
    [BUDGET_ATTR.amount]: cost.amount,
    ...(typeof cost.low === "number" ? { [BUDGET_ATTR.low]: cost.low } : {}),
    ...(typeof cost.high === "number" ? { [BUDGET_ATTR.high]: cost.high } : {}),
    [BUDGET_ATTR.cadence]: cost.cadence,
    [BUDGET_ATTR.kind]: cost.kind,
    [BUDGET_ATTR.status]: cost.status,
  }
}

export function applyStatusUpdate(world: OpWorld, text: string, now = new Date()): FiledUpdate {
  const update = readStatusUpdate(text, now)
  // A to-do this same update made is not ticked by its own done lines when the update is pasted again.
  const tasksNow = useTaskStore.getState().tasks
  const madeByThis = (id: string) => tasksNow.find((t) => t.id === id)?.attributes?.[FROM_UPDATE] === update.date
  const plan = planStatusUpdate(update, world.todos.filter((t) => !madeByThis(t.id)).map((t) => ({ id: t.id, title: t.title, done: t.done })), { title: world.title })
  // A plain list of changes or next steps: to-dos only. The Brief, Info, stage and activity log stay as they are.
  const light = !plan.doneLines.length && !plan.decisions.length && !plan.blocked.length && !plan.state.length && !plan.info.length && !update.costs.length && !update.costNotes.length && !plan.log.length && !plan.milestones.length
  const date = update.date
  const time = update.dateSaid && date !== world.today ? "12:00" : minutesToTimeString(now.getHours() * 60 + now.getMinutes())
  const stamp = noonOf(date, now)
  const day = shortDate(date)
  const label = `Operation BIMBY: status update on ${world.title}`
  const wrote: string[] = []
  const counts = { ticked: 0, partial: 0, blocked: 0, created: 0, merged: 0, costs: 0, costRows: 0, notes: 0, linked: 0, deadlines: 0, logDays: 0, statuses: 0, sections: 0 }
  const eventsMade: string[] = []
  let changed = false
  const budgetBefore = useTaskStore.getState().lists.some((l) => l.id === budgetListId(world.id))
  const undoHold = holdUndo(label)

  withItemWriteSource(SOURCE, () =>
    runWithoutCompletionPopup(() => runAsAction(label, () => {
      const store = () => useTaskStore.getState()
      const find = (id: string) => store().tasks.find((t) => t.id === id)
      const put = (task: Task) => {
        store().updateTask(task)
        changed = true
      }

      // Done lines.
      const tickedTitles: string[] = []
      for (const tick of plan.ticks) {
        const task = find(tick.id)
        if (!task || task.completed) continue
        const noted = withNote(task, `Done (${tick.at ? shortDate(tick.at.date) : day}): ${tick.line}`, date, time, now).task
        put(doneTask(noted, tick.at ? atOf(tick.at, now) : stamp, now))
        tickedTitles.push(tick.title)
        counts.ticked++
      }
      if (tickedTitles.length) wrote.push(`Done (${plan.ticks.some((t) => t.at) ? "at the times the update gives" : `${day}, time estimated`}): ${tickedTitles.join("; ")}`)
      for (const row of plan.partial) {
        const task = find(row.id)
        if (!task || task.completed) continue
        const next = withNote(task, `Progress (${day}): ${row.line}`, date, time, now)
        if (next.added) {
          put(next.task)
          counts.partial++
        }
      }
      if (counts.partial) wrote.push(`${counts.partial} progress note${counts.partial === 1 ? "" : "s"} on to-dos it names in part.`)
      for (const row of plan.blocked) {
        if (!row.id) continue
        const task = find(row.id)
        if (!task || task.completed) continue
        const next = withNote(task, `Blocked (${day}): ${row.line}`, date, time, now)
        const was = String(task.attributes?.[TASK_STATUS_ATTR] ?? "")
        if (!next.added && was === "Blocked") continue
        put({ ...next.task, attributes: { ...(next.task.attributes ?? {}), [TASK_STATUS_ATTR]: "Blocked" } })
        counts.blocked++
        wrote.push(`Blocked: ${row.title}`)
      }
      const statusColumn = () => {
        // The To do list shows a Status column, as the day snapshot gives it.
        const listId0 = String(find(world.id)?.attributes?.[OPERATION_ATTR.taskListId] ?? "")
        const list = store().lists.find((l) => l.id === listId0)
        const own = list?.itemAttributes ?? []
        if (list && !own.some((a) => a.id === TASK_STATUS_ATTR || a.name?.trim().toLowerCase() === "status")) {
          store().updateList({ ...list, itemAttributes: [...own, { id: TASK_STATUS_ATTR, name: "Status", type: "string" }] })
        }
      }
      if (counts.blocked) statusColumn()

      // To-dos, by phase, in the order said.
      const phases = new Map<string, string>()
      const phaseId = (name: string): string | null => {
        if (!name) return null
        const k = key(name)
        if (phases.has(k)) return phases.get(k)!
        const have = getPhases(world.id, store().tasks).find((p) => key(itemTitle(p)) === k)
        const id = have?.id ?? addPhase(world.id, name)?.id ?? null
        if (id) {
          phases.set(k, id)
          if (!have) {
            changed = true
            wrote.push(`Phase: ${name}`)
          }
        }
        return id
      }
      const listId = String(find(world.id)?.attributes?.[OPERATION_ATTR.taskListId] ?? "")
      const onList = () => store().tasks.filter((t) => listId && (t.lists ?? []).includes(listId))
      const madeTitles: string[] = []
      const mergedTitles: string[] = []
      for (const todo of plan.todos) {
        const pid = phaseId(todo.phase)
        const lead = todo.from === "gap" ? "Gap" : todo.from === "issues" ? "Noticed" : todo.from === "later" ? "Optional" : todo.from === "needed" ? "Needed" : "Next"
        const notes = [
          `${lead} (${day}): ${todo.note}`,
          ...todo.extra.map((line) => `About this step (${day}): ${line}`),
          ...(todo.status === "unknown" ? [`Status unknown in the ${day} update.`] : []),
        ]
        const statusWord = todo.status ? STATUS_WORD[todo.status] : undefined
        const withStatus = (t: Task): Task => {
          if (!statusWord || t.attributes?.[TASK_STATUS_ATTR] === statusWord) return t
          counts.statuses++
          return { ...t, attributes: { ...(t.attributes ?? {}), [TASK_STATUS_ATTR]: statusWord } }
        }
        const again = onList().find((t) => key(itemTitle(t)) === key(todo.title))
        const targetId = todo.sameAs ?? again?.id
        if (targetId) {
          let task = find(targetId)
          if (!task) continue
          let added = false
          for (const note of notes) {
            const next = withNote(task, note, date, time, now)
            task = next.task
            added ||= next.added
          }
          const statused = withStatus(task)
          if (added || statused !== task) put(statused)
          if (pid && !store().tasks.find((t) => t.id === pid)?.links?.some((l) => l.targetId === targetId)) {
            linkChild(pid, OP_REL.hasPart, targetId)
            changed = true
          }
          if (todo.sameAs && added) {
            mergedTitles.push(itemTitle(task))
            counts.merged++
          }
          continue
        }
        const made = pid ? addPhaseStep(world.id, pid, todo.title) : addOperationListTask(world.id, todo.title)
        if (!made) continue
        let task = find(made.id) ?? made
        task = withStatus({ ...task, attributes: { ...(task.attributes ?? {}), [FROM_UPDATE]: date } })
        for (const note of notes) task = withNote(task, note, date, time, now).task
        put(task)
        madeTitles.push(todo.title)
        counts.created++
      }
      if (madeTitles.length) wrote.push(`To do (${madeTitles.length}): ${madeTitles.join("; ")}`)
      if (mergedTitles.length) wrote.push(`Already on To do, note added: ${mergedTitles.join("; ")}`)
      if (counts.statuses) {
        statusColumn()
        wrote.push(`Status set on ${counts.statuses} to-do${counts.statuses === 1 ? "" : "s"} (in progress, blocked).`)
      }

      // Dated milestones not done yet are deadlines, on the Deadlines panel and the calendar.
      for (const row of plan.milestones) {
        const there = deadlineItems(store().tasks, world.id).some((item) => key(itemTitle(item)) === key(row.name) && deadlineDateKey(item) === row.date)
        if (there) continue
        const built = buildDeadlineItem({ id: `dl-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, operationId: world.id, name: row.name, date: row.date, note: `From the ${day} status update.\n${row.note}`, now })
        if (!built) continue
        store().addTask(built)
        linkChild(world.id, "related", built.id)
        const event = calendarEventForDeadline(built)
        if (event) {
          const events = useEventStore.getState()
          if (!events.events.some((entry) => entry.id === event.id)) {
            events.addEvent(event)
            eventsMade.push(event.id)
          }
        }
        changed = true
        counts.deadlines++
        wrote.push(`Deadline: ${row.name} (${shortDate(row.date)})`)
      }

      // Costs onto the Budget list.
      const op0 = find(world.id)
      if (op0 && update.costs.length) {
        const list = ensureBudgetList(op0)
        const rows = store().tasks.filter((t) => (t.lists ?? []).includes(list.id))
        for (const cost of update.costs) {
          const attrs = costAttrs(cost)
          const have = rows.find((t) => key(itemTitle(t)) === key(cost.name) && t.attributes?.[BUDGET_ATTR.kind] === cost.kind)
          const note = `${day}: ${cost.note}`
          if (have) {
            const same = Object.entries(attrs).every(([k, v]) => have.attributes?.[k] === v)
            const next = withNote(have, note, date, time, now)
            if (same && !next.added) continue
            put({ ...next.task, attributes: { ...(have.attributes ?? {}), ...attrs } })
            counts.costRows++
            continue
          }
          const row: Task = {
            id: `cost_${crypto.randomUUID()}`,
            description: cost.name,
            type: "item",
            stage: "list",
            createdAt: now,
            completed: false,
            lists: [list.id],
            attributes: attrs,
          }
          store().addTask(withNote(row, note, date, time, now).task)
          linkChild(world.id, "related", row.id)
          changed = true
          counts.costRows++
        }
        if (counts.costRows) wrote.push(`Budget: ${counts.costRows} cost row${counts.costRows === 1 ? "" : "s"} on "${list.name}".`)
      }

      // The operation itself: brief, info, notes, activity log, stage, the Budget list on its Lists panel.
      const op = find(world.id)
      if (!op) return
      let next: Task = op
      const keep = (body: string) => {
        const r = withNote(next, body, date, time, now)
        next = r.task
        if (r.added) counts.notes++
      }
      const brief = light ? String(op.attributes?.[OPERATION_ATTR.operationBrief] ?? "") : briefText(plan, date)
      const info = light ? (op.notes ?? "") : infoText(world.title, plan, date)
      const oldBrief = String(op.attributes?.[OPERATION_ATTR.operationBrief] ?? "").trim()
      const oldInfo = (op.notes ?? "").trim()
      const held = (t: string) => (op.noteLog ?? []).some((row) => row.text.includes(t.slice(0, 160)))
      if (oldBrief && oldBrief !== brief && !held(oldBrief)) keep(`Brief before the ${day} update:\n${oldBrief}`)
      if (oldInfo && oldInfo !== info && !held(oldInfo)) keep(`Info before the ${day} update:\n${oldInfo}`)
      keep(`Status update (${day})\n${text.trim()}`)
      for (const decision of plan.decisions) keep(`Decision (${day}): ${decision}`)
      const costs = costsNote(plan, date)
      if (costs) keep(costs)
      // Reference sections (how it is built, how to run it, accounts): one note each, by heading.
      for (const group of plan.sectionNotes) {
        if (!group.lines.length) continue
        const before = counts.notes
        keep(`${group.heading || "Notes"} (from the ${day} update)\n${group.lines.map((l) => `- ${l}`).join("\n")}`)
        if (counts.notes > before) counts.sections++
      }

      // The activity log: a row for the update's day, and one for each other day the update dates work on.
      const dated = new Map(plan.doneDated.map((d) => [d.line, d]))
      const days = new Map<string, { at: number; text: string }[]>()
      const onDay = (d: string, at: number, text: string) => {
        if (!days.has(d)) days.set(d, [])
        days.get(d)!.push({ at, text })
      }
      for (const line of plan.doneLines) {
        const d = dated.get(line)
        if (d && d.date !== date) onDay(d.date, d.min ?? 12 * 60, `Done${d.min != null ? ` ${minClock(d.min)}` : ""}: ${line}`)
      }
      for (const row of plan.log) if (row.date !== date) onDay(row.date, row.min ?? 12 * 60, row.text)
      const logs = op.timeLogs ?? []
      let logsNext = logs
      const setLog = (row: TimeLogEntry) => {
        const prev = logsNext.find((l) => l.id === row.id)
        if (prev?.notes === row.notes) return
        logsNext = [...logsNext.filter((l) => l.id !== row.id), row]
        counts.logDays++
      }
      if (!light) {
        const todayDone = plan.doneLines.filter((l) => !dated.has(l) || dated.get(l)!.date === date)
        const todayLog = plan.log.filter((r) => r.date === date).sort((a, b) => (a.min ?? 720) - (b.min ?? 720))
        const logLines = [
          `Status update.`,
          ...(todayDone.length ? ["Done:", ...todayDone.map((l) => `- ${dated.get(l)?.min != null ? `${minClock(dated.get(l)!.min!)} ` : ""}${l}`)] : []),
          ...(plan.decisions.length ? ["Decided:", ...plan.decisions.map((d) => `- ${d}`)] : []),
          ...(plan.blocked.length ? ["Blocked:", ...plan.blocked.map((b) => `- ${b.line}`)] : []),
          ...(todayLog.length ? ["Activity:", ...todayLog.map((r) => `- ${r.text}`)] : []),
        ]
        setLog({ id: `op-update-${world.id}-${date}`, date, durationMinutes: 0, notes: logLines.join("\n"), activityLabel: "Status update" })
        for (const [d, rows] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
          rows.sort((a, b) => a.at - b.at)
          setLog({ id: `op-update-${world.id}-${d}`, date: d, durationMinutes: 0, notes: [`From the ${day} status update.`, ...rows.map((r) => `- ${r.text}`)].join("\n"), activityLabel: "Status update" })
        }
      }

      const stage = String(op.attributes?.[OPERATION_ATTR.stage] ?? "")
      const stageNext = !light && plan.doneLines.length && (stage === "planning" || !stage) ? "active" : stage
      const budgetId = budgetListId(op.id)
      const hasBudget = store().lists.some((l) => l.id === budgetId)
      const linked = readIdList(op.attributes?.[OPERATION_ATTR.linkedListIds])
      const linkedNext = hasBudget && !linked.includes(budgetId) ? [...linked, budgetId] : linked
      const rawPanels = Array.isArray(op.attributes?.[OPERATION_ATTR.panels]) ? (op.attributes?.[OPERATION_ATTR.panels] as string[]) : []
      const hasDeadlines = deadlineItems(store().tasks, op.id).length > 0
      const canonical = sortOperationPanelIds([...resolveOperationPanels(op), "phases", "tasks"])
      const extras = readExtraPanelIds([...rawPanels, ...(hasBudget ? ["lists"] : []), ...(hasDeadlines ? ["deadlines"] : [])])
      const panels = [...canonical, ...extras.filter((id) => !(canonical as string[]).includes(id))]

      const attrs = {
        ...(op.attributes ?? {}),
        [OPERATION_ATTR.operationBrief]: brief,
        [OPERATION_ATTR.stage]: stageNext,
        [OPERATION_ATTR.panels]: panels,
        ...(linkedNext.length ? { [OPERATION_ATTR.linkedListIds]: linkedNext } : {}),
      }
      const sameAttrs = JSON.stringify(attrs) === JSON.stringify(op.attributes ?? {})
      if (next !== op || !sameAttrs || logsNext !== logs || oldInfo !== info) {
        put({ ...next, notes: info, timeLogs: logsNext, attributes: attrs })
        if (oldBrief !== brief) wrote.push(`Brief: ${clip(brief, 200)}`)
        if (oldInfo !== info) wrote.push("Info: rewritten from the update (what it is, decisions, blocked, where things stand, cost totals).")
        if (logsNext !== logs) wrote.push(`Activity log: ${counts.logDays} day${counts.logDays === 1 ? "" : "s"} (${[...new Set(logsNext.filter((l) => !logs.includes(l)).map((l) => shortDate(l.date)))].join(", ")}).`)
        if (counts.notes) wrote.push(`${counts.notes} note${counts.notes === 1 ? "" : "s"} on the operation (the whole paste${plan.decisions.length ? ", each decision" : ""}${costs ? ", costs" : ""}${counts.sections ? `, ${counts.sections} reference section${counts.sections === 1 ? "" : "s"}` : ""}).`)
        if (stageNext !== stage) wrote.push("Stage: active.")
        if (linkedNext !== linked) wrote.push("Lists panel: the budget list is linked.")
      }
    })),
  )

  if (!changed) discardUndo(label)
  else {
    undoHold.commit()
    // Undo restores items, not lists: a budget list this turn made goes with it.
    const madeBudget = !budgetBefore && useTaskStore.getState().lists.some((l) => l.id === budgetListId(world.id))
    // Undo restores items, not lists or calendar events: the ones this turn made go with it.
    if (madeBudget || eventsMade.length) {
      attachLatestUndoHooks({
        onUndo: () => {
          if (madeBudget) useTaskStore.getState().deleteList(budgetListId(world.id))
          for (const id of eventsMade) useEventStore.getState().deleteEvent(id)
        },
      })
    }
  }

  const lines: string[] = [light ? "I read this as a list of steps to add." : `I read this as a status update${update.dateSaid ? ` for ${day}` : ""}.`]
  if (!changed) lines.push("All of it was already filed.")
  else {
    if (counts.ticked) lines.push(`Marked ${counts.ticked} to-do${counts.ticked === 1 ? "" : "s"} done.`)
    if (plan.doneLoose.length) lines.push(`${plan.doneLoose.length} done line${plan.doneLoose.length === 1 ? "" : "s"} matched no to-do, so they are on the activity log.`)
    if (counts.created) lines.push(`Added ${counts.created} to-do${counts.created === 1 ? "" : "s"}${phases(plan) ? `, under ${phases(plan)}` : ""}.`)
    if (counts.merged) lines.push(`${counts.merged} ${counts.merged === 1 ? "was" : "were"} already on To do, so ${counts.merged === 1 ? "it" : "they"} got the note instead of a copy.`)
    if (counts.blocked) lines.push(`${counts.blocked} marked Blocked.`)
    if (counts.statuses) lines.push(`${counts.statuses} got a status (in progress or blocked).`)
    if (plan.decisions.length) lines.push(`${plan.decisions.length} decision${plan.decisions.length === 1 ? "" : "s"} kept, each as a note and in Info.`)
    if (counts.deadlines) lines.push(`${counts.deadlines} dated milestone${counts.deadlines === 1 ? " is a deadline" : "s are deadlines"}.`)
    if (counts.logDays > 1) lines.push(`The activity log has a row for each of ${counts.logDays} days the update dates work on.`)
    if (counts.sections) lines.push(`${counts.sections} reference section${counts.sections === 1 ? " is" : "s are"} kept as notes.`)
    if (counts.costRows) lines.push(`${counts.costRows} cost${counts.costRows === 1 ? "" : "s"} on the budget list.`)
    if (update.chatter.length) lines.push(`${update.chatter.length} line${update.chatter.length === 1 ? " was" : "s were"} talk to an assistant, so only the kept paste has ${update.chatter.length === 1 ? "it" : "them"}.`)
    lines.push("Undo takes it all back.")
  }
  const choices: { label: string; text: string }[] = []
  if (update.name && key(update.name) !== key(world.title)) {
    lines.push(`The update calls this "${update.name}". The operation is still "${world.title}".`)
    choices.push({ label: `Rename to ${update.name}`, text: `rename this operation to "${update.name}"` })
  }
  return { text: lines.join(" "), wrote, ...(changed ? { undoLabel: label } : {}), ...(choices.length ? { choices } : {}) }
}

function phases(plan: StatusPlan): string {
  const names = [...new Set(plan.todos.map((t) => t.phase).filter(Boolean))]
  return names.map((n) => `"${n}"`).join(", ")
}
