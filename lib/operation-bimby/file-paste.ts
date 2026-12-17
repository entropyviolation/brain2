/**
 * lib/operation-bimby/file-paste.ts — Write a classified paste onto one operation
 *
 * A work log becomes sittings: each range is a row on the operation's activity
 * log and a time block on its pen, with the words as the note. An objective
 * that matches an open to-do or phase is marked done at that sitting's end.
 * A line that is still open, or a sitting that runs until now and does not say
 * it finished, stays on the note. A note, a resource, or an update is kept on
 * the notes and is not turned into to-dos. One undo step.
 */

import { discardUndo, holdUndo, runAsAction } from "@/lib/action-history"
import { runWithoutCompletionPopup } from "@/lib/completion-events"
import { withCompleted } from "@/lib/completion-status"
import { formatLocalDateKey } from "@/lib/date-utils"
import { makeNoteEntry, notesNewestFirst } from "@/lib/item-notes"
import { withItemWriteSource } from "@/lib/item-write-source"
import { ensureOperationPen } from "@/lib/operation-work-session"
import { planTaskStatuses, type ProgressClause } from "@/lib/ops-bimby/task-status"
import { sittingNote, type SnapshotSitting } from "@/lib/ops-bimby/snapshot"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { formatDuration, minutesToTimeString } from "@/lib/time-entries"
import type { TimeEntry } from "@/lib/time-entries"
import type { FieldEstimate, Task, TimeLogEntry } from "@/lib/types"
import type { OpWorld } from "./world"
import { readTell } from "./read"
import { objectivesIn, readWorkLog, type PasteKind } from "./paste"

const BASIS = "Work log pasted to the Operation BIMBY"
const MARK = "Work log"

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`
}

function atClock(date: string, min: number): Date {
  const [y, m, d] = date.split("-").map(Number)
  const capped = min >= 24 * 60 ? 0 : min
  const day = min >= 24 * 60 ? (d ?? 1) + 1 : (d ?? 1)
  return new Date(y!, (m ?? 1) - 1, day, Math.floor(capped / 60), capped % 60)
}

function noteKey(entry: { date: string; time?: string; text: string }): string {
  return `${entry.date}|${entry.time ?? ""}|${entry.text}`
}

function sittingLength(sitting: SnapshotSitting): number {
  if (sitting.endDate === sitting.date) return Math.max(0, sitting.endMin - sitting.startMin)
  return Math.max(0, 24 * 60 - sitting.startMin) + sitting.endMin
}

function slicesOf(sitting: SnapshotSitting): { date: string; start: number; end: number }[] {
  if (sitting.endDate === sitting.date) {
    return sitting.endMin > sitting.startMin ? [{ date: sitting.date, start: sitting.startMin, end: sitting.endMin }] : []
  }
  const out = [{ date: sitting.date, start: sitting.startMin, end: 24 * 60 }]
  if (sitting.endMin > 0) out.push({ date: sitting.endDate, start: 0, end: sitting.endMin })
  return out
}

function workMark(date: string, start: number, end: number): string {
  return `${MARK} ${date} ${start}-${end}`
}

function othersCover(date: string, start: number, end: number, scopeId: string, taskId: string, entries: TimeEntry[]): number {
  const blocked = new Set<number>()
  for (const entry of entries) {
    if (entry.kind === "instant" || entry.date !== date || entry.scopeId !== scopeId) continue
    if (entry.endMin <= entry.startMin) continue
    if (entry.taskId === taskId || (entry.notes ?? "").includes(`${MARK} `)) continue
    const lo = Math.max(start, entry.startMin)
    const hi = Math.min(end, entry.endMin)
    for (let minute = lo; minute < hi; minute++) blocked.add(minute)
  }
  return blocked.size
}

function finishIds(id: string, world: OpWorld): string[] {
  const phase = world.phases.find((p) => p.id === id && !p.done)
  if (!phase) return [id]
  return [phase.id, ...phase.steps.filter((step) => !step.done).map((step) => step.id)]
}

interface Finish {
  id: string
  title: string
  when: Date
  certainty: "exact" | "estimated"
  line: string
}

function finishesFor(world: OpWorld, sittings: SnapshotSitting[]): { done: Finish[]; unsure: string[]; held: number } {
  const open = [
    ...world.todos.filter((todo) => !todo.done).map((todo) => ({ id: todo.id, title: todo.title })),
    ...world.phases.filter((phase) => !phase.done).map((phase) => ({ id: phase.id, title: phase.title })),
  ]
  const done: Finish[] = []
  const unsure: string[] = []
  const seen = new Set<string>()
  let held = 0
  for (const sitting of sittings) {
    const objectives = objectivesIn(sitting)
    held += objectives.filter((row) => !row.mayFinish).length
    const clauses: ProgressClause[] = objectives.filter((row) => row.mayFinish).map((row) => ({ text: row.text, where: "Work log" }))
    if (!clauses.length || !open.length) continue
    const planned = planTaskStatuses(clauses, open)
    for (const ask of planned.ask) if (unsure.length < 3) unsure.push(ask.text)
    const when = atClock(sitting.endDate, sitting.endMin)
    const certainty = sitting.endWhy === "range" ? "exact" : "estimated"
    for (const write of planned.sure) {
      for (const id of finishIds(write.taskId, world)) {
        if (seen.has(id)) continue
        seen.add(id)
        const title = open.find((row) => row.id === id)?.title ?? world.todos.find((todo) => todo.id === id)?.title ?? write.title
        done.push({ id, title, when, certainty, line: write.lines[0] ?? write.title })
      }
    }
  }
  return { done, unsure, held }
}

function doneTask(task: Task, finish: Finish, now: Date): Task {
  const estimate: FieldEstimate = { field: "completedDate", kind: "anchor", basis: BASIS, generatedAt: now.toISOString() }
    const note = makeNoteEntry(`Done from a work log.\n${finish.line}`, {
    date: formatLocalDateKey(finish.when),
    time: minutesToTimeString(finish.when.getHours() * 60 + finish.when.getMinutes()),
    now,
  })
  return {
    ...withCompleted(task, true),
    completed: true,
    stage: "completed",
    completedDate: finish.when,
    completedCertainty: finish.certainty,
    ...(finish.certainty === "estimated" ? { estimates: [...(task.estimates ?? []).filter((e) => e.field !== "completedDate"), estimate] } : {}),
    ...(note ? { noteLog: notesNewestFirst([...(task.noteLog ?? []), note]) } : {}),
  }
}

export interface FiledPaste {
  text: string
  wrote: string[]
  undoLabel?: string
}

/** File a work log: time blocks, notes, and the to-dos it finishes. */
export function applyWorkLog(world: OpWorld, text: string, now = new Date()): FiledPaste {
  const { sittings } = readWorkLog(text, now)
  if (sittings.length < 2) return applyKeptPaste(world, "note", text, now)
  const { done, unsure, held } = finishesFor(world, sittings)
  const label = `Operation BIMBY: work log on ${world.title}`
  const wrote: string[] = []
  const marked: string[] = []
  let blocked = 0
  let changed = false
  const undoHold = holdUndo(label)

  withItemWriteSource({ surface: "bim", name: "Operation BIMBY" }, () =>
    runWithoutCompletionPopup(() => runAsAction(label, () => {
      const store = useTaskStore.getState()
      const loaded = store.tasks.find((task) => task.id === world.id)
      if (!loaded) return
      // The pen write spreads the operation it is given. Do it before the log
      // is saved, then read the operation back, so the pen does not replace the log.
      const pen = ensureOperationPen(loaded)
      const fresh = useTaskStore.getState().tasks.find((task) => task.id === world.id) ?? loaded
      const sameLogs = sittings.every((sitting, index) => {
        const id = `op-worklog-${fresh.id}-${sitting.date}-${sitting.startMin}-${sitting.endMin}-${index}`
        const prev = (fresh.timeLogs ?? []).find((row) => row.id === id)
        return !!prev && prev.notes === sittingNote(sitting) && prev.activityLabel === sitting.label
      })
      const sameNotes = sittings.every((sitting) => (fresh.noteLog ?? []).some((row) => row.text === sittingNote(sitting)))
      const sameDone = done.every((finish) => useTaskStore.getState().tasks.find((task) => task.id === finish.id)?.completed)
      if (sameLogs && sameNotes && sameDone) return

      const have = new Set((fresh.noteLog ?? []).map(noteKey))
      const additions: NonNullable<Task["noteLog"]> = []
      const add = (body: string, date: string, time: string) => {
        const entry = makeNoteEntry(body, { date, time, now })
        if (!entry || have.has(noteKey(entry))) return
        have.add(noteKey(entry))
        additions.push(entry)
      }
      for (const sitting of sittings) add(sittingNote(sitting), sitting.date, minutesToTimeString(sitting.startMin))
      const last = sittings[sittings.length - 1]!
      add(text.trim(), last.date, minutesToTimeString(last.startMin))

      const logs = new Map((fresh.timeLogs ?? []).map((row) => [row.id, row]))
      sittings.forEach((sitting, index) => {
        const row: TimeLogEntry = {
          id: `op-worklog-${fresh.id}-${sitting.date}-${sitting.startMin}-${sitting.endMin}-${index}`,
          date: sitting.date,
          startTime: minutesToTimeString(sitting.startMin),
          endTime: sitting.endMin >= 24 * 60 ? "24:00" : minutesToTimeString(sitting.endMin),
          durationMinutes: sittingLength(sitting),
          notes: sittingNote(sitting),
          activityLabel: sitting.label,
          taskId: fresh.id,
        }
        const prev = logs.get(row.id)
        if (!prev || prev.notes !== row.notes || prev.durationMinutes !== row.durationMinutes || prev.activityLabel !== row.activityLabel) changed = true
        logs.set(row.id, row)
      })

      if (additions.length) changed = true
      useTaskStore.getState().updateTask({
        ...fresh,
        noteLog: notesNewestFirst([...(fresh.noteLog ?? []), ...additions]),
        timeLogs: [...logs.values()],
      })
      if (additions.length) wrote.push(`${additions.length} note${additions.length === 1 ? "" : "s"} on the operation.`)

      const titles: string[] = []
      for (const finish of done) {
        const task = useTaskStore.getState().tasks.find((row) => row.id === finish.id)
        if (!task || task.completed) continue
        useTaskStore.getState().updateTask(doneTask(task, finish, now))
        titles.push(finish.title)
        marked.push(finish.title)
        changed = true
      }
      if (titles.length) wrote.push(`Done at the sitting: ${titles.join("; ")}`)

      if (!pen) return
      const tracking = useTimeTrackingStore.getState()
      const order = sittings.map((sitting, index) => ({ sitting, index })).sort((a, b) => sittingLength(b.sitting) - sittingLength(a.sitting) || a.sitting.startMin - b.sitting.startMin)
      for (const { sitting } of order) {
        const note = `${sittingNote(sitting)}\n\n${workMark(sitting.date, sitting.startMin, sitting.endMin)}`
        for (const slice of slicesOf(sitting)) {
          blocked += othersCover(slice.date, slice.start, slice.end, pen.scopeId, fresh.id, tracking.entries)
          const gaps = gapsBesidesOthers(slice.date, slice.start, slice.end, pen.scopeId, fresh.id, useTimeTrackingStore.getState().entries)
          for (const [start, end] of gaps) {
            tracking.paintMinutes(slice.date, pen.scopeId, start, end, pen.penId, undefined, undefined, sitting.endWhy === "range" ? undefined : "estimated", {
              title: sitting.label,
              notes: note,
              taskId: fresh.id,
              clockCertainty: sitting.endWhy === "range" ? undefined : "estimated",
            })
            changed = true
          }
        }
      }
    })),
  )

  if (!changed) discardUndo(label)
  else undoHold.commit()
  const minutes = sittings.reduce((n, sitting) => n + sittingLength(sitting), 0)
  const lines = [
    "I read this as a work log.",
    `${sittings.length} sittings, ${formatDuration(minutes)}, on the activity log. Each one is a time block with its note.`,
  ]
  if (!changed) lines.push("This log was already filed.")
  else {
    if (marked.length) lines.push(`Marked ${marked.length} planned item${marked.length === 1 ? "" : "s"} done at those times.`)
    else lines.push("No open to-do matched closely enough to mark done. The objectives stay on the blocks.")
    if (held) lines.push(`${held} line${held === 1 ? "" : "s"} still open, left on the notes.`)
    if (unsure[0]) lines.push(`Unsure which to-do is “${clip(unsure[0], 80)}”.`)
    if (blocked) lines.push(`${formatDuration(blocked)} was already on the grid under something else, so I left it.`)
    lines.push("Undo takes it all back.")
  }
  return { text: lines.join(" "), wrote, ...(changed ? { undoLabel: label } : {}) }
}

function gapsBesidesOthers(date: string, start: number, end: number, scopeId: string, taskId: string, entries: TimeEntry[]): [number, number][] {
  const blocked = new Set<number>()
  for (const entry of entries) {
    if (entry.kind === "instant" || entry.date !== date || entry.scopeId !== scopeId) continue
    if (entry.endMin <= entry.startMin) continue
    if (entry.taskId === taskId || (entry.notes ?? "").includes(`${MARK} `)) continue
    const lo = Math.max(start, entry.startMin)
    const hi = Math.min(end, entry.endMin)
    for (let minute = lo; minute < hi; minute++) blocked.add(minute)
  }
  const gaps: [number, number][] = []
  let minute = start
  while (minute < end) {
    if (blocked.has(minute)) {
      minute++
      continue
    }
    let to = minute
    while (to < end && !blocked.has(to)) to++
    gaps.push([minute, to])
    minute = to
  }
  return gaps
}

const KEPT: Record<"note" | "resource" | "update", { lead: string; prefix: string }> = {
  note: { lead: "I read this as notes and kept them on the operation.", prefix: "" },
  resource: { lead: "I read this as a resource and kept it on the notes.", prefix: "Resource:\n" },
  update: { lead: "I read this as an update and kept it on the notes.", prefix: "Update:\n" },
}

/** A note, a resource list, or a status update. No new to-dos. An update can mark ones it says are done. */
export function applyKeptPaste(world: OpWorld, kind: Extract<PasteKind, "note" | "resource" | "update">, text: string, now = new Date()): FiledPaste {
  const spec = KEPT[kind]
  const tell = kind === "update" ? readTell(text, world, now) : null
  const label = `Operation BIMBY: ${kind} on ${world.title}`
  const wrote: string[] = []
  let changed = false
  const undoHold = holdUndo(label)
  withItemWriteSource({ surface: "bim", name: "Operation BIMBY" }, () =>
    runWithoutCompletionPopup(() => runAsAction(label, () => {
      const fresh = useTaskStore.getState().tasks.find((task) => task.id === world.id)
      if (!fresh) return
      const body = `${spec.prefix}${text.trim()}`
      const time = minutesToTimeString(now.getHours() * 60 + now.getMinutes())
      const date = formatLocalDateKey(now)
      const entry = makeNoteEntry(body, { date, time, now })
      const have = (fresh.noteLog ?? []).some((row) => row.text === body)
      if (entry && !have) {
        useTaskStore.getState().updateTask({ ...fresh, noteLog: notesNewestFirst([...(fresh.noteLog ?? []), entry]) })
        wrote.push("Kept on notes.")
        changed = true
      }
      if (!tell) return
      const titles: string[] = []
      for (const row of tell.done) {
        const task = useTaskStore.getState().tasks.find((item) => item.id === row.id)
        if (!task || task.completed) continue
        const finish: Finish = {
          id: row.id,
          title: world.todos.find((todo) => todo.id === row.id)?.title ?? task.description,
          when: now,
          certainty: tell.when.certainty === "exact" ? "exact" : "estimated",
          line: row.why,
        }
        useTaskStore.getState().updateTask(doneTask(task, finish, now))
        titles.push(finish.title)
        changed = true
      }
      if (titles.length) wrote.push(`Done: ${titles.join("; ")}`)
    })),
  )
  if (!changed) discardUndo(label)
  else undoHold.commit()
  const textOut = [
    spec.lead,
    "Nothing was added to To do.",
    wrote.some((line) => line.startsWith("Done")) ? "To-dos the update says are finished were marked done." : "",
    changed ? "Undo takes it back." : "It was already there.",
  ].filter(Boolean).join(" ")
  return { text: textOut, wrote, ...(changed ? { undoLabel: label } : {}) }
}
