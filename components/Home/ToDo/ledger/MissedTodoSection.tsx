/**
 * components/Home/ToDo/ledger/MissedTodoSection.tsx — Collapsible missed-opportunities list
 *
 * Sibling of Done: items marked too late for the focused day/week/month.
 * Each row shows its latest regret reading (0-100, `missRegretLog`). The
 * Regret log key in the header opens every missed opportunity, any period,
 * to log a new reading (`components/Reviews/RegretLog.tsx`).
 */
"use client"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { Task, TodoItem } from "@/lib/types"
import { safeDateFormat } from "@/lib/date-utils"
import { getTaskMissedDate, type TodoPeriod } from "../todo-utils"
import { itemTitle } from "@/lib/item-utils"
import { latestMissRegret } from "@/lib/services/completion-service"
import { RegretLogButton } from "@/components/Reviews/RegretLog"

export function MissedTodoSection({
  title,
  todos,
  tasks,
  period,
  open,
  onOpenChange,
  onTaskClick,
}: {
  title: string
  todos: TodoItem[]
  tasks: Task[]
  period: TodoPeriod
  open: boolean
  onOpenChange: (open: boolean) => void
  onTaskClick: (taskId: string) => void
}) {
  const byId = new Map(tasks.map((t) => [t.id, t]))

  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="todo-section is-missed"
      data-ui-name="Missed"
      data-ui-help="Marked missed: the window for these passed this period."
      data-ui-docs="components/Home/ToDo/README.md"
      data-ui-docs-anchor="completion-status-feature-9"
    >
      <div className="todo-section-head">
        <CollapsibleTrigger asChild>
          <button type="button" className="todo-legend">
            <span aria-hidden>{open ? "▾" : "▸"}</span>
            <span>{title}</span>
            <span className="todo-count">({todos.length})</span>
          </button>
        </CollapsibleTrigger>
        <RegretLogButton className="todo-btn" onTaskClick={onTaskClick} />
      </div>

      <CollapsibleContent>
        {todos.length === 0 ? (
          <div className="todo-empty">Nothing marked missed this {period}.</div>
        ) : (
          todos.map((todo) => {
            const task = byId.get(todo.taskId ?? todo.id)
            const missedAt = task ? getTaskMissedDate(task) : null
            const regret = task ? latestMissRegret(task) : undefined
            return (
              <div
                key={todo.id}
                className="todo-missed-row"
                onClick={() => onTaskClick(todo.taskId || todo.id)}
              >
                <span className="todo-lamp is-missed" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="todo-row-name">{itemTitle(todo)}</div>
                  {missedAt && (
                    <div className="todo-row-meta">
                      Too late{period !== "day" ? ` · ${safeDateFormat(missedAt)}` : ""}
                    </div>
                  )}
                </div>
                {regret ? (
                  <span className="todo-row-meta tabular-nums" title={`Latest regret, 0 to 100`}>
                    Regret {regret.value}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="todo-btn"
                  title="View details"
                  onClick={(e) => {
                    e.stopPropagation()
                    onTaskClick(todo.taskId || todo.id)
                  }}
                >
                  View
                </button>
              </div>
            )
          })
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
