/**
 * lib/plan-paste-bimby/apply.ts — File the ticked items of a plan onto one operation
 *
 * One undo step (`runAsAction`), source `bim` / Plan Paste BIMBY. Pasting the
 * same plan again adds nothing that is already there: a phase, step, to-do,
 * deadline, part or note of the same name (and day, for a deadline) is kept.
 *
 * Where each kind lands:
 * - brief → the operation's Brief (living status), only when it has none
 * - phase → a phase (`has-phase`), its last day as `deadline`, its span in `notes`
 * - step → a phase step that is also on the operation's To do, with the row's day as `deadline`
 * - todo, check → the operation's To do; a check says how often in `notes`
 * - deadline → a Deadlines item and its calendar day
 * - part → a part of a kind (`savePartFormula`, `addPartInstance`), its spec as the part's first note
 * - rule → the operation's standing note, one line each, under the plan's title
 * - note → a dated entry on the operation's Notes, one a section
 */

import { discardUndo, holdUndo, runAsAction } from "@/lib/action-history"
import { useEventStore } from "@/lib/event-store"
import { makeNoteEntry } from "@/lib/item-notes"
import { itemTitle } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import { buildDeadlineItem, calendarEventForDeadline, deadlineDateKey, deadlineItems } from "@/lib/operation-deadlines"
import { readPartFormulas, readPartInstances } from "@/lib/operation-parts"
import { OPERATION_ATTR, readOperationBrief } from "@/lib/operation-types"
import { getOperationTaskTree, getParts, getPhases } from "@/lib/operations"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import {
  addOperationListTask,
  addPartIdea,
  addPartInstance,
  addPhase,
  addPhaseStep,
  linkChild,
  savePartFormula,
  setOperationBrief,
} from "@/components/Operations/operation-actions"
import { dayOf } from "./dates"
import type { PlanBreakdown, PlanItem } from "./extract"

export const PLAN_PASTE_SOURCE = { surface: "bim", name: "Plan Paste BIMBY" } as const

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function note(item: PlanItem): string | undefined {
  const parts = [
    item.time ? `At ${item.time}.` : "",
    item.every ? `Repeats: ${item.every}.` : "",
    item.detail && item.detail !== item.title ? item.detail : "",
    item.section ? `From the plan, ${item.section}.` : "",
  ].filter(Boolean)
  return parts.length ? parts.join("\n") : undefined
}

function due(item: PlanItem): Partial<Task> {
  const day = item.due ? dayOf(item.due) : null
  return day ? { deadline: day } : {}
}

export interface PlanFiled {
  wrote: string[]
  undoLabel?: string
}

/** File every picked item. Returns what was written, a line a kind. */
export function applyPlanPaste(operationId: string, plan: PlanBreakdown, picked: ReadonlySet<string>): PlanFiled {
  const store = () => useTaskStore.getState()
  const op = store().tasks.find((t) => t.id === operationId)
  if (!op) return { wrote: [] }
  const label = `Plan Paste BIMBY: ${plan.title || itemTitle(op)}`
  const chosen = plan.items.filter((i) => picked.has(i.id))
  if (!chosen.length) return { wrote: [] }
  const undoHold = holdUndo(label)
  const counts = new Map<string, number>()
  const bump = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1)
  const kept: string[] = []

  withItemWriteSource(PLAN_PASTE_SOURCE, () =>
    runAsAction(label, () => {
      const tree = () => getOperationTaskTree(operationId, store().tasks)
      const has = (title: string) => tree().some((t) => sameName(itemTitle(t), title))
      const phaseIds = new Map<string, string>()

      for (const item of chosen) {
        if (item.kind === "brief") {
          const live = store().tasks.find((t) => t.id === operationId)
          if (readOperationBrief(live)) kept.push("Brief: already set, kept yours")
          else {
            setOperationBrief(operationId, item.title)
            bump("brief")
          }
        }
      }

      for (const item of chosen.filter((i) => i.kind === "phase")) {
        const existing = getPhases(operationId, store().tasks).find((p) => sameName(itemTitle(p), item.title))
        if (existing) {
          phaseIds.set(item.id, existing.id)
          continue
        }
        const phase = addPhase(operationId, item.title)
        if (!phase) continue
        const span = item.start ? `${item.start} to ${item.due}` : item.due
        store().updateTask({ ...phase, ...due(item), notes: [span ? `Dates: ${span}.` : "", note(item)].filter(Boolean).join("\n") })
        phaseIds.set(item.id, phase.id)
        bump("phase")
      }

      for (const item of chosen.filter((i) => i.kind === "step")) {
        const phaseId = item.parent ? phaseIds.get(item.parent) : undefined
        if (!phaseId) {
          if (has(item.title)) continue
          const task = addOperationListTask(operationId, item.title, { ...due(item), notes: note(item) })
          if (task) bump("to-do")
          continue
        }
        if (getParts(phaseId, store().tasks).some((t) => sameName(itemTitle(t), item.title))) continue
        const step = addPhaseStep(operationId, phaseId, item.title)
        if (!step) continue
        store().updateTask({ ...step, ...due(item), ...(note(item) ? { notes: note(item) } : {}) })
        bump("step")
      }

      for (const item of chosen.filter((i) => i.kind === "todo" || i.kind === "check")) {
        if (has(item.title)) continue
        const task = addOperationListTask(operationId, item.title, { ...due(item), notes: note(item) })
        if (task) bump(item.kind === "check" ? "repeating check" : "to-do")
      }

      for (const item of chosen.filter((i) => i.kind === "deadline")) {
        if (!item.due) continue
        const there = deadlineItems(store().tasks, operationId).some((d) => sameName(itemTitle(d), item.title) && deadlineDateKey(d) === item.due)
        if (there) continue
        const built = buildDeadlineItem({
          id: `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          operationId,
          name: item.title,
          date: item.due,
          note: [item.time ? `At ${item.time}.` : "", item.detail ?? ""].filter(Boolean).join(" "),
        })
        if (!built) continue
        store().addTask(built)
        linkChild(operationId, "related", built.id)
        const event = calendarEventForDeadline(built)
        if (event) {
          const events = useEventStore.getState()
          if (events.events.some((e) => e.id === event.id)) events.updateEvent(event)
          else events.addEvent(event)
        }
        bump("deadline")
      }

      for (const item of chosen.filter((i) => i.kind === "part")) {
        const kind = item.parent || "Part"
        const attrs = () => store().tasks.find((t) => t.id === operationId)?.attributes
        let formula = readPartFormulas(attrs()?.[OPERATION_ATTR.partFormulas]).find((f) => sameName(f.name, kind) && !f.parentFormulaId)
        formula ??= savePartFormula(operationId, { name: kind }) ?? undefined
        if (!formula) continue
        const instances = readPartInstances(attrs()?.[OPERATION_ATTR.partInstances])
        if (instances.some((p) => p.formulaId === formula!.id && sameName(p.title, item.title))) continue
        const part = addPartInstance(operationId, formula.id, item.title)
        if (!part) continue
        if (item.detail) addPartIdea(operationId, part.id, item.detail)
        bump("part")
      }

      const rules = chosen.filter((i) => i.kind === "rule")
      if (rules.length) {
        const live = store().tasks.find((t) => t.id === operationId)!
        const before = live.notes ?? ""
        const fresh = rules.filter((r) => !before.includes(r.title))
        if (fresh.length) {
          const head = `Rules and decisions from ${plan.title || "the plan"}${plan.day ? ` (${plan.day})` : ""}:`
          const block = [head, ...fresh.map((r) => `- ${r.title}`)].join("\n")
          store().updateTask({ ...live, notes: before.trim() ? `${before.trim()}\n\n${block}` : block })
          for (let i = 0; i < fresh.length; i++) bump("rule")
        }
      }

      const notes = chosen.filter((i) => i.kind === "note")
      if (notes.length) {
        const live = store().tasks.find((t) => t.id === operationId)!
        const log = [...(live.noteLog ?? [])]
        for (const item of notes) {
          const text = `${item.title}\n${item.detail ?? ""}`.trim()
          if (log.some((e) => e.text === text)) continue
          const entry = makeNoteEntry(text, { time: null })
          if (!entry) continue
          log.push(entry)
          bump("note")
        }
        if (log.length !== (live.noteLog ?? []).length) store().updateTask({ ...live, noteLog: log })
      }
    }),
  )

  // A paste that added nothing must not leave an empty undo step over the last real write.
  if (!counts.size) discardUndo(label)
  else undoHold.commit()
  const plural = (what: string, n: number) => (n === 1 ? what : what === "brief" ? "brief" : `${what}s`)
  const order = ["brief", "phase", "step", "to-do", "repeating check", "deadline", "part", "rule", "note"]
  const wrote = order.filter((k) => counts.get(k)).map((k) => `${counts.get(k)} ${plural(k, counts.get(k)!)}`)
  const lines = wrote.length ? [`Filed ${wrote.join(", ")}.`, ...kept] : kept
  const skipped = chosen.length - [...counts.values()].reduce((a, b) => a + b, 0) - kept.length
  if (skipped > 0) lines.push(`${skipped} already there, left as they were.`)
  return { wrote: lines, ...(wrote.length ? { undoLabel: label } : {}) }
}
