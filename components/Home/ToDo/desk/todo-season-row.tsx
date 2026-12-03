/**
 * components/Home/ToDo/desk/todo-season-row.tsx — One season flex row
 *
 * Season and Year lenses share it; `span` picks which marks the jewels flip.
 * Closed row plus a Flags lid and `TodoBreakdown`. Not `TodoTable`, and not
 * the task card.
 */
import { Fragment } from "react"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { taskIsPrioritized, taskIsRequired } from "@/lib/todo-commitment"
import { flattenSteps } from "@/lib/todo-steps"
import { openStepItem } from "@/lib/step-item-stack"
import type { Task } from "@/lib/types"
import { TodoBreakdown, TodoDeleteButton, TodoLidSection } from "../TodoBreakdown"
import type { TodoDesk } from "./use-todo-desk"
import { spanWord, type SpanTab } from "../span-lens"

export function renderSeasonRow(task: Task, desk: TodoDesk, seasonKey: string, span: SpanTab = "quarter", requiredEnd = false) {
  const prioritized = taskIsPrioritized(task, span, seasonKey)
  const required = taskIsRequired(task, span, seasonKey)
  const name = itemTitleOrUntitled(task)
  const stepCount = flattenSteps(task.subtasks).length
  const open = desk.openRowId === task.id
  return (
    <Fragment key={task.id}>
    <li className={`todo-season-row${open ? " is-open" : ""}${required ? " is-required" : ""}`}>
      <div className="todo-row-closed">
        <button
          type="button"
          className="todo-row-nameplate"
          data-no95
          title={name}
          onClick={() => {
            desk.setSelectedRowId(task.id)
            desk.setOpenRowId(open ? null : task.id)
          }}
        >
          {required ? <img className="todo-row-req-gem" src="/gems-removebackground/gem5.png" alt="Required" title="Required" /> : null}
          <span className="todo-row-name">{name}</span>
        </button>
        <div className="todo-row-verbs" role="toolbar" aria-label="Task actions">
          <TodoDeleteButton
            prompt={stepCount > 0 ? `Delete "${name}" and its ${stepCount} steps?` : `Delete "${name}"?`}
            onDelete={() => desk.handleDelete(task.id)}
          />
        </div>
      </div>
      {open ? (
        <div className="todo-lid">
          <TodoLidSection id="flags" label="Flags" layout="flags">
            <button
              type="button"
              className="todo-jewel is-required"
              aria-pressed={required}
              aria-label="Required"
              title={`Required — you marked this one for this ${spanWord(span)}`}
              onClick={() => desk.handleCommitment(task.id, span, "required")}
            >
              <span className="todo-jewel-glass" aria-hidden />
              <span className="todo-jewel-word">Required</span>
            </button>
            <button
              type="button"
              className="todo-jewel is-prioritized"
              aria-pressed={prioritized}
              aria-label="Prioritized"
              title="Prioritized — stays on Assigned, marked"
              onClick={() => desk.handleCommitment(task.id, span, "prioritized")}
            >
              <span className="todo-jewel-glass" aria-hidden />
              <span className="todo-jewel-word">Prioritized</span>
            </button>
            <button type="button" className="todo-verb" onClick={() => desk.setSelectedTaskId(task.id)}>
              View
            </button>
          </TodoLidSection>
          <TodoBreakdown
            estimate={task.estimatedDuration}
            steps={task.subtasks}
            onEstimateChange={(minutes) => desk.handleEstimate(task.id, minutes)}
            onStepsChange={(subtasks) => desk.handleSteps(task.id, subtasks)}
            onOpenStep={(step) => openStepItem(task.id, step.id)}
            time={desk.todoTime.timeOf(task.id)}
          />
        </div>
      ) : null}
    </li>
    {requiredEnd ? <li className="todo-req-rule" role="presentation" /> : null}
    </Fragment>
  )
}
