/**
 * components/Operations/panels/OperationHome.tsx — Operation home (note log + heatmap)
 *
 * The home tab of an Operation workspace: its keeper (a friend card, `components/keeper-chip.tsx`), mission (one line, growing with the
 * text), living status (`operationBrief`), Next, Waiting, and the stage lamp
 * (`planning` / `active` / `paused` / `done` / `abandoned`). Progress (phases
 * and the to-do list), the item note log (`Task.noteLog` and the standing
 * `Task.notes` — the same notes as item detail), and the work/neglect heatmap
 * (`lib/operations.buildHeatmap`) stay. **Open item detail** hosts
 * `TaskDetailPopup` over this page. A leftover `homeNotes` attribute is folded
 * into that log.
 *
 * Next is `tasksNextUp` on this hub's task tree and to-do list. Waiting is
 * `tasksWaitingOn`: rows still blocked by an open dependency in that same set.
 * Open loops scoped to the hub are **Planned** on the Waiting instrument.
 */
"use client"

import { trackedTimeForItems } from "@/lib/tracked-time"
import { operationTimeContributors } from "@/lib/operation-links"
import { itemTitle } from "@/lib/item-utils"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTaskStore } from "@/lib/task-store"
import {
  buildHeatmap,
  foldOperationHomeNotes,
  getOperationTaskTree,
  getPhases,
  minutesToHours,
  neglectedDays,
  operationProgress,
  tasksNextUp,
  tasksWaitingOn,
  type HeatCell,
} from "@/lib/operations"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { operationProgressPercent } from "@/lib/operation-card"
import { findOperationTaskList } from "@/lib/operation-lists"
import {
  OPERATION_ATTR,
  OPERATION_STAGES,
  readOperationBrief,
  type OperationStage,
} from "@/lib/operation-types"
import type { Task } from "@/lib/types"
import { setMission, setOperationBrief, setStage } from "../operation-actions"
import { NativeSelect } from "@/components/ui/native-select"
import { ItemNotesLog } from "@/components/ItemDetail/tabs/notes/ItemNotesLog"
import { KeeperChip } from "@/components/keeper-chip"
import { TaskDetailPopup } from "@/components/ItemDetail/ItemDetailPopup"
import "@/components/ItemDetail/chrome/item-detail-chrome.css"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "operations" } as const

/** Cold days read hotter (neglect signal); worked days stay phosphor green. */
const HEAT_COLORS: Record<number, string> = {
  0: "#6b1020",
  1: "#1f5c2c",
  2: "#2f9a3a",
  3: "#5ee05e",
  4: "#d4ff8a",
}

function HeatGrid({ cells }: { cells: HeatCell[] }) {
  return (
    <div className="ops-heat">
      {cells.map((cell) => (
        <div
          key={cell.date}
          title={`${cell.date}: ${cell.minutes} min${cell.level === 0 ? " · neglected" : ""}`}
          className={`ops-heat-cell${cell.level === 0 ? " is-cold" : ""}`}
          style={{ backgroundColor: HEAT_COLORS[cell.level] }}
        />
      ))}
    </div>
  )
}

function writeOperationNotes(operationId: string, patch: Partial<Task>): void {
  const store = useTaskStore.getState()
  const latest = store.tasks.find((task) => task.id === operationId)
  if (!latest) return
  const folded = foldOperationHomeNotes(latest)
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask({
    ...folded,
    ...patch,
    attributes: folded.attributes,
    noteLog: patch.noteLog !== undefined ? patch.noteLog : folded.noteLog,
    notes: patch.notes !== undefined ? patch.notes : folded.notes,
  }))
}

export function OperationHome({ operation }: { operation: Task }) {
  const allTasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const trackingEntries = useTimeTrackingStore((s) => s.entries)
  const trackingScopes = useTimeTrackingStore((s) => s.scopes)
  const live = allTasks.find((task) => task.id === operation.id) ?? operation
  const [detailOpen, setDetailOpen] = useState(false)
  const notes = useMemo(() => foldOperationHomeNotes(live), [live])
  const [missionDraft, setMissionDraft] = useState<string>(
    typeof operation.attributes?.[OPERATION_ATTR.mission] === "string"
      ? (operation.attributes[OPERATION_ATTR.mission] as string)
      : "",
  )
  const [briefDraft, setBriefDraft] = useState<string>(readOperationBrief(operation))
  const missionRef = useRef<HTMLTextAreaElement>(null)
  const briefRef = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    for (const el of [missionRef.current, briefRef.current]) {
      if (!el) continue
      el.style.height = "auto"
      el.style.height = `${el.scrollHeight}px`
    }
  }, [missionDraft, briefDraft])

  useEffect(() => {
    const latest = useTaskStore.getState().tasks.find((task) => task.id === operation.id)
    if (!latest) return
    const folded = foldOperationHomeNotes(latest)
    if (folded !== latest) withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask(folded))
  }, [operation.id, live.attributes])

  const stage = (operation.attributes?.[OPERATION_ATTR.stage] as OperationStage) ?? "planning"

  const { nextUp, waitingOn } = useMemo(() => {
    const listId = findOperationTaskList(live, lists)?.id ?? null
    const seen = new Set<string>()
    const rows: Task[] = []
    for (const task of [
      ...getOperationTaskTree(operation.id, allTasks),
      ...collectOperationTodoTasks(operation.id, allTasks, listId),
    ]) {
      if (task.id === operation.id || seen.has(task.id)) continue
      seen.add(task.id)
      rows.push(task)
    }
    return { nextUp: tasksNextUp(rows, 5), waitingOn: tasksWaitingOn(rows).slice(0, 5) }
  }, [operation.id, allTasks, lists, live])

  const { cells, hours, neglected, phaseDone, phaseTotal, todoDone, todoTotal, percent, countsFrom } = useMemo(() => {
    // The tree, plus the pens and items named for it ("Lighthouse Film edit" and "Finish the cut" for Lighthouse Film).
    const linked = operationTimeContributors(live, allTasks, trackingScopes, trackingEntries)
    const timeContributors = linked.contributors
    const cells = buildHeatmap(timeContributors, { days: 35 })
    const totalMinutes = trackedTimeForItems(timeContributors, trackingEntries).total
    const phases = getPhases(operation.id, allTasks)
    const phase =
      phases.length > 0
        ? operationProgress(operation.id, allTasks)
        : { done: 0, total: 0, fraction: 0, complete: false }
    const listId = findOperationTaskList(live, lists)?.id ?? null
    const todos = collectOperationTodoTasks(operation.id, allTasks, listId)
    const todoDone = todos.filter((task) => task.completed).length
    return {
      cells,
      hours: minutesToHours(totalMinutes),
      neglected: neglectedDays(cells),
      phaseDone: phase.done,
      phaseTotal: phase.total,
      todoDone,
      todoTotal: todos.length,
      percent: operationProgressPercent(phase, todoDone, todos.length),
      totalMinutes,
      countsFrom: [
        ...linked.pens.filter((p) => p.why !== "linked").map((p) => p.pen.name),
        ...linked.items.map((t) => itemTitle(t)),
      ],
    }
  }, [operation, allTasks, lists, live, trackingEntries, trackingScopes])

  return (
    <div className="ops-panel ops-home-instrument">
      <div className="ops-home-head">
        <span className="ops-label">This operation</span>
        <span className="ops-home-head-keys">
          <KeeperChip target={{ kind: "operation", id: operation.id }} title={operation.title || "this operation"} keyClassName="ops-btn ops-keycap" align="right" />
          <button
            type="button"
            className="ops-btn ops-keycap"
            data-no95=""
            onClick={() => setDetailOpen(true)}
          >
            Open item detail
          </button>
        </span>
      </div>

      <div className="ops-brief">
        <div className="ops-brief-copy">
          <div className="ops-field">
            <label className="ops-label" htmlFor="op-mission">
              Mission
            </label>
            <textarea
              ref={missionRef}
              id="op-mission"
              className="ops-input ops-mission"
              rows={1}
              value={missionDraft}
              onChange={(e) => setMissionDraft(e.target.value)}
              onBlur={() => setMission(operation.id, missionDraft)}
              placeholder="What is this operation trying to achieve?"
            />
          </div>
          <div className="ops-field">
            <label className="ops-label" htmlFor="op-brief">
              Status
            </label>
            <textarea
              ref={briefRef}
              id="op-brief"
              className="ops-input ops-brief-status"
              rows={1}
              value={briefDraft}
              onChange={(e) => setBriefDraft(e.target.value)}
              onBlur={() => setOperationBrief(operation.id, briefDraft)}
              placeholder="Where this stands"
            />
          </div>
        </div>
        <div className="ops-field">
          <label className="ops-label" htmlFor="op-stage">
            Stage
          </label>
          <NativeSelect
            id="op-stage"
            className="ops-input"
            value={stage}
            onChange={(e) => setStage(operation.id, e.target.value as OperationStage)}
          >
            {OPERATION_STAGES.map((s) => (
              <option key={s} value={s}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div className="ops-brief-lanes">
        <section className="ops-field" aria-label="Next">
          <span className="ops-label">Next</span>
          {nextUp.length === 0 ? (
            <p className="ops-hint">None</p>
          ) : (
            <ul className="ops-brief-list">
              {nextUp.map((task) => (
                <li key={task.id}>{itemTitle(task)}</li>
              ))}
            </ul>
          )}
        </section>
        <section className="ops-field" aria-label="Waiting">
          <span className="ops-label">Waiting</span>
          {waitingOn.length === 0 ? (
            <p className="ops-hint">None</p>
          ) : (
            <ul className="ops-brief-list">
              {waitingOn.map((task) => (
                <li key={task.id}>{itemTitle(task)}</li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <fieldset className="ops-group">
        <legend>Progress</legend>
        <div className="flex items-center justify-between text-[11px]">
          <span>
            {phaseDone}/{phaseTotal} phases · {todoDone}/{todoTotal} to-dos · {percent}%
          </span>
        </div>
        <div
          className="ops-progress"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${phaseDone} of ${phaseTotal} phases, ${todoDone} of ${todoTotal} to-dos`}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      </fieldset>

      <div className="ops-pad">
        <span className="ops-label" id="op-notes-label">
          Notes
        </span>
        <div className="id95 ops-notes-log" aria-labelledby="op-notes-label">
          <ItemNotesLog
            entries={notes.noteLog}
            standing={notes.notes}
            onChangeEntries={(noteLog) => writeOperationNotes(operation.id, { noteLog })}
            onChangeStanding={(text) => writeOperationNotes(operation.id, { notes: text })}
          />
        </div>
      </div>

      <div className="ops-scope">
        <div className="ops-scope-head">
          <span>Last 35 days</span>
          <span>
            {hours}h logged · {neglected} neglected day{neglected === 1 ? "" : "s"}
          </span>
        </div>
        <HeatGrid cells={cells} />
        <div className="ops-heat-legend">
          <span>cold</span>
          {[0, 1, 2, 3, 4].map((lvl) => (
            <span key={lvl} className="ops-heat-cell" style={{ backgroundColor: HEAT_COLORS[lvl] }} />
          ))}
          <span>hot</span>
        </div>
        {countsFrom.length > 0 && (
          <p className="ops-scope-from" title="Pens named for this operation, their variants and child pens, and items clocked on them or named for it">
            Counts time from {countsFrom.join(" · ")}
          </p>
        )}
      </div>

      <TaskDetailPopup taskId={operation.id} open={detailOpen} onClose={() => setDetailOpen(false)} />
    </div>
  )
}

export default OperationHome
