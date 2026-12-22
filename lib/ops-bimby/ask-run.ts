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
 * - "to do next for the lighthouse film (doing rn): titles, score, export" puts each step on its To do in that order,
 *   keeps the plan on its Notes, and, said "doing rn", starts a work sitting on it (Activity from now).
 * - Then "finished the titles and score is done too, doing export rn" ticks those steps and puts what you are on
 *   now on the sitting's Now list, tied to its to-do. The operation is the one you are working on, or the one
 *   whose steps were said in the last 6 hours, or the only one whose open steps the line names twice.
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
import { operationTime, operationTimeContributors, type OperationTime } from "@/lib/operation-links"
import { trackedTimeForItems } from "@/lib/tracked-time"
import { readBeforeAsk } from "@/lib/before-bimby/parse"
import { localDayKey } from "@/lib/reviews-store"
import { clock, dayWords, length, looksLikeDoneTell, readFollowUp, readLastAsk, readWhenAsk, sittingMinutes, sittings, type Sitting } from "./last"
import { folderEvidence, folderLine, folderSittingsFor, holdsFolder, lastFolderDayFor, tryFolderTell } from "@/lib/operation-folders/run"
import { refreshFolderEvents } from "@/lib/operation-folders/client"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { findOperationTaskList } from "@/lib/operation-lists"
import { formatDuration } from "@/lib/time-entries"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { addOperationListTask, renameOperation } from "@/components/Operations/operation-actions"
import { readRename } from "@/lib/operation-bimby/rename"
import { namedIn, readOpsNext, readOpsProgress, readOpsQuestion, readOpsRanking, readOpsUpdate, type OpsNext, type OpsProgress, type OpsUpdate } from "./ask"
import { addWorkCompletedObjective, addWorkNowObjective, attachWorkNowObjective, startWorkingOnOperation } from "@/lib/operation-work-session"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { nameKey } from "./read"
import { recentOperationId, rememberOperation, type OpsReply } from "./run"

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

// ---------------------------------------------------------------- when did I last work on it

/** The operation and day the last "last worked" answer named: "for how long?" and "what did I get done?" mean them. */
let talk: { opId: string; day: string | null; at: number; waitingDone: boolean } | null = null
/** How long a follow-up leans on that answer. */
export const FOLLOW_MS = 15 * 60_000

export function resetOpsAskForTests(): void {
  talk = null
  inPlay = null
}

const dayOf = (d: Date | string | undefined) => (d ? localDayKey(new Date(d)) : "")

/** The operation's blocks (its pens, its clock, its items), newest first. */
function opBlocks(op: Task) {
  const { entries, scopes } = useTimeTrackingStore.getState()
  const { contributors } = operationTimeContributors(op, tasks(), scopes, entries)
  return trackedTimeForItems(contributors, entries).entries
}

/** What got done on the operation that day: to-dos and phases checked, notes kept, block titles. */
function doneOn(op: Task, day: string): { checked: string[]; notes: string[]; blocks: string[] } {
  const checked = [...todosOf(op), ...getPhases(op.id, tasks())].filter((t) => t.completed && dayOf(t.completedDate) === day).map(itemTitle)
  const notes = (op.noteLog ?? []).filter((n) => n.date === day).map((n) => n.text)
  const title = itemTitle(op).toLowerCase()
  const blocks = [...new Set(opBlocks(op).filter((e) => e.date === day).flatMap((e) => [e.title?.trim(), e.notes?.trim()]).filter((x): x is string => !!x && x.toLowerCase() !== title))]
  return { checked, notes, blocks }
}

function sittingText(s: readonly Sitting[]): string {
  return s.map((x) => `${clock(x.startMin)}–${clock(x.endMin)}`).join(", ")
}

function lastAnswer(op: Task, now: Date): OpsReply {
  const title = itemTitle(op)
  const time = readTime(op)
  const tracked = time.days.at(-1) ?? null
  // A folder the operation holds (`lib/operation-folders/`) can show a newer day than Tracking. Inferred, never added to time.
  const folderDay = lastFolderDayFor(op)
  if (folderDay && (!tracked || folderDay > tracked)) return dayAnswer(op, folderDay, now, "last")
  const day = tracked
  if (!day) {
    // No time anywhere: the newest thing done or noted on it is the last touch.
    const touches = [
      ...todosOf(op).filter((t) => t.completed && t.completedDate).map((t) => ({ day: dayOf(t.completedDate), what: `checked off ${itemTitle(t)}` })),
      ...(op.noteLog ?? []).filter((n) => n.date).map((n) => ({ day: n.date!, what: `note: ${n.text.slice(0, 80)}` })),
    ].sort((a, b) => b.day.localeCompare(a.day))
    const touch = touches[0]
    talk = { opId: op.id, day: touch?.day ?? null, at: now.getTime(), waitingDone: false }
    rememberOperation(op.id, now)
    return say(
      touch
        ? `${title}: no time is logged on it. The last thing on it was ${dayWords(touch.day, now)}: ${touch.what}.`
        : `${title}: no time is logged on it, and nothing on it is checked off or noted. Paint a block with its pen, or link a pen to it, and I can say.`,
      "last · no time",
      { show: { title, itemIds: [op.id] } },
    )
  }
  return dayAnswer(op, day, now, "last")
}

/**
 * One day on an operation: its tracked sittings, and the sittings its folders show, labeled inferred. `last` words it
 * as "last worked …"; `day` answers "when did I work on X today?".
 */
function dayAnswer(op: Task, day: string, now: Date, kind: "last" | "day"): OpsReply {
  const title = itemTitle(op)
  const time = readTime(op)
  const s = sittings(opBlocks(op), day)
  const mins = sittingMinutes(s)
  const folder = folderSittingsFor(op, day)
  const fromFolder = folderLine(folder)
  talk = { opId: op.id, day, at: now.getTime(), waitingDone: false }
  rememberOperation(op.id, now)
  const trackedText = s.length ? `${sittingText(s)} (${length(mins)}${s.length > 1 ? ` in ${s.length} sittings` : ""})` : ""
  const head =
    kind === "last"
      ? `${title}: last worked ${dayWords(day, now)}${trackedText ? `, ${trackedText}` : fromFolder ? ", going by its folder" : ""}.`
      : s.length
        ? `${title}, ${dayWords(day, now)}: tracked ${trackedText}.`
        : fromFolder
          ? `${title}, ${dayWords(day, now)}: nothing tracked, but its folder shows work.`
          : `${title}: nothing tracked ${dayWords(day, now)}${holdsFolder(op) ? ", and nothing was added or saved in its folder" : ""}.`
  const lines = [head, ...(fromFolder ? [fromFolder] : []), ...(s.length || fromFolder ? [`Ask “what did I get done?” for what that day left on it.`] : [])]
  return say(lines.join("\n"), kind === "last" ? (s.length ? "last" : "last · folder") : `day${fromFolder ? " · folder" : ""}`, {
    show: { title, itemIds: [op.id] },
    evidence: [
      `Operation: ${title}`,
      ...time.sources.map((x) => `${x.label}: ${formatDuration(x.minutes)}`),
      ...s.map((x) => `${day} ${clock(x.startMin)}–${clock(x.endMin)}${x.titles.length ? ` · ${x.titles.join(", ")}` : ""}`),
      ...folderEvidence(folder),
    ],
  })
}

function followUp(kind: "long" | "done", now: Date): OpsReply | null {
  const op = talk ? byId(talk.opId) : null
  if (!talk || !op) return null
  const title = itemTitle(op)
  talk.at = now.getTime()
  if (!talk.day) return say(`${title} has no day with time on it, so I can't say ${kind === "long" ? "how long" : "what got done"}.`, `last · ${kind} · none`)
  const day = talk.day
  if (kind === "long") {
    const s = sittings(opBlocks(op), day)
    const time = readTime(op)
    return say(
      [
        `${dayWords(day, now)}: ${length(sittingMinutes(s))} tracked on ${title}${s.length ? `, ${sittingText(s)}` : ""}.`,
        ...(folderLine(folderSittingsFor(op, day)) ? [folderLine(folderSittingsFor(op, day))!] : []),
        `In all: ${formatDuration(time.total)} tracked over ${time.days.length} day${time.days.length === 1 ? "" : "s"}.`,
      ].join("\n"),
      "last · how long",
      { evidence: [...s.map((x) => `${day} ${clock(x.startMin)}–${clock(x.endMin)}`), ...folderEvidence(folderSittingsFor(op, day))] },
    )
  }
  const got = doneOn(op, day)
  if (!got.checked.length && !got.notes.length && !got.blocks.length) {
    talk.waitingDone = true
    return say(`Nothing on ${title} was checked off or noted ${dayWords(day, now)}, and its blocks have no titles. What did you get done? Tell me and I'll keep it on its Notes for that day.`, "last · done · asked")
  }
  const lines = [`On ${title}, ${dayWords(day, now)}:`]
  if (got.checked.length) lines.push(...got.checked.map((c) => `✓ ${c}`))
  if (got.notes.length) lines.push(...got.notes.map((n) => `Note: ${n}`))
  if (got.blocks.length) lines.push(...got.blocks.slice(0, 5).map((b) => `Block: ${b}`))
  lines.push("Anything else? Tell me and I'll keep it on its Notes for that day.")
  talk.waitingDone = true
  return say(lines.join("\n"), "last · done", { evidence: [...got.checked.map((c) => `Checked: ${c}`), ...got.notes.map((n) => `Note: ${n}`)] })
}

/** The answer to "what did I get done?", told: kept on the operation's Notes, dated the day asked about. */
function keepDone(text: string, now: Date): OpsReply | null {
  const op = talk ? byId(talk.opId) : null
  if (!talk || !op || !talk.day) return null
  const title = itemTitle(op)
  const label = `BIM: note on ${title}`
  write(label, () => {
    const fresh = byId(op.id)
    const entry = makeNoteEntry(text.trim(), { now, date: talk!.day! })
    if (fresh && entry) useTaskStore.getState().updateTask({ ...fresh, noteLog: [...(fresh.noteLog ?? []), entry] })
  })
  const day = talk.day
  talk = null
  return say(`Kept on ${title}'s Notes for ${dayWords(day, now)}: ${text.trim()}`, "last · done · kept", { undoLabel: label, openItemId: op.id })
}

/** A name with no operation: the Activity pens and items whose names say it, newest block first. */
function lastByName(name: string, now: Date): OpsReply {
  const { entries, scopes } = useTimeTrackingStore.getState()
  const key = nameKey(name).replace(/\s+/g, "")
  const pens = scopes.flatMap((sc) => sc.id === "location" || sc.id === "screentime" ? [] : sc.pens.filter((p) => nameKey(p.name).replace(/\s+/g, "").includes(key)).map((p) => p.id))
  const hit = entries.filter((e) => pens.includes(e.penId)).sort((a, b) => b.date.localeCompare(a.date) || b.endMin - a.endMin)[0]
  if (!hit) return say(`No operation, pen or item called “${name}” has time on it. If it goes by another name, ask with that name.`, "last · unknown")
  const s = sittings(entries.filter((e) => pens.includes(e.penId)), hit.date)
  return say(`${name}: last worked ${dayWords(hit.date, now)}, ${sittingText(s)} (${length(sittingMinutes(s))}). It is a pen, not an operation.`, "last · pen")
}

// ---------------------------------------------------------------- next steps, and what happened to them

/** How long an operation whose steps you just said stays the one a bare "finished X, doing Y" is about. */
export const PROGRESS_MS = 6 * 60 * 60_000
/** The operation whose next steps were said last. Also the live work sitting's operation, read fresh each time. */
let inPlay: { opId: string; at: number } | null = null

const clockOf = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })

function noteOn(id: string, text: string, now: Date): void {
  const fresh = byId(id)
  const entry = makeNoteEntry(text, { now })
  if (fresh && entry) useTaskStore.getState().updateTask({ ...fresh, noteLog: [...(fresh.noteLog ?? []), entry] })
}

function liveSessionOn(opId: string) {
  const s = useWorkSessionStore.getState().session
  return s?.operationId === opId ? s : null
}

function applyNext(op: Task, next: OpsNext, raw: string, now: Date): OpsReply {
  const title = itemTitle(op)
  const label = `BIM: next steps for ${title}`
  const added: string[] = []
  const kept: string[] = []
  const already = liveSessionOn(op.id)
  write(label, () => {
    const before = todosOf(op)
    for (const what of next.todo) {
      const have = before.find((t) => !t.completed && nameKey(itemTitle(t)) === nameKey(what))
      if (have) {
        kept.push(itemTitle(have))
        continue
      }
      if (addOperationListTask(op.id, what)) added.push(what)
    }
    noteOn(op.id, `Next: ${next.todo.join(" → ")}`, now)
    if (next.doing && !already) startWorkingOnOperation(op.id, now)
  })
  rememberOperation(op.id, now)
  inPlay = { opId: op.id, at: now.getTime() }
  const sitting = liveSessionOn(op.id)
  const open = todosOf(op).filter((t) => !t.completed)
  const lines = [
    `${title}: next, in this order:`,
    ...next.todo.map((t, i) => `${i + 1}. ${t}`),
    added.length && kept.length ? `${added.length} added to its To do; ${kept.length} ${kept.length === 1 ? "was" : "were"} already there.` : kept.length ? "All of them were already on its To do." : `All ${added.length} added to its To do.`,
    ...(open.length > next.todo.length ? [`It has ${open.length - next.todo.length} other open to-do${open.length - next.todo.length === 1 ? "" : "s"} too.`] : []),
    ...(sitting ? [`${already ? "Still working on it" : "Working on it now"}: Activity shows ${title} from ${clockOf(new Date(sitting.startedAt))}. Tell me as each one is done.`] : []),
    "The plan is on its Notes. Undo takes it all back.",
  ]
  return say(lines.join("\n"), next.doing ? "next steps · working" : "next steps", {
    undoLabel: label,
    show: { title, itemIds: [op.id] },
    openItemId: op.id,
    evidence: [`Operation: ${title}`, ...added.map((a) => `To do added: ${a}`), ...kept.map((k) => `Already on its To do: ${k}`)],
  })
}

/** The operations a bare progress line may be about, most likely first, each with its open steps read. */
function progressCandidates(text: string, now: Date, named: Task | null): { op: Task; open: Task[]; read: OpsProgress }[] {
  if (inPlay && now.getTime() - inPlay.at > PROGRESS_MS) inPlay = null
  const read = (op: Task) => {
    const open = todosOf(op).filter((t) => !t.completed)
    return { op, open, read: readOpsProgress(text, open.map(itemTitle)) }
  }
  const hits = (r: { read: OpsProgress }) => r.read.done.length + r.read.doing.length
  if (named) {
    const r = read(named)
    return hits(r) ? [r] : []
  }
  const sure = [useWorkSessionStore.getState().session?.operationId, inPlay?.opId].filter((id, i, a): id is string => !!id && a.indexOf(id) === i)
  for (const id of sure) {
    const op = byId(id)
    if (!op || op.completed) continue
    const r = read(op)
    if (hits(r)) return [r]
  }
  // No operation in play: only one whose open steps the line names at least twice.
  const live = tasks().filter((t) => isOperation(t) && !t.completed && !isArchivedOperation(t) && !sure.includes(t.id))
  const many = live.map(read).filter((r) => hits(r) >= 2)
  return many.length === 1 ? many : []
}

function applyProgress(op: Task, open: readonly Task[], prog: OpsProgress, raw: string, now: Date): OpsReply {
  const title = itemTitle(op)
  const label = `BIM: progress on ${title}`
  const done = prog.done.map((i) => open[i]!)
  const doing = prog.doing.map((i) => open[i]!)
  const already = liveSessionOn(op.id)
  runWithoutCompletionPopup(() =>
    write(label, () => {
      const store = useTaskStore.getState()
      prog.done.forEach((i) => {
        const cur = byId(open[i]!.id)
        if (!cur) return
        // Said just now: the time of telling, exact.
        store.updateTask({ ...withCompleted(cur, true), completed: true, stage: "completed", completedDate: now, completedCertainty: "exact" })
        if (prog.said[i]) noteOn(cur.id, prog.said[i]!, now)
      })
      // Saying what you are on now is working on it: a sitting starts if none is running on it.
      if (doing.length && !already) startWorkingOnOperation(op.id, now)
      if (liveSessionOn(op.id)) {
        for (const t of done) addWorkCompletedObjective(itemTitle(t), now)
        for (const t of doing) {
          const rows = liveSessionOn(op.id)?.nowObjectives ?? []
          if (rows.some((r) => !r.completedAt && r.taskId === t.id)) continue
          const after = addWorkNowObjective(itemTitle(t), now, "now")
          const row = after?.nowObjectives?.filter((r) => r.text === itemTitle(t) && !r.taskId).at(-1)
          if (row) attachWorkNowObjective(row.id, { taskId: t.id })
        }
      }
      noteOn(op.id, `Progress: ${raw.trim()}`, now)
    }),
  )
  rememberOperation(op.id, now)
  inPlay = { opId: op.id, at: now.getTime() }
  const left = todosOf(op).filter((t) => !t.completed && !doing.some((d) => d.id === t.id))
  const sitting = liveSessionOn(op.id)
  const lines = [
    `${title}:`,
    ...done.map((t, k) => `✓ ${itemTitle(t)}${prog.said[prog.done[k]!] ? ` (${prog.said[prog.done[k]!]})` : ""}`),
    ...(doing.length ? [`Now: ${doing.map(itemTitle).join(", ")}`] : []),
    left.length ? `After that: ${left.slice(0, 6).map(itemTitle).join(", ")}${left.length > 6 ? ` and ${left.length - 6} more` : ""}` : doing.length ? "Nothing else is open on it." : "Nothing is left open on it.",
    ...(sitting ? [`${already ? "On it" : "Working on it now"} since ${clockOf(new Date(sitting.startedAt))}; the Activity block lists what you did and what you're on.`] : []),
    "Undo takes it back.",
  ]
  return say(lines.join("\n"), `progress${done.length ? " · done" : ""}${doing.length ? " · doing" : ""}`, {
    undoLabel: label,
    show: { title, itemIds: [op.id, ...done.map((t) => t.id), ...doing.map((t) => t.id)] },
    openItemId: op.id,
    evidence: [`Operation: ${title}`, ...done.map((t) => `Checked: ${itemTitle(t)}`), ...doing.map((t) => `On now: ${itemTitle(t)}`)],
  })
}

/** The lane body. Null leaves the line for the next lane. */
function applyRename(op: Task, to: string, now: Date): OpsReply {
  const was = itemTitle(op)
  rememberOperation(op.id, now)
  if (was.trim() === to.trim()) return say(`It is already called “${to}”.`, "rename")
  const label = `Operations BIMBY: rename ${was}`
  runAsAction(label, () => withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () => renameOperation(op.id, to)))
  return say(`Renamed “${was}” to “${to}”. Its to-do list and Docs folder follow the name.`, "rename", { undoLabel: label, openItemId: op.id })
}

export function tryOpsAsk(text: string, now = new Date()): OpsReply | null {
  if (talk && now.getTime() - talk.at > FOLLOW_MS) talk = null
  const follow = talk ? readFollowUp(text) : null
  if (follow) return followUp(follow, now)
  if (talk?.waitingDone && looksLikeDoneTell(text) && !readLastAsk(text)) return keepDone(text, now)
  // "How many minutes until Carl gets back?" counts down to an event; "what do I have to do before Carl gets home"
  // asks for that event's list. Both are the Before BIMBY's, even when an operation is named for the event (the
  // lane shadow check, 2026-12-16, found that operation answering "no time logged yet"). Time spent stays here.
  if (readBeforeAsk(text) && !/\b(?:spent|logged|tracked|clocked)\b/i.test(text)) return null
  const all = tasks().filter((t) => isOperation(t))
  // "rename christmas cards to holiday reel", or "change the name of the operation to …" just after naming one.
  const rename = readRename(text)
  if (rename) {
    const live = [...all.filter((t) => !isArchivedOperation(t)), ...all.filter((t) => isArchivedOperation(t))]
    const recent = recentOperationId(now)
    const op = rename.from ? namedIn(rename.from, live, itemTitle)?.op : recent ? live.find((t) => t.id === recent) : undefined
    if (op) return applyRename(op, rename.to, now)
    if (rename.from) return null
  }
  const when = readWhenAsk(text)
  if (when) {
    const live = [...all.filter((t) => !isArchivedOperation(t)), ...all.filter((t) => isArchivedOperation(t))]
    const hit = namedIn(when.name, live, itemTitle)
    if (hit) return dayAnswer(hit.op, dayOf(when.day === "today" ? now : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12)), now, "day")
  }
  const lastName = readLastAsk(text)
  if (lastName) {
    const live = [...all.filter((t) => !isArchivedOperation(t)), ...all.filter((t) => isArchivedOperation(t))]
    const hit = namedIn(lastName, live, itemTitle)
    return hit ? lastAnswer(hit.op, now) : lastByName(lastName, now)
  }
  const ranking = readOpsRanking(text)
  if (ranking && !namedIn(text, all, itemTitle)) return rankAnswer(all, ranking, now)
  // A live operation wins a tie with an archived one by the same name.
  const ordered = [...all.filter((t) => !isArchivedOperation(t)), ...all.filter((t) => isArchivedOperation(t))]
  const named = namedIn(text, ordered, itemTitle)
  if (!named) {
    const [hit] = progressCandidates(text, now, null)
    return hit ? applyProgress(hit.op, hit.open, hit.read, text, now) : null
  }
  const op = named.op
  const question = readOpsQuestion(text)
  if (question) {
    rememberOperation(op.id, now)
    return question === "time" ? timeAnswer(op, now) : statusAnswer(op, now)
  }
  const update = readOpsUpdate(text, named.at, named.end)
  if (update) return applyUpdate(op, update, text, now)
  const next = readOpsNext(text, named.at, named.end)
  if (next) return applyNext(op, next, text, now)
  const [hit] = progressCandidates(text, now, op)
  return hit ? applyProgress(hit.op, hit.open, hit.read, text, now) : null
}

/** How long an answer waits for the Mac's folder events before it uses the copy it has. */
export const FOLDER_WAIT_MS = 3000

/**
 * The lane body: a folder tell ("assume I'm working on this operation when files change in '…'") first, then
 * `tryOpsAsk`. When an operation holds a folder and the line asks when or how much, the recorded file events are
 * fetched first (at most `FOLDER_WAIT_MS`).
 */
export async function tryOpsAskFresh(text: string, now = new Date()): Promise<OpsReply | null> {
  const told = await tryFolderTell(text, now)
  if (told) return told
  if ((readWhenAsk(text) || readLastAsk(text) || readFollowUp(text)) && tasks().some((t) => isOperation(t) && holdsFolder(t))) {
    await Promise.race([refreshFolderEvents(), new Promise((r) => setTimeout(r, FOLDER_WAIT_MS))])
  }
  return tryOpsAsk(text, now)
}
