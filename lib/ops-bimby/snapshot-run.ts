/**
 * lib/ops-bimby/snapshot-run.ts — Write a day snapshot onto one operation
 *
 * Lane `ops-snapshot`. Code only. One undo step. Status is the takeaway, info
 * is the state of the work (the pinned note), each sitting is a note and a
 * log row, and Activity blocks are painted only on minutes the grid does not
 * already hold. A block already on this operation keeps its minutes; its note
 * is brought up to date. A block on another pen is left where it is.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { itemTitle } from "@/lib/item-utils"
import { makeNoteEntry, notesNewestFirst } from "@/lib/item-notes"
import { withItemWriteSource } from "@/lib/item-write-source"
import { resolveName } from "@/lib/ingest/name-resolve"
import { isArchivedOperation, isOperation } from "@/lib/operations"
import { linkOperationLists, operationNameKey, readIdList } from "@/lib/operation-list-links"
import { readExtraPanelIds, type ExtraOperationPanelId } from "@/lib/operation-extra-panels"
import { OPERATION_ATTR, resolveOperationPanels, sortOperationPanelIds, type OperationPanelId } from "@/lib/operation-types"
import { ensureOperationPen } from "@/lib/operation-work-session"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { formatLocalDateKey } from "@/lib/date-utils"
import { formatDuration, minutesToTimeString } from "@/lib/time-entries"
import type { AttributeDefinition, ItemNoteEntry, List, Task, TimeLogEntry } from "@/lib/types"
import { rememberOperation, type OpsReply } from "./run"
import { readSnapshot, sittingNote, snapshotMark, snapshotMinutes, type SnapshotPlan, type SnapshotSpan } from "./snapshot"
import { planTaskStatuses, progressClauses, TASK_STATUS_ATTR, type ProgressClause, type StatusAsk, type StatusWrite } from "./task-status"

const say = (text: string, route: string, extra: Partial<OpsReply> = {}): OpsReply => ({ text, route: `OPS · ${route} · code`, ...extra })

interface Pending {
  operationId: string
  asks: StatusAsk[]
  folders: { id: string; name: string }[]
}

let pending: Pending | null = null

export function resetSnapshotPending(): void {
  pending = null
}

function plain(text: string): string {
  return text.replace(/"/g, "'").replace(/\s+/g, " ").trim()
}

function backingListId(op: Task): string {
  const id = op.attributes?.[OPERATION_ATTR.taskListId]
  return typeof id === "string" ? id : ""
}

function statusAttrId(list: List | undefined): string {
  const def = (list?.itemAttributes ?? []).find((row) => row.id === TASK_STATUS_ATTR || row.name?.trim().toLowerCase() === "status")
  return def?.id ?? TASK_STATUS_ATTR
}

function panelsWith(op: Task, canonicalAdd: OperationPanelId[], extraAdd: ExtraOperationPanelId[]): string[] {
  const canonical = sortOperationPanelIds([...resolveOperationPanels(op), ...canonicalAdd])
  const extras = readExtraPanelIds([...(Array.isArray(op.attributes?.[OPERATION_ATTR.panels]) ? (op.attributes?.[OPERATION_ATTR.panels] as string[]) : []), ...extraAdd])
  return [...canonical, ...extras.filter((id) => !(canonical as string[]).includes(id))]
}

function consumedClauses(clauses: ProgressClause[], writes: StatusWrite[], asks: StatusAsk[]): ProgressClause[] {
  const used = new Set<string>([...asks.map((row) => row.text)])
  for (const write of writes) for (const line of write.lines) used.add(line.slice(line.indexOf(": ") + 2))
  return clauses.filter((clause) => !used.has(clause.text))
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`
}

function endClock(span: SnapshotSpan): string {
  return span.endMin >= 24 * 60 ? "24:00" : minutesToTimeString(span.endMin)
}

function logId(operationId: string, span: SnapshotSpan): string {
  return `op-snap-${operationId}-${span.date}-${span.startMin}-${span.endMin}`
}

function noteKey(entry: { date: string; time?: string; text: string }): string {
  return `${entry.date}|${entry.time ?? ""}|${entry.text}`
}

interface Cover {
  gaps: [number, number][]
  ours: number
  others: number
}

function coverOf(span: SnapshotSpan, scopeId: string, taskId: string): Cover {
  const mark = snapshotMark(span.date, span.startMin, span.endMin)
  const ours = new Set<number>()
  const others = new Set<number>()
  for (const entry of useTimeTrackingStore.getState().entries) {
    if (entry.kind === "instant" || entry.date !== span.date || entry.scopeId !== scopeId) continue
    if (entry.endMin <= entry.startMin) continue
    const lo = Math.max(span.startMin, entry.startMin)
    const hi = Math.min(span.endMin, entry.endMin)
    if (hi <= lo) continue
    const mine = entry.taskId === taskId || (entry.notes ?? "").includes(mark)
    const set = mine ? ours : others
    for (let minute = lo; minute < hi; minute++) set.add(minute)
  }
  for (const minute of ours) others.delete(minute)
  const gaps: [number, number][] = []
  let minute = span.startMin
  while (minute < span.endMin) {
    if (ours.has(minute) || others.has(minute)) {
      minute++
      continue
    }
    let end = minute
    while (end < span.endMin && !ours.has(end) && !others.has(end)) end++
    gaps.push([minute, end])
    minute = end
  }
  return { gaps, ours: ours.size, others: others.size }
}

function applySnapshot(op: Task, plan: SnapshotPlan, now: Date): OpsReply {
  const title = itemTitle(op)
  const label = `BIM: snapshot of ${title}`
  const wrote = { notes: 0, painted: 0, ours: 0, others: 0, stage: false, status: plan.status, info: plan.info, tasks: 0, lists: 0, folder: "" }
  const asks: StatusAsk[] = []
  const folderAsk: { id: string; name: string }[] = []

  withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () => runAsAction(label, () => {
    const pen = ensureOperationPen(op)
    const fresh = useTaskStore.getState().tasks.find((t) => t.id === op.id)
    if (!fresh) return
    const have = new Set((fresh.noteLog ?? []).map(noteKey))
    const additions: ItemNoteEntry[] = []
    const add = (text: string, date: string, time: string) => {
      const entry = makeNoteEntry(text, { date, time, now })
      if (!entry || have.has(noteKey(entry))) return
      have.add(noteKey(entry))
      additions.push(entry)
      wrote.notes++
    }

    const standing = (fresh.notes ?? "").trim()
    const first = plan.spans[0] ?? plan.sittings[0]
    const last = plan.spans.at(-1) ?? plan.sittings.at(-1)
    const today = formatLocalDateKey(now)
    if (plan.info && standing && standing !== plan.info.trim()) {
      add(`Info was:\n${standing}`, first?.date ?? today, "00:00")
    }
    if (plan.status) add(`Status: ${plan.status}`, last?.date ?? today, last ? minutesToTimeString(last.startMin) : minutesToTimeString(now.getHours() * 60 + now.getMinutes()))
    for (const sitting of plan.sittings) add(sittingNote(sitting), sitting.date, minutesToTimeString(sitting.startMin))
    if (last) add(plan.body, last.date, minutesToTimeString(last.startMin))
    else add(plan.body, today, minutesToTimeString(now.getHours() * 60 + now.getMinutes()))

    const stage = String(fresh.attributes?.[OPERATION_ATTR.stage] ?? "planning")
    const nextStage = plan.spans.length > 0 && (stage === "planning" || stage === "") ? "active" : stage
    wrote.stage = nextStage === "active" && nextStage !== stage
    const logs = new Map((fresh.timeLogs ?? []).map((row) => [row.id, row]))
    for (const span of plan.spans) {
      const row: TimeLogEntry = {
        id: logId(fresh.id, span),
        date: span.date,
        startTime: minutesToTimeString(span.startMin),
        endTime: endClock(span),
        durationMinutes: span.endMin - span.startMin,
        notes: span.notes,
        activityLabel: span.label,
        taskId: fresh.id,
      }
      logs.set(row.id, row)
    }

    const store = useTaskStore.getState()
    const backing = backingListId(fresh)
    const link = linkOperationLists(
      title,
      store.folders.map((folder) => ({ id: folder.id, name: folder.name, listIds: folder.listIds })),
      store.lists.map((list) => ({ id: list.id, name: list.name })),
      backing ? [backing] : [],
    )
    if (link.ask?.length) folderAsk.push(...link.ask)
    const linked = link.ask?.length ? [] : link.listIds
    if (linked.length) {
      wrote.lists = linked.length
      wrote.folder = link.folderName ?? ""
      add(
        `Lists: ${link.folderName ? `folder "${link.folderName}"` : "lists named for this operation"} (${linked.length}) on the Lists panel.`,
        last?.date ?? today,
        last ? minutesToTimeString(last.startMin) : "00:00",
      )
    }

    const onLists = (task: Task, ids: string[]) => (task.lists ?? []).some((id) => ids.includes(id))
    const named = (task: Task) => ({ id: task.id, title: itemTitle(task) })
    const clauses = progressClauses(plan.sittings)
    const backingTasks = store.tasks.filter((task) => task.id !== fresh.id && !isOperation(task) && backing && onLists(task, [backing]))
    const firstPass = planTaskStatuses(clauses, backingTasks.map(named))
    const restIds = linked.filter((id) => id !== backing)
    const rest = store.tasks.filter((task) => task.id !== fresh.id && !isOperation(task) && onLists(task, restIds) && !backingTasks.some((row) => row.id === task.id))
    const secondPass = planTaskStatuses(consumedClauses(clauses, firstPass.sure, firstPass.ask), rest.map(named))
    const writes = [...firstPass.sure, ...secondPass.sure]
    asks.push(...firstPass.ask, ...secondPass.ask)
    const pool = new Set([...(backing ? [backing] : []), ...restIds])
    const touched = new Set<string>()
    for (const write of writes) {
      const task = store.tasks.find((row) => row.id === write.taskId)
      if (!task) continue
      const list = store.lists.find((row) => pool.has(row.id) && (task.lists ?? []).includes(row.id))
      const attrId = statusAttrId(list)
      const was = String(task.attributes?.[attrId] ?? "").trim()
      const held = (task.noteLog ?? []).some((entry) => write.lines.every((line) => entry.text.includes(line)))
      if (was === write.status && held) continue
      const noteText = [`From the snapshot.`, ...write.lines, ...(was && was !== write.status ? [`Status was ${was}.`] : [])].join("\n")
      const entry = held ? null : makeNoteEntry(noteText, { date: last?.date ?? today, time: last ? minutesToTimeString(last.startMin) : "00:00", now })
      store.updateTask({
        ...task,
        attributes: { ...(task.attributes ?? {}), [attrId]: write.status },
        ...(entry ? { noteLog: notesNewestFirst([...(task.noteLog ?? []), entry]) } : {}),
      })
      if (list) touched.add(list.id)
      wrote.tasks++
    }
    const statusColumn: AttributeDefinition = { id: TASK_STATUS_ATTR, name: "Status", type: "string" }
    for (const listId of touched) {
      const list = useTaskStore.getState().lists.find((row) => row.id === listId)
      if (!list) continue
      const own = list.itemAttributes ?? []
      if (own.some((row) => row.id === TASK_STATUS_ATTR || row.name?.trim().toLowerCase() === "status")) continue
      useTaskStore.getState().updateList({ ...list, itemAttributes: [...own, statusColumn] })
    }

    const showLists = linked.length > 0 || readIdList(fresh.attributes?.[OPERATION_ATTR.linkedListIds]).length > 0
    useTaskStore.getState().updateTask({
      ...fresh,
      notes: plan.info ? plan.info : fresh.notes,
      noteLog: notesNewestFirst([...(fresh.noteLog ?? []), ...additions]),
      timeLogs: [...logs.values()],
      attributes: {
        ...(fresh.attributes ?? {}),
        ...(plan.status ? { [OPERATION_ATTR.operationBrief]: plan.status } : {}),
        ...(nextStage !== stage ? { [OPERATION_ATTR.stage]: nextStage } : {}),
        ...(linked.length ? { [OPERATION_ATTR.linkedListIds]: linked, ...(link.folderId ? { [OPERATION_ATTR.listFolderId]: link.folderId } : {}) } : {}),
        [OPERATION_ATTR.panels]: panelsWith(fresh, backing ? ["tasks"] : [], showLists ? ["lists"] : []),
      },
    })

    if (!pen) return
    const tracking = useTimeTrackingStore.getState()
    for (const span of plan.spans) {
      const cover = coverOf(span, pen.scopeId, fresh.id)
      wrote.ours += cover.ours
      wrote.others += cover.others
      const notes = `${span.notes}\n\n${snapshotMark(span.date, span.startMin, span.endMin)}`
      for (const [start, end] of cover.gaps) {
        tracking.paintMinutes(span.date, pen.scopeId, start, end, pen.penId, undefined, undefined, "estimated", {
          title,
          notes,
          taskId: fresh.id,
          clockCertainty: "estimated",
        })
        wrote.painted += end - start
      }
      const mark = snapshotMark(span.date, span.startMin, span.endMin)
      for (const entry of tracking.entries) {
        if (entry.date !== span.date || entry.scopeId !== pen.scopeId) continue
        if (entry.taskId !== fresh.id && !(entry.notes ?? "").includes(mark)) continue
        if (entry.startMin < span.startMin || entry.endMin > span.endMin) continue
        if (entry.notes === notes) continue
        tracking.updateEntry(entry.id, { notes, title, clockCertainty: "estimated" })
      }
    }
  }))

  rememberOperation(op.id, now)
  pending = asks.length || folderAsk.length ? { operationId: op.id, asks, folders: folderAsk } : null
  const archived = isArchivedOperation(op) ? " (archived)" : ""
  const lines = [`${title}${archived}.`]
  if (wrote.status) lines.push(`Status: ${clip(wrote.status, 240)}`)
  if (wrote.info) lines.push(`Info: ${clip(wrote.info, 180)}`)
  lines.push(wrote.notes ? `${wrote.notes} note${wrote.notes === 1 ? "" : "s"} added.` : "Notes were already there.")
  if (wrote.tasks) lines.push(`To-dos: ${wrote.tasks} status${wrote.tasks === 1 ? "" : "es"} updated.`)
  if (wrote.lists) lines.push(`Lists: ${wrote.folder ? `"${wrote.folder}"` : "named for this operation"} (${wrote.lists}) on the Lists panel.`)
  if (plan.spans.length) {
    lines.push(`Activity log: ${plan.spans.length} sitting${plan.spans.length === 1 ? "" : "s"}, ${formatDuration(snapshotMinutes(plan))}, estimated.`)
    if (wrote.painted) lines.push(`Time blocks: ${formatDuration(wrote.painted)} painted.`)
    if (wrote.ours && !wrote.painted) lines.push("Time blocks were already on its pen, so I left them.")
    else if (wrote.ours) lines.push(`${formatDuration(wrote.ours)} was already on its pen.`)
    if (wrote.others) lines.push(`${formatDuration(wrote.others)} was already on the grid under something else, so I left it. The log and the notes still have that sitting.`)
  } else lines.push("No clocks in the snapshot, so nothing was added to the log or the grid.")
  if (wrote.stage) lines.push("Stage set to active.")
  const choices = choiceFor(title, asks, folderAsk)
  if (asks.length) lines.push(`Unsure which to-do is "${clip(asks[0]!.text, 80)}".`)
  if (folderAsk.length) lines.push("More than one list folder fits this name.")
  lines.push("Undo takes it all back.")
  return say(lines.join("\n"), "snapshot", { undoLabel: label, openItemId: op.id, show: { title, itemIds: [op.id] }, ...(choices.length ? { choices } : {}) })
}

function choiceFor(title: string, asks: StatusAsk[], folders: { id: string; name: string }[]): { label: string; text: string }[] {
  const ask = asks[0]
  if (ask) {
    return [
      ...ask.options.map((option) => ({ label: clip(option.title, 72), text: `for ${title}, "${plain(ask.text)}" is the task "${plain(option.title)}"` })),
      { label: "None of these", text: `for ${title}, "${plain(ask.text)}" is none of these` },
    ]
  }
  return folders.map((folder) => ({ label: folder.name, text: `the list folder for ${title} is "${plain(folder.name)}"` }))
}

function quoted(text: string, name: string, exact: string): string {
  const at = text.toLowerCase().indexOf(name.toLowerCase())
  if (at < 0) return text
  return `${text.slice(0, at)}"${exact}"${text.slice(at + name.length)}`
}

function operationNamed(name: string): Task | "many" | null {
  const all = useTaskStore.getState().tasks.filter((task) => isOperation(task))
  const live = all.filter((task) => !isArchivedOperation(task))
  const pool = (list: Task[]) => list.map((task) => ({ id: task.id, name: itemTitle(task) }))
  let hit = resolveName(name, pool(live))
  if (hit.status === "none") hit = resolveName(name, pool(all))
  if (hit.status === "none") return null
  if (hit.status === "ambiguous") return "many"
  return all.find((task) => task.id === hit.candidate.id) ?? null
}

function nextAsk(op: Task, clause: string): OpsReply {
  if (pending?.operationId === op.id) pending = { ...pending, asks: pending.asks.filter((row) => plain(row.text) !== plain(clause)) }
  const left = pending?.operationId === op.id ? pending.asks : []
  const folders = pending?.operationId === op.id ? pending.folders : []
  if (!left.length && !folders.length) pending = null
  const title = itemTitle(op)
  const choices = choiceFor(title, left, folders)
  const line = left[0] ? `Unsure which to-do is "${clip(left[0].text, 80)}".` : folders.length ? "More than one list folder fits this name." : "Left that line."
  return say(line, "snapshot · task", { ...(choices.length ? { choices } : {}), openItemId: op.id })
}

function applyTaskChoice(operationName: string, clause: string, taskTitle: string | null, now: Date): OpsReply {
  const op = operationNamed(operationName)
  if (op === "many") return say(`${operationName} fits more than one operation.`, "snapshot · which")
  if (!op) return say(`I don't have an operation called ${operationName}.`, "snapshot · missing")
  if (!taskTitle) return nextAsk(op, clause)
  const hits = useTaskStore.getState().tasks.filter((task) => !isOperation(task) && plain(itemTitle(task)) === plain(taskTitle))
  if (hits.length !== 1) return say(`I don't have one to-do called ${clip(taskTitle, 80)}.`, "snapshot · task")
  const task = hits[0]!
  const ask = pending?.operationId === op.id ? pending.asks.find((row) => plain(row.text) === plain(clause)) : undefined
  const where = ask?.where ?? "Noted"
  const label = `BIM: status on ${itemTitle(task)}`
  withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () => runAsAction(label, () => {
    const fresh = useTaskStore.getState().tasks.find((row) => row.id === task.id)
    if (!fresh) return
    const list = useTaskStore.getState().lists.find((row) => (fresh.lists ?? []).includes(row.id))
    const attrId = statusAttrId(list)
    const was = String(fresh.attributes?.[attrId] ?? "").trim()
    const status = `${where} — ${clause}`
    const note = [`From the snapshot.`, `${where}: ${clause}`, ...(was && was !== status ? [`Status was ${was}.`] : [])].join("\n")
    const entry = (fresh.noteLog ?? []).some((row) => row.text.includes(clause)) ? null : makeNoteEntry(note, { now })
    useTaskStore.getState().updateTask({
      ...fresh,
      attributes: { ...(fresh.attributes ?? {}), [attrId]: status },
      ...(entry ? { noteLog: notesNewestFirst([...(fresh.noteLog ?? []), entry]) } : {}),
    })
    if (list && !(list.itemAttributes ?? []).some((row) => row.id === attrId || row.name?.trim().toLowerCase() === "status")) {
      useTaskStore.getState().updateList({ ...list, itemAttributes: [...(list.itemAttributes ?? []), { id: TASK_STATUS_ATTR, name: "Status", type: "string" }] })
    }
  }))
  const reply = nextAsk(op, clause)
  return { ...reply, undoLabel: label, text: `Status on ${itemTitle(task)}: ${where} — ${clip(clause, 120)}.${reply.text === "Left that line." ? "" : ` ${reply.text}`}` }
}

function applyFolderChoice(operationName: string, folderName: string, now: Date): OpsReply {
  const op = operationNamed(operationName)
  if (op === "many") return say(`${operationName} fits more than one operation.`, "snapshot · which")
  if (!op) return say(`I don't have an operation called ${operationName}.`, "snapshot · missing")
  const store = useTaskStore.getState()
  const folder = store.folders.find((row) => operationNameKey(row.name) === operationNameKey(folderName))
  if (!folder) return say(`I don't have a list folder called ${folderName}.`, "snapshot · lists")
  const known = new Set(store.lists.map((list) => list.id))
  const backing = backingListId(op)
  const ids = folder.listIds.filter((id) => known.has(id) && !id.startsWith("__all-items__") && id !== backing)
  const label = `BIM: lists on ${itemTitle(op)}`
  withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () => runAsAction(label, () => {
    const fresh = useTaskStore.getState().tasks.find((row) => row.id === op.id)
    if (!fresh) return
    const today = formatLocalDateKey(now)
    const note = `Lists: folder "${folder.name}" (${ids.length}) on the Lists panel.`
    const entry = (fresh.noteLog ?? []).some((row) => row.text === note) ? null : makeNoteEntry(note, { date: today, time: "00:00", now })
    useTaskStore.getState().updateTask({
      ...fresh,
      ...(entry ? { noteLog: notesNewestFirst([...(fresh.noteLog ?? []), entry]) } : {}),
      attributes: {
        ...(fresh.attributes ?? {}),
        [OPERATION_ATTR.linkedListIds]: ids,
        [OPERATION_ATTR.listFolderId]: folder.id,
        [OPERATION_ATTR.panels]: panelsWith(fresh, backing ? ["tasks"] : [], ["lists"]),
      },
    })
  }))
  if (pending?.operationId === op.id) pending = { ...pending, folders: [] }
  if (pending && !pending.asks.length && !pending.folders.length) pending = null
  return say(`Lists: "${folder.name}" (${ids.length}) on the Lists panel.`, "snapshot · lists", { undoLabel: label, openItemId: op.id })
}

/** The lane body. Null leaves the line for the next lane. */
export function tryOpsSnapshot(text: string, now = new Date()): OpsReply | null {
  const trimmed = text.trim()
  const taskIs = /^for (.+?), "([^"]*)" is the task "([^"]*)"$/i.exec(trimmed)
  if (taskIs) return applyTaskChoice(taskIs[1]!, taskIs[2]!, taskIs[3]!, now)
  const taskNone = /^for (.+?), "([^"]*)" is none of these$/i.exec(trimmed)
  if (taskNone) return applyTaskChoice(taskNone[1]!, taskNone[2]!, null, now)
  const folderIs = /^the list folder for (.+?) is "([^"]+)"$/i.exec(trimmed)
  if (folderIs) return applyFolderChoice(folderIs[1]!, folderIs[2]!, now)
  const plan = readSnapshot(text, now)
  if (!plan) return null
  const all = useTaskStore.getState().tasks.filter((t) => isOperation(t))
  const live = all.filter((t) => !isArchivedOperation(t))
  const pool = (list: Task[]) => list.map((t) => ({ id: t.id, name: itemTitle(t) }))
  let hit = resolveName(plan.name, pool(live))
  if (hit.status === "none") hit = resolveName(plan.name, pool(all))
  if (hit.status === "none") return say(`I don't have an operation called ${plan.name}.`, "snapshot · missing")
  if (hit.status === "ambiguous") {
    return say(`${plan.name} fits more than one operation.`, "snapshot · which", {
      choices: hit.candidates.map((c) => ({ label: c.name, text: quoted(text, plan.name, c.name) })),
    })
  }
  const op = all.find((t) => t.id === hit.candidate.id)
  return op ? applySnapshot(op, plan, now) : null
}
