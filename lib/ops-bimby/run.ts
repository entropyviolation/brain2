/**
 * lib/ops-bimby/run.ts — The Operations BIMBY in BIM chat
 *
 * Lane `ops`. Code only, so it works with LLM off. Each write is one undo step.
 * - "create a project under studio work called Lighthouse Film and add all this to it" makes the operation (or
 *   finds the one you already have by that name), files it under that operation (`has-part`, and its categories)
 *   or that category, and puts the notes kept in this chat in the last hour on its Notes.
 * - "lighthouse film: write the storm scene" puts a To do on that operation. Only a name you have counts.
 * - "goal: … then … then …" right after an operation was named lays it out as phases and steps on it, and keeps
 *   the line word for word on its Notes.
 */
"use client"

import { runAsAction } from "@/lib/action-history"
import { itemTitle } from "@/lib/item-utils"
import { makeNoteEntry } from "@/lib/item-notes"
import { withItemWriteSource } from "@/lib/item-write-source"
import { OP_REL, getPhases, isOperation } from "@/lib/operations"
import { OPERATION_ATTR, getOperationCategories, type OperationStage } from "@/lib/operation-types"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import {
  addOperationCategory,
  addOperationListTask,
  addPhase,
  addPhaseStep,
  createOperation,
  linkChild,
  setStage,
} from "@/components/Operations/operation-actions"
import { attachNote, notesKeptWithin } from "@/lib/notes-bimby/run"
import { nameKey, readOpsAsk, readPlan, type OpsAsk } from "./read"
import { COMPUTER_WORK, readMany, readStatus, type ManyAsk } from "./status"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { findOperationTaskList } from "@/lib/operation-lists"

export interface OpsReply {
  text: string
  route: string
  undoLabel?: string
  choices?: { label: string; text: string }[]
  evidence?: string[]
  show?: { title: string; itemIds: string[] }
  openItemId?: string
}

/** "Add all this to it" means the notes kept in this window. */
export const RECENT_NOTES_MS = 60 * 60_000
/** "goal: …" with no name goes on the operation named within this window. */
export const PLAN_FOLLOW_MS = 30 * 60_000

let last: { id: string; at: number } | null = null

export function resetOpsForTests(): void {
  last = null
}

/** The operation a following "goal: …" goes on. Set by every reply that names one. */
export function rememberOperation(id: string, now: Date): void {
  last = { id, at: now.getTime() }
}

/** The operation named here in the last `withinMs`, or null. */
export function recentOperationId(now: Date, withinMs = 30 * 60 * 1000): string | null {
  return last && now.getTime() - last.at <= withinMs ? last.id : null
}

const tasks = (): Task[] => useTaskStore.getState().tasks
const ops = (): Task[] => tasks().filter((t) => isOperation(t) && !t.completed)
const byId = (id: string) => tasks().find((t) => t.id === id) ?? null
const write = <T>(label: string, fn: () => T): T => withItemWriteSource({ surface: "bim", name: "Operations BIMBY" }, () => runAsAction(label, fn))
const say = (text: string, route: string, extra: Partial<OpsReply> = {}): OpsReply => ({ text, route: `OPS · ${route} · code`, ...extra })

/** Operations with this name: the exact name first, else names that start with it, else names that hold it. */
export function opsNamed(name: string, all: readonly Task[] = ops()): Task[] {
  const key = nameKey(name)
  if (!key) return []
  const exact = all.filter((t) => nameKey(itemTitle(t)) === key)
  if (exact.length) return exact
  const starts = all.filter((t) => nameKey(itemTitle(t)).startsWith(`${key} `))
  if (starts.length) return starts
  return all.filter((t) => ` ${nameKey(itemTitle(t))} `.includes(` ${key} `))
}

/** A category some operation already uses, matched loosely. */
function categoryNamed(name: string): string | null {
  const key = nameKey(name)
  for (const op of ops()) for (const c of getOperationCategories(op)) if (nameKey(c) === key) return c
  return null
}

function noteOn(opId: string, text: string, now: Date): void {
  const op = byId(opId)
  const entry = makeNoteEntry(text, { now })
  if (op && entry) useTaskStore.getState().updateTask({ ...op, noteLog: [...(op.noteLog ?? []), entry] })
}

function create(ask: Extract<OpsAsk, { kind: "create" }>, text: string, now: Date): OpsReply {
  // Where it goes: an operation by that name, else a category by that name, else a new category.
  let parent: Task | null = null
  let category: string | null = null
  if (ask.under) {
    const hits = opsNamed(ask.under).filter((t) => nameKey(itemTitle(t)) !== nameKey(ask.name))
    if (hits.length > 1) {
      return say(`A few operations match “${ask.under}”. Which one goes over ${ask.name}?`, "create which", {
        choices: hits.slice(0, 4).map((t) => ({ label: itemTitle(t), text: text.replace(new RegExp(ask.under!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), itemTitle(t)) })),
      })
    }
    parent = hits[0] ?? null
    if (!parent) category = categoryNamed(ask.under) ?? ask.under
  }

  const label = `BIM: operation ${ask.name}`
  const lines: string[] = []
  const evidence: string[] = []
  let op!: Task
  let existed = false
  write(label, () => {
    const have = opsNamed(ask.name).filter((t) => nameKey(itemTitle(t)) === nameKey(ask.name))
    existed = have.length > 0
    op = have[0] ?? createOperation(ask.name, parent ? { categories: getOperationCategories(parent) } : {})
    if (parent) linkChild(parent.id, OP_REL.hasPart, op.id)
    if (category) addOperationCategory(op.id, category)
    if (ask.attachRecent) {
      for (const note of notesKeptWithin(RECENT_NOTES_MS, now)) {
        attachNote(note, byId(op.id) ?? op, now)
        evidence.push(`Note: ${itemTitle(note)}`)
      }
    }
  })
  op = byId(op.id) ?? op
  last = { id: op.id, at: now.getTime() }
  const title = itemTitle(op)
  lines.push(existed ? `${title} was already in Operations. I used it.` : `Made the operation ${title} in Operations.`)
  if (parent) lines.push(`It is under ${itemTitle(parent)} (a part of it${getOperationCategories(parent).length ? `, and in ${getOperationCategories(parent).join(", ")}` : ""}).`)
  if (category) lines.push(`It is in the ${category} category.`)
  if (ask.attachRecent) {
    const n = evidence.length
    lines.push(n ? `Put ${n} note${n === 1 ? "" : "s"} kept in this chat on its Notes, each linked to the doc.` : "No notes were kept in this chat in the last hour, so nothing was added.")
  }
  lines.push("Next, tell me its goal or steps (“goal: … then …”) and they go on it as phases.")
  return say(lines.join("\n"), existed ? "create · had it" : "create", {
    undoLabel: label,
    show: { title, itemIds: [op.id] },
    openItemId: op.id,
    evidence: [`Operation: ${title}`, ...(parent ? [`Under: ${itemTitle(parent)}`] : []), ...evidence],
  })
}

function todo(op: Task, what: string, now: Date): OpsReply {
  const title = itemTitle(op)
  const label = `BIM: to do on ${title}`
  const text = what[0]!.toUpperCase() + what.slice(1)
  let item: Task | null = null
  write(label, () => {
    item = addOperationListTask(op.id, text)
  })
  last = { id: op.id, at: now.getTime() }
  if (!item) return say(`I could not open ${title}'s To do list.`, "todo miss")
  return say(`On ${title}'s To do: ${text}`, "todo", {
    undoLabel: label,
    show: { title, itemIds: [(item as Task).id] },
    evidence: [`Operation: ${title}`],
  })
}

function plan(op: Task, body: string, raw: string, now: Date): OpsReply | null {
  const read = readPlan(body)
  if (!read.phases.length) return null
  const title = itemTitle(op)
  const label = `BIM: plan ${title}`
  const have = new Set(getPhases(op.id, tasks()).map((p) => nameKey(itemTitle(p))))
  const added: string[] = []
  write(label, () => {
    for (const ph of read.phases) {
      if (have.has(nameKey(ph.title))) continue
      const phase = addPhase(op.id, ph.title)
      if (!phase) continue
      for (const step of ph.steps) addPhaseStep(op.id, phase.id, step)
      added.push(ph.steps.length ? `${ph.title}: ${ph.steps.join("; ")}` : ph.title)
    }
    noteOn(op.id, raw.trim(), now)
  })
  last = { id: op.id, at: now.getTime() }
  const lines = [
    added.length ? `${title}: ${added.length} phase${added.length === 1 ? "" : "s"}, in order.` : `${title} already has these phases.`,
    ...added.map((a, i) => `${i + 1}. ${a}`),
    ...(read.notes.length ? [`Kept as a note: ${read.notes.join(" ")}`] : []),
    "Your words are on its Notes as you wrote them. Undo takes it all back.",
  ]
  return say(lines.join("\n"), "plan", { undoLabel: label, show: { title, itemIds: [op.id] }, evidence: [`Operation: ${title}`] })
}

/** "Lighthouse Film", "lighthousefilm" and "LighthouseFilm" are one name. */
const squash = (s: string) => nameKey(s).replace(/\s+/g, "")

/**
 * How the vault already spells this name: the most used spelling among items and Tracking pens whose letters
 * match ("Lighthouse Film" for "lighthousefilm"). Else the words as said, with a capital first letter when they were all lower case.
 */
export function spellingFor(name: string): string {
  const key = squash(name)
  const said = name.trim()
  if (said !== said.toLowerCase()) return said
  const seen: string[] = [
    ...tasks().filter((t) => !t.completed).map(itemTitle),
    ...useTimeTrackingStore.getState().scopes.flatMap((sc) => sc.pens.map((p) => p.name)),
  ]
  // The spelling used most wins ("LighthouseFilm" on 40 items beats one "Lighthouse film").
  const counts = new Map<string, number>()
  for (const t of seen) if (t && t !== t.toLowerCase() && squash(t) === key) counts.set(t.trim(), (counts.get(t.trim()) ?? 0) + 1)
  const hit = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
  return hit ?? said[0]!.toUpperCase() + said.slice(1)
}

const STAGE_WORD: Record<OperationStage, string> = { planning: "planning", active: "active", paused: "paused", done: "done", abandoned: "abandoned" }

/**
 * "create 2 new operations, 1 for A and 1 for B. A status is …, B status …": each operation made (or the one you
 * have by that name), on the Project panels when its status reads as software, its stage from the status, its
 * phases from what is done, being done now, and still needed (done ones checked), and the status on its Notes.
 * One undo step for all of it.
 */
function createMany(ask: ManyAsk, now: Date): OpsReply {
  const names = ask.ops.map((o) => spellingFor(o.name))
  const label = `BIM: operations ${names.join(", ")}`
  const made: { op: Task; existed: boolean; stage?: OperationStage; done: string[]; left: string[]; status?: string; added: string[]; kept: string[] }[] = []
  write(label, () => {
    ask.ops.forEach((o, i) => {
      const name = names[i]!
      const have = ops().filter((t) => squash(itemTitle(t)) === squash(name))
      const read = o.status ? readStatus(o.status) : null
      const software = COMPUTER_WORK.test(`${o.status ?? ""}`)
      const op = have[0] ?? createOperation(name, software ? { presetId: "project" } : {})
      const row: (typeof made)[number] = { op, existed: have.length > 0, done: [], left: [], added: [], kept: [], ...(o.status ? { status: o.status } : {}) }
      if (read) {
        if ((op.attributes?.[OPERATION_ATTR.stage] as string | undefined) !== read.stage) setStage(op.id, read.stage)
        row.stage = read.stage
        const phases = getPhases(op.id, tasks())
        for (const ph of read.phases) {
          let phase = phases.find((p) => nameKey(itemTitle(p)) === nameKey(ph.title)) ?? null
          if (!phase) phase = addPhase(op.id, ph.title)
          if (!phase) continue
          if (ph.done && !phase.completed) {
            const cur = byId(phase.id)
            if (cur) useTaskStore.getState().updateTask({ ...cur, completed: true, completedDate: now })
          }
          ;(ph.done || phase.completed ? row.done : row.left).push(ph.title)
        }
        noteOn(op.id, `Status: ${o.status!.replace(/[.\s]+$/, "")}.`, now)
      }
      if (o.todos?.length) {
        // An open to-do it already has by that name is kept, never doubled.
        const listId = findOperationTaskList(byId(op.id) ?? op, useTaskStore.getState().lists)?.id ?? null
        const open = collectOperationTodoTasks(op.id, tasks(), listId).filter((t) => !t.completed)
        for (const what of o.todos) {
          const had = open.find((t) => nameKey(itemTitle(t)) === nameKey(what))
          if (had) row.kept.push(itemTitle(had))
          else if (addOperationListTask(op.id, what)) row.added.push(what)
        }
      }
      made.push(row)
    })
  })
  const last1 = made.at(-1)
  if (last1) last = { id: last1.op.id, at: now.getTime() }

  const fresh = made.filter((m) => !m.existed).length
  const lines: string[] = [
    fresh === made.length
      ? `Made ${made.length === 1 ? "the operation" : `${made.length} operations`} in Operations.`
      : `${fresh ? `Made ${fresh}, and ` : ""}${made.length - fresh} ${made.length - fresh === 1 ? "was" : "were"} already there, so I updated ${made.length - fresh === 1 ? "it" : "them"}.`,
  ]
  for (const m of made) {
    const title = itemTitle(byId(m.op.id) ?? m.op)
    const bits = [
      m.stage ? `Stage ${STAGE_WORD[m.stage]}` : "Stage planning (no status said)",
      ...(m.done.length ? [`Done: ${m.done.join(", ")}`] : []),
      ...(m.left.length ? [`Next: ${m.left.join(" → ")}`] : []),
    ]
    lines.push(`${title}: ${bits.join(". ")}.`)
    if (m.added.length) lines.push(`On ${title}'s To do (${m.added.length}):`, ...m.added.map((a, i) => `${i + 1}. ${a}`))
    if (m.kept.length) lines.push(`Already on its To do, kept: ${m.kept.join("; ")}.`)
  }
  if (ask.count && ask.count !== made.length) lines.push(`You said ${ask.count}; I found ${made.length} name${made.length === 1 ? "" : "s"}. Tell me the rest and I'll add them.`)
  if (made.some((m) => m.status)) lines.push("Each status is on its Notes as you said it. Undo takes it all back.")
  const ids = made.map((m) => m.op.id)
  return say(lines.join("\n"), fresh === made.length ? "create many" : "create many · had some", {
    undoLabel: label,
    show: { title: names.join(" · "), itemIds: ids },
    ...(ids.length === 1 ? { openItemId: ids[0] } : {}),
    evidence: made.flatMap((m) => [
      `Operation: ${itemTitle(byId(m.op.id) ?? m.op)}`,
      ...(m.status ? [`Status said: ${m.status}`] : []),
      ...m.added.map((a) => `To do: ${a}`),
    ]),
  })
}

/** The lane body. Null leaves the line for the next lane. */
export function tryOps(text: string, now = new Date()): OpsReply | null {
  // A create with "called" is the single create. Any other read (a "<x> - …" prefix inside a long create line)
  // gives way to a create-many read.
  const ask = readOpsAsk(text)
  const many = ask?.kind === "create" ? null : readMany(text)
  if (many) return createMany(many, now)
  if (!ask) return null
  if (ask.kind === "create") return create(ask, text, now)
  if (ask.kind === "todo") {
    // Only an operation you have, by its whole name: "kitchen: …" is not a To do on "Kitchen remodel".
    const hits = ops().filter((t) => nameKey(itemTitle(t)) === nameKey(ask.prefix))
    if (hits.length !== 1) return null
    // "Lighthouse Film: goal: …" is the plan, not a To do called "goal: …".
    const inner = readOpsAsk(ask.what)
    if (inner?.kind === "plan") return plan(hits[0]!, inner.body, ask.what, now)
    return todo(hits[0]!, ask.what, now)
  }
  // A plan goes on the operation named in the last half hour. With none, it is left to the other lanes.
  const op = last && now.getTime() - last.at <= PLAN_FOLLOW_MS ? byId(last.id) : null
  if (!op || !isOperation(op)) return null
  return plan(op, ask.body, text, now)
}
