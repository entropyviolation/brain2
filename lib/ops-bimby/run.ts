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
import { getOperationCategories } from "@/lib/operation-types"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import {
  addOperationCategory,
  addOperationListTask,
  addPhase,
  addPhaseStep,
  createOperation,
  linkChild,
} from "@/components/Operations/operation-actions"
import { attachNote, notesKeptWithin } from "@/lib/notes-bimby/run"
import { nameKey, readOpsAsk, readPlan, type OpsAsk } from "./read"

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

/** The lane body. Null leaves the line for the next lane. */
export function tryOps(text: string, now = new Date()): OpsReply | null {
  const ask = readOpsAsk(text)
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
