/**
 * lib/operation-bimby/world.ts — One operation, read whole, for the Operation BIMBY
 *
 * Pure. Takes the operation and the task store's rows and lays out what the
 * BIMBY needs: the to-dos (with the part and stage each one mirrors), the
 * phases in order with their steps, the parts with their stage lists, the work
 * log, and the notes. Every row has a short ref (`T3`, `P1`, `R2`, `W1`, `N1`)
 * so the model can point at it and the app can find the real record.
 */

import { formatLocalDateKey } from "@/lib/date-utils"
import { itemTitle } from "@/lib/item-utils"
import { findOperationTaskList } from "@/lib/operation-lists"
import {
  PARTS_ATTR,
  PART_TASK_ATTR,
  collectOperationTodoTasks,
  readPartFormulas,
  readPartInstances,
  resolvedCurrentStage,
  type PartFormula,
  type PartInstance,
} from "@/lib/operation-parts"
import { OPERATION_ATTR, getOperationCategories } from "@/lib/operation-types"
import { evaluatePhase, getOperationTaskTree, getParts, getPhases, OP_REL } from "@/lib/operations"
import type { List, Task, TimeLogEntry } from "@/lib/types"
import { TASK_STATUS_ATTR } from "@/lib/ops-bimby/task-status"
import { BUDGET_ATTR, budgetListId, FROM_UPDATE } from "./status-update"

export interface OpTodo {
  ref: string
  id: string
  title: string
  done: boolean
  /** The part this to-do mirrors or belongs to, by title. */
  part?: string
  partId?: string
  /** The part stage or finish label this to-do mirrors ("mockup"). */
  stage?: string
  /** The phase this to-do is a step of. */
  phase?: string
  /** "unknown", "estimated" or "exact" when done. */
  certainty?: string
  doneOn?: string
  /** The date of the status update that made it. */
  fromUpdate?: string
  /** Its Status attribute ("Blocked"), when set. */
  status?: string
}

/** One row on the operation's Budget list. */
export interface OpCost {
  ref: string
  name: string
  amount: string
  low?: number
  high?: number
  cadence: string
  kind: string
  status: string
}

export interface OpPhase {
  ref: string
  id: string
  title: string
  done: boolean
  steps: { id: string; title: string; done: boolean }[]
  /** "done", "current" or "upcoming". The first phase not done is current. */
  state: "done" | "current" | "upcoming"
}

export interface OpPart {
  ref: string
  id: string
  title: string
  kind: string
  stages: string[]
  finish: string[]
  /** Furthest stage reached, "" for none. */
  current: string
  /** True when the part stores its own stage (newer parts). */
  storesStage: boolean
  status?: string
}

export interface OpWork {
  ref: string
  date: string
  minutes: number
  notes?: string
  on: string
}

export interface OpWorld {
  id: string
  title: string
  stage: string
  mission: string
  target: string
  categories: string[]
  todos: OpTodo[]
  phases: OpPhase[]
  parts: OpPart[]
  work: OpWork[]
  notes: { ref: string; date: string; text: string }[]
  /** Rows on its Budget list (`op-budget-<id>`), filed from a status update. */
  budget: OpCost[]
  /** The living status paragraph (Brief). */
  brief: string
  today: string
  /**
   * All its time, counted as the Operations board counts it (`operationTime` in `lib/operation-links.ts`): Tracking
   * blocks on pens named for it and items clocked on them, not only the sittings in `work`. Absent in a pure read.
   */
  tracked?: { total: number; days: number; sources: { label: string; minutes: number }[] }
}

const attr = (t: Pick<Task, "attributes">, key: string): string => {
  const v = t.attributes?.[key]
  return typeof v === "string" ? v.trim() : ""
}

const dayOf = (d: unknown): string | undefined => {
  if (!d) return undefined
  const date = d instanceof Date ? d : new Date(String(d))
  return Number.isNaN(date.getTime()) ? undefined : formatLocalDateKey(date)
}

/** "Disc — mockup" → ["Disc", "mockup"]. Older mirrors carry only the title. */
export function splitMirrorTitle(title: string): [string, string] | null {
  const i = title.lastIndexOf(" — ")
  if (i <= 0) return null
  return [title.slice(0, i).trim(), title.slice(i + 3).trim()]
}

export function operationWorld(operation: Task, tasks: readonly Task[], lists: readonly List[], now = new Date(), tracked?: OpWorld["tracked"]): OpWorld {
  const all = tasks as Task[]
  const formulas: PartFormula[] = readPartFormulas(operation.attributes?.[PARTS_ATTR.formulas])
  const instances: PartInstance[] = readPartInstances(operation.attributes?.[PARTS_ATTR.instances])
  const instanceById = new Map(instances.map((p) => [p.id, p]))

  const parts: OpPart[] = instances.map((p, i) => {
    const formula = formulas.find((f) => f.id === p.formulaId)
    return {
      ref: `R${i + 1}`,
      id: p.id,
      title: p.title,
      kind: formula?.name ?? "",
      stages: formula?.stages ?? [],
      finish: formula?.finishSteps ?? [],
      current: resolvedCurrentStage(p, formula, all),
      storesStage: p.currentStage !== undefined,
      ...(p.statusReport ? { status: p.statusReport } : {}),
    }
  })

  const phaseTasks = getPhases(operation.id, all)
  let currentSeen = false
  const phases: OpPhase[] = phaseTasks.map((ph, i) => {
    // Steps in the order they were put on the phase (its links), so a to-do that was already there and
    // joined later sits where it was said, not where it sits in the store.
    const linkOrder = new Map((ph.links ?? []).filter((l) => l.relation === OP_REL.hasPart).map((l, i) => [l.targetId, i]))
    const steps = getParts(ph.id, all)
      .map((s, i) => ({ s, i }))
      .sort((a, b) => (linkOrder.get(a.s.id) ?? 1e6 + a.i) - (linkOrder.get(b.s.id) ?? 1e6 + b.i))
      .map(({ s }) => s)
    const done = evaluatePhase(ph, steps).complete
    let state: OpPhase["state"] = "done"
    if (!done) {
      state = currentSeen ? "upcoming" : "current"
      currentSeen = true
    }
    return {
      ref: `P${i + 1}`,
      id: ph.id,
      title: itemTitle(ph) || "Untitled phase",
      done,
      state,
      steps: steps.map((s) => ({ id: s.id, title: itemTitle(s) || "Untitled", done: !!s.completed })),
    }
  })
  const phaseOfStep = new Map<string, string>()
  for (const ph of phases) for (const s of ph.steps) phaseOfStep.set(s.id, ph.title)

  const list = findOperationTaskList(operation, lists as List[])
  const todos: OpTodo[] = collectOperationTodoTasks(operation.id, all, list?.id ?? null).map((t, i) => {
    const title = itemTitle(t) || "Untitled"
    const instanceId = attr(t, PART_TASK_ATTR.instanceId)
    const label = attr(t, PART_TASK_ATTR.label)
    const inst = instanceId ? instanceById.get(instanceId) : undefined
    let part = inst?.title
    let stage = label || undefined
    if (!part || !stage) {
      // An older mirror, or a to-do typed by hand as "Part — stage": read the title.
      const split = splitMirrorTitle(title)
      const byTitle = split ? instances.find((p) => p.title.toLowerCase() === split[0].toLowerCase()) : undefined
      if (split && byTitle) {
        part = part ?? byTitle.title
        stage = stage ?? split[1]
      }
    }
    const partId = inst?.id ?? instances.find((p) => p.title === part)?.id
    const phase = phaseOfStep.get(t.id)
    return {
      ref: `T${i + 1}`,
      id: t.id,
      title,
      done: !!t.completed,
      ...(part ? { part } : {}),
      ...(partId ? { partId } : {}),
      ...(stage ? { stage } : {}),
      ...(phase ? { phase } : {}),
      ...(t.completed && t.completedCertainty ? { certainty: t.completedCertainty } : {}),
      ...(t.completed && dayOf(t.completedDate) ? { doneOn: dayOf(t.completedDate) } : {}),
      ...(attr(t, FROM_UPDATE) ? { fromUpdate: attr(t, FROM_UPDATE) } : {}),
      ...(attr(t, TASK_STATUS_ATTR) ? { status: attr(t, TASK_STATUS_ATTR) } : {}),
    }
  })

  // To-dos named "Part — stage" with no part record behind them (an older mirror whose part is gone, or
  // typed by hand): each name before the dash is a part, its stages in list order.
  const byPrefix = new Map<string, OpTodo[]>()
  for (const t of todos) {
    if (t.partId) continue
    const split = splitMirrorTitle(t.title)
    if (!split || !split[1]) continue
    const key = split[0].toLowerCase()
    byPrefix.set(key, [...(byPrefix.get(key) ?? []), t])
  }
  for (const [key, rows] of byPrefix) {
    if (rows.length < 2) continue
    const title = splitMirrorTitle(rows[0]!.title)![0]
    const id = `title:${key}`
    const stages = [...new Set(rows.map((r) => splitMirrorTitle(r.title)![1]))]
    for (const r of rows) {
      r.part = title
      r.partId = id
      r.stage = r.stage ?? splitMirrorTitle(r.title)![1]
    }
    let current = ""
    for (const st of stages) {
      if (!rows.filter((r) => r.stage === st).every((r) => r.done)) break
      current = st
    }
    parts.push({ ref: `R${parts.length + 1}`, id, title, kind: "", stages, finish: [], current, storesStage: false })
  }

  const tree = [operation, ...getOperationTaskTree(operation.id, all)]
  const logs: { log: TimeLogEntry; on: string }[] = []
  for (const t of tree) for (const log of t.timeLogs ?? []) logs.push({ log, on: t.id === operation.id ? "" : itemTitle(t) })
  logs.sort((a, b) => `${b.log.date}${b.log.startTime ?? ""}`.localeCompare(`${a.log.date}${a.log.startTime ?? ""}`))
  const work: OpWork[] = logs.slice(0, 30).map(({ log, on }, i) => ({
    ref: `W${i + 1}`,
    date: log.date,
    minutes: Math.round(log.durationMinutes || 0),
    ...(log.notes ? { notes: log.notes } : {}),
    on,
  }))

  const notes = [...(operation.noteLog ?? [])]
    .sort((a, b) => `${b.date}${b.time ?? ""}`.localeCompare(`${a.date}${a.time ?? ""}`))
    .slice(0, 20)
    .map((n, i) => ({ ref: `N${i + 1}`, date: n.date, text: n.text }))

  const num = (t: Task, key: string): number | undefined => {
    const v = t.attributes?.[key]
    return typeof v === "number" && Number.isFinite(v) ? v : undefined
  }
  const budgetId = budgetListId(operation.id)
  const budget: OpCost[] = all
    .filter((t) => (t.lists ?? []).includes(budgetId) && !t.completed)
    .map((t, i) => ({
      ref: `B${i + 1}`,
      name: itemTitle(t) || "Untitled",
      amount: attr(t, BUDGET_ATTR.amount),
      ...(num(t, BUDGET_ATTR.low) !== undefined ? { low: num(t, BUDGET_ATTR.low) } : {}),
      ...(num(t, BUDGET_ATTR.high) !== undefined ? { high: num(t, BUDGET_ATTR.high) } : {}),
      cadence: attr(t, BUDGET_ATTR.cadence),
      kind: attr(t, BUDGET_ATTR.kind),
      status: attr(t, BUDGET_ATTR.status),
    }))

  return {
    id: operation.id,
    title: itemTitle(operation) || "this operation",
    stage: attr(operation, OPERATION_ATTR.stage) || "planning",
    mission: attr(operation, OPERATION_ATTR.mission),
    target: attr(operation, OPERATION_ATTR.targetDate),
    categories: getOperationCategories(operation),
    todos,
    phases,
    parts,
    work,
    notes,
    budget,
    brief: attr(operation, OPERATION_ATTR.operationBrief),
    today: formatLocalDateKey(now),
    ...(tracked ? { tracked } : {}),
  }
}

export const hours = (minutes: number): string => {
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/** The world as numbered lines for the model, cut to `budget` characters. Open to-dos come before done ones. */
export function worldSheet(w: OpWorld, budget = 7000): string {
  const out: string[] = []
  const push = (line: string) => out.push(line)
  if (w.brief) out.push(`Brief: ${w.brief.slice(0, 300)}`)
  push(`Operation: ${w.title}. Stage ${w.stage}.${w.mission ? ` Mission: ${w.mission}.` : ""}${w.target ? ` Target date ${w.target}.` : ""}${w.categories.length ? ` Categories: ${w.categories.join(", ")}.` : ""} Today is ${w.today}.`)
  if (w.phases.length) {
    push("Phases, in order:")
    for (const p of w.phases) {
      const steps = p.steps.length ? ` Steps: ${p.steps.map((s) => `${s.done ? "[done]" : "[open]"} ${s.title}`).join("; ")}` : ""
      push(`${p.ref} [${p.state}] ${p.title}.${steps}`)
    }
  } else push("Phases: none yet.")
  if (w.parts.length) {
    push("Parts (kind, stages in order, furthest stage reached):")
    for (const p of w.parts) push(`${p.ref} ${p.title}${p.kind ? ` (${p.kind})` : ""}. Stages: ${p.stages.join(" → ") || "none"}. Reached: ${p.current || "none"}.${p.status ? ` Status: ${p.status}.` : ""}`)
  }
  const open = w.todos.filter((t) => !t.done)
  const done = w.todos.filter((t) => t.done)
  push(`To-dos: ${open.length} open, ${done.length} done.`)
  for (const t of [...open, ...done]) push(`${t.ref} ${t.done ? "[done]" : "[open]"} ${t.title}${t.doneOn ? ` (done ${t.doneOn}${t.certainty === "unknown" ? ", time unknown" : ""})` : ""}`)
  const total = w.work.reduce((s, x) => s + x.minutes, 0)
  push(w.work.length ? `Work log (${hours(total)} in the last ${w.work.length} sittings, newest first):` : "Work log: nothing logged.")
  for (const x of w.work) push(`${x.ref} ${x.date} ${hours(x.minutes)}${x.on ? ` on ${x.on}` : ""}${x.notes ? `: ${x.notes.slice(0, 160)}` : ""}`)
  if (w.budget.length) {
    push("Budget (costs filed from status updates; kind spent / monthly / per use; status paid, check = no real number yet, free, expected, estimate):")
    for (const c of w.budget) push(`${c.ref} ${c.name}: ${c.amount || "no amount"}${c.cadence ? ` (${c.cadence})` : ""}, ${c.kind}, ${c.status}`)
  }
  for (const n of w.notes) push(`${n.ref} note ${n.date}: ${n.text.slice(0, 200)}`)
  let text = ""
  let cut = 0
  for (const line of out) {
    if (text.length + line.length + 1 > budget) {
      cut++
      continue
    }
    text += `${line}\n`
  }
  return cut ? `${text}(${cut} more lines left out for space.)` : text.trimEnd()
}
