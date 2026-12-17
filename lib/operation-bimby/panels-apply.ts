/**
 * lib/operation-bimby/panels-apply.ts — Turn on the panels an operation can fill
 *
 * One undo step (`runAsAction`), source `bim` / Operation BIMBY. Saying it
 * again adds nothing: a panel already on stays, and a deadline or phase of
 * the same name is kept. Rows already filed (a pasted plan, a to-do, a part)
 * are what the panels show. The brief fills an instrument only while it is empty.
 */

import { discardUndo, holdUndo, runAsAction } from "@/lib/action-history"
import { useEventStore } from "@/lib/event-store"
import { withItemWriteSource } from "@/lib/item-write-source"
import { itemTitle } from "@/lib/item-utils"
import { isExtraOperationPanel, workspacePanels, type ExtraOperationPanelId } from "@/lib/operation-extra-panels"
import { linkOperationLists } from "@/lib/operation-list-links"
import { deadlineItems, buildDeadlineItem, calendarEventForDeadline, deadlineDateKey } from "@/lib/operation-deadlines"
import { libraryItems } from "@/lib/operation-library"
import { readPartInstances } from "@/lib/operation-parts"
import { peopleOnOperation } from "@/lib/operation-people-board"
import { shopOptions } from "@/lib/operation-shop"
import { OPERATION_ATTR, canonicalOperationPanelId, readOperationBrief, resolveOperationPanels, type OperationPanelId } from "@/lib/operation-types"
import { getPhases } from "@/lib/operations"
import { useTaskStore } from "@/lib/task-store"
import {
  addPhase,
  linkChild,
  setOperationPanels,
  toggleExtraOperationPanel,
} from "@/components/Operations/operation-actions"
import { operationWorld } from "./world"
import {
  optimalPanelsText,
  planOptimalPanels,
  panelLabel,
  type PanelFacts,
} from "./panels"

const SOURCE = { surface: "bim", name: "Operation BIMBY" } as const

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Counts from the operation's own rows. The brief is included so an empty instrument can be filled. */
export function panelFacts(operationId: string, now = new Date()): PanelFacts | null {
  const { tasks, lists, folders = [] } = useTaskStore.getState()
  const op = tasks.find((task) => task.id === operationId)
  if (!op) return null
  const world = operationWorld(op, tasks, lists, now)
  const listId = String(op.attributes?.[OPERATION_ATTR.taskListId] ?? "").trim()
  const linked = linkOperationLists(
    world.title,
    folders.map((folder) => ({ id: folder.id, name: folder.name, listIds: folder.listIds })),
    lists.map((list) => ({ id: list.id, name: list.name })),
    listId ? [listId] : [],
  )
  return {
    openTodos: world.todos.filter((todo) => !todo.done).length,
    doneTodos: world.todos.filter((todo) => todo.done).length,
    phases: world.phases.length,
    parts: readPartInstances(op.attributes?.[OPERATION_ATTR.partInstances]).length,
    deadlines: deadlineItems(tasks, operationId).length,
    shop: shopOptions(tasks, operationId).length,
    people: peopleOnOperation(tasks, operationId).length,
    library: libraryItems(tasks, operationId).length,
    resources: op.resources?.length ?? 0,
    sittings: world.work.length,
    extraLists: linked.listIds.length,
    places: String(op.attributes?.[OPERATION_ATTR.itineraryModuleId] ?? "").trim() ? 1 : 0,
    brief: readOperationBrief(op),
    on: workspacePanels(op),
  }
}

function enable(operationId: string, ids: readonly string[]): void {
  const op = useTaskStore.getState().tasks.find((task) => task.id === operationId)
  if (!op) return
  const house = ids.map((id) => canonicalOperationPanelId(id)).filter((id): id is OperationPanelId => id !== null)
  if (house.length) setOperationPanels(operationId, [...resolveOperationPanels(op), ...house])
  for (const id of ids) {
    if (isExtraOperationPanel(id)) toggleExtraOperationPanel(operationId, id as ExtraOperationPanelId, true)
  }
}

export interface PanelApply {
  text: string
  wrote: string[]
  undoLabel?: string
}

/**
 * Answer, and when `write` is set, turn the panels on and file the brief's
 * empty instruments. One undo step. A second telling writes nothing.
 */
export function applyOptimalPanels(operationId: string, now = new Date(), write = true): PanelApply {
  const facts = panelFacts(operationId, now)
  if (!facts) return { text: "This operation is gone.", wrote: [] }
  const plan = planOptimalPanels(facts, now)
  const text = optimalPanelsText(facts, plan)
  const willWrite = write && (plan.turnOn.length > 0 || plan.deadlines.length > 0 || plan.phases.length > 0)
  if (!willWrite) return { text, wrote: [] }

  const op = useTaskStore.getState().tasks.find((task) => task.id === operationId)
  const label = `Operation BIMBY: ${op ? itemTitle(op) : "operation"}`
  const wrote: string[] = []
  const undoHold = holdUndo(label)
  withItemWriteSource(SOURCE, () =>
    runAsAction(label, () => {
      if (plan.turnOn.length) {
        enable(operationId, plan.turnOn)
        wrote.push(`Panels on: ${plan.turnOn.map((id) => panelLabel(id)).join(", ")}`)
      }
      const store = () => useTaskStore.getState()
      for (const title of plan.phases) {
        if (getPhases(operationId, store().tasks).some((phase) => same(itemTitle(phase), title))) continue
        if (!addPhase(operationId, title)) continue
        wrote.push(`Phase: ${title}`)
      }
      for (const row of plan.deadlines) {
        const there = deadlineItems(store().tasks, operationId).some(
          (item) => same(itemTitle(item), row.name) && deadlineDateKey(item) === row.date,
        )
        if (there) continue
        const built = buildDeadlineItem({
          id: `dl-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          operationId,
          name: row.name,
          date: row.date,
          note: "From the brief.",
          now,
        })
        if (!built) continue
        store().addTask(built)
        linkChild(operationId, "related", built.id)
        const event = calendarEventForDeadline(built)
        if (event) {
          const events = useEventStore.getState()
          if (events.events.some((entry) => entry.id === event.id)) events.updateEvent(event)
          else events.addEvent(event)
        }
        wrote.push(`Deadline: ${row.name} (${row.date})`)
      }
    }),
  )
  if (!wrote.length) discardUndo(label)
  else undoHold.commit()
  return wrote.length ? { text, wrote, undoLabel: label } : { text, wrote }
}
