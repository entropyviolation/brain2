"use client"

/**
 * components/Lists/list-content/OperationRowMeta.tsx — An operation's row in the Default display
 *
 * An operation is a project, not a to-do, so its row reads like a little board
 * card: a stage lamp, a progress meter (phases + to-do), the target countdown,
 * its categories, and the mission. It ends in a key that opens the operation's
 * own detail screen in Operations. Facts come from `operationRowFacts`.
 */

import { ArrowUpRight } from "lucide-react"
import { useMemo } from "react"
import { goToPage } from "@/lib/bim-go"
import { operationRowFacts } from "@/lib/operation-card"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"

export function OperationRowMeta({ task }: { task: Task }) {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const facts = useMemo(() => operationRowFacts(task, tasks, lists), [task, tasks, lists])
  return (
    <>
      <span className="fm-read-op-stage" data-stage={facts.stage} title="Stage">
        <span className="fm-read-op-lamp" aria-hidden />
        {facts.stage}
      </span>
      {facts.percent !== null ? (
        <span
          className="fm-read-op-meter"
          role="meter"
          aria-label="Progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={facts.percent}
          title={`${facts.percent}% · ${facts.todoDone}/${facts.todoTotal} to-dos`}
        >
          <span className="fm-read-op-bar" aria-hidden>
            <span style={{ width: `${facts.percent}%` }} />
          </span>
          {facts.percent}%
        </span>
      ) : null}
      {facts.target ? (
        <span className={`fm-read-when${facts.overdue ? " is-overdue" : ""}`} title="Target date">
          {facts.target}
        </span>
      ) : null}
      {facts.categories.slice(0, 2).map((name) => (
        <span key={name} className="fm-attr-chip" title="Category">
          {name}
        </span>
      ))}
      {facts.mission ? (
        <span className="fm-read-snippet" title={facts.mission}>
          {facts.mission}
        </span>
      ) : null}
    </>
  )
}

/** Opens the operation's detail screen in Operations. Does not open the row. */
export function OpenOperationKey({ task }: { task: Task }) {
  return (
    <button
      type="button"
      className="fm-read-ig fm-read-op-open"
      title="Open in Operations"
      aria-label={`Open ${task.description || "operation"} in Operations`}
      data-testid="list-row-open-operation"
      draggable={false}
      onClick={(e) => {
        e.stopPropagation()
        goToPage("operations", { opsId: task.id })
      }}
    >
      <ArrowUpRight aria-hidden />
    </button>
  )
}
