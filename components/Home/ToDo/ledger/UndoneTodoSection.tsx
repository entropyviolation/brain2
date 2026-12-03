/**
 * components/Home/ToDo/ledger/UndoneTodoSection.tsx — Past-period residue
 *
 * Tasks that were scheduled for a day, week, or month that has ended and were
 * not finished. Each period stays on this list on its own, including after a
 * push. Assimilate keeps a still-live past assignment on the coarser To Do
 * list. Push schedules the next open period. Discard cancels it.
 *
 * Each row: a cornflower lamp, the name, a small "lives on" plate, a push
 * meter, then three equal keycaps. Each key carries its verb and, under it,
 * where the task goes. A task finished later gets a seafoam lamp and no keys.
 */
"use client"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { Task, TodoItem } from "@/lib/types"
import { isCancelled, isClearedFromWork } from "@/lib/completion-status"
import { getTodoUndoneTitle, undoneLivesOnLabel, type TodoPeriod } from "../todo-utils"
import { itemTitle } from "@/lib/item-utils"

/** Where Assimilate rolls a past assignment: the next coarser list. */
const ASSIMILATE_INTO: Record<TodoPeriod, string> = {
  day: "into week",
  week: "into month",
  month: "into year",
}

/** "Push to the next open month" → "next month". The full title stays the tooltip. */
function pushWhere(pushTitle: string): string {
  return pushTitle.replace(/^Push to /, "").replace(/^the next open /, "next ").replace(/^the next /, "next ")
}

function pushCount(task: Task | undefined, period: TodoPeriod): number {
  if (!task) return 0
  if (period === "day") return task.daysPushed ?? 0
  if (period === "week") return task.weeksPushed ?? 0
  return task.monthsPushed ?? 0
}

export function UndoneTodoSection({
  todos,
  tasks,
  period,
  pushTitle,
  open,
  onOpenChange,
  onTaskClick,
  onAssimilate,
  onPush,
  onDiscard,
}: {
  todos: TodoItem[]
  tasks: Task[]
  period: TodoPeriod
  pushTitle: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onTaskClick: (taskId: string) => void
  onAssimilate: (taskId: string) => void
  onPush: (taskId: string) => void
  onDiscard: (taskId: string) => void
}) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const pushTo = pushWhere(pushTitle)

  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="todo-section is-undone is-lace"
      data-ui-name="Undone"
      data-ui-help="Scheduled for this period and not finished. Shows once the period has ended."
      data-ui-docs="components/Home/ToDo/README.md"
    >
      <div className="todo-section-head">
        <CollapsibleTrigger asChild>
          <button type="button" className="todo-legend">
            <span className="todo-legend-caret" aria-hidden>{open ? "▾" : "▸"}</span>
            <span>{getTodoUndoneTitle()}</span>
            <span className="todo-count">({todos.length})</span>
          </button>
        </CollapsibleTrigger>
      </div>

      <CollapsibleContent>
        <p className="todo-hint">Scheduled for this {period} and not finished.</p>
        {todos.length === 0 ? (
          <div className="todo-empty">Nothing scheduled here was left unfinished.</div>
        ) : (
          <div className="todo-undone-list">
            {todos.map((todo) => {
              const taskId = todo.taskId || todo.id
              const task = byId.get(taskId)
              const openWork = !!task && !isClearedFromWork(task) && !isCancelled(task)
              const finishedLater = !!task?.completed
              const pushes = pushCount(task, period)
              return (
                <div
                  key={todo.id}
                  className={`todo-undone-row${finishedLater ? " is-finished" : ""}`}
                  onClick={() => onTaskClick(taskId)}
                >
                  <span className={`todo-lamp ${finishedLater ? "is-done" : "is-undone"}`} aria-hidden />
                  <div className="todo-undone-body flex-1 min-w-0">
                    <div className="todo-row-name">{itemTitle(todo)}</div>
                    {(task || pushes > 0) && (
                      <div className="todo-row-meta todo-undone-meta">
                        {task && (
                          <span className={`todo-undone-where${finishedLater ? " is-finished" : ""}`}>
                            {finishedLater ? "Finished later" : undoneLivesOnLabel(task)}
                          </span>
                        )}
                        {pushes > 0 && (
                          <span className="todo-undone-pushes" title={`${pushes} pushes`}>
                            <span
                              className="todo-push-plasma"
                              style={{ ["--todo-push" as string]: Math.min(8, pushes) }}
                            />
                            <span className="todo-undone-push-n">{pushes}&times;</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  {openWork && (
                    <div className="todo-undone-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="todo-btn todo-undone-key"
                        aria-label="Assimilate"
                        title="Keep it on the bigger list"
                        onClick={() => onAssimilate(taskId)}
                      >
                        <span className="todo-undone-key-verb">Assimilate</span>
                        <span className="todo-undone-key-where">{ASSIMILATE_INTO[period]}</span>
                      </button>
                      <button
                        type="button"
                        className="todo-btn todo-undone-key is-push"
                        aria-label="Push"
                        title={pushTitle}
                        onClick={() => onPush(taskId)}
                      >
                        <span className="todo-undone-key-verb">Push</span>
                        <span className="todo-undone-key-where">{pushTo}</span>
                      </button>
                      <button
                        type="button"
                        className="todo-btn todo-undone-key is-discard"
                        aria-label="Discard"
                        title="Will not be done"
                        onClick={() => onDiscard(taskId)}
                      >
                        <span className="todo-undone-key-verb">Discard</span>
                        <span className="todo-undone-key-where">will not do</span>
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
