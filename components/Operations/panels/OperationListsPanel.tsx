/**
 * components/Operations/panels/OperationListsPanel.tsx — Lists filed with an operation
 *
 * The lists stay where they are. This panel opens them. A folder whose name
 * matches the operation is the usual source (`lib/operation-list-links.ts`).
 * The operation's own to-do list stays on the Tasks panel.
 */
"use client"

import { useTaskStore } from "@/lib/task-store"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { readIdList } from "@/lib/operation-list-links"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { TASK_STATUS_ATTR } from "@/lib/ops-bimby/task-status"
import type { Task } from "@/lib/types"

function statusOf(task: Task): string {
  const raw = task.attributes?.[TASK_STATUS_ATTR]
  return typeof raw === "string" ? raw.trim() : ""
}

export function OperationListsPanel({
  operation,
  onOpenItem,
}: {
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  const lists = useTaskStore((state) => state.lists)
  const folders = useTaskStore((state) => state.folders)
  const tasks = useTaskStore((state) => state.tasks)
  const ids = readIdList(operation.attributes?.[OPERATION_ATTR.linkedListIds])
  const folderId = operation.attributes?.[OPERATION_ATTR.listFolderId]
  const folder = typeof folderId === "string" ? folders.find((row) => row.id === folderId) : undefined
  const filed = ids.map((id) => lists.find((list) => list.id === id)).filter((list) => list != null)

  if (!filed.length) {
    return <p className="ops-hint">No lists are filed on this operation yet.</p>
  }

  return (
    <div className="ops-panel">
      <div className="ops-deck">
        <div className="ops-deck-head">{folder ? folder.name : "Lists"}</div>
        <p className="ops-hint">These lists stay where they are. Open an item to read it. The operation's own to-dos are on Tasks.</p>
        {filed.map((list) => {
          const rows = tasks.filter((task) => task.id !== operation.id && (task.lists ?? []).includes(list.id))
          const withStatus = rows.filter((task) => statusOf(task))
          const rest = rows.filter((task) => !task.completed && !statusOf(task))
          const shown = [...withStatus, ...rest.slice(0, 8)]
          const more = rest.length - Math.min(rest.length, 8)
          const open = rows.filter((task) => !task.completed).length
          return (
            <section key={list.id}>
              <p className="ops-label">
                {list.name}
                <span className="ops-hint"> · {open} open{rows.length - open ? ` · ${rows.length - open} done` : ""}</span>
              </p>
              {shown.length ? (
                <ul>
                  {shown.map((task) => {
                    const name = itemTitleOrUntitled(task)
                    const status = statusOf(task)
                    return (
                      <li key={task.id} className="ops-res">
                        {onOpenItem ? (
                          <button type="button" className="ops-item-hit ops-res-name" data-no95="" onClick={() => onOpenItem(task.id)}>
                            {name}
                          </button>
                        ) : (
                          <span className="ops-res-name">{name}</span>
                        )}
                        {status ? <span className="ops-hint"> {status}</span> : null}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="ops-hint">Nothing on this list yet.</p>
              )}
              {more > 0 ? <p className="ops-hint">and {more} more</p> : null}
            </section>
          )
        })}
      </div>
    </div>
  )
}
