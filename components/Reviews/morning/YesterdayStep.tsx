/**
 * components/Reviews/morning/YesterdayStep.tsx — Undone from yesterday.
 *
 * The day before the morning's day, read from the Undone ledger
 * (`unfinishedTasksForRitual`), so work that midnight rolled onto today still
 * shows. Each row: **Today** pushes it off yesterday onto the next open day
 * (`ritualPushPatch`, the night ritual's push), **Missed** marks it a missed
 * opportunity. A row's state is read from the task, so the list survives a
 * reopen. Rows seen this session stay put after an action.
 */
import { useEffect, useMemo, useState } from "react"
import { ArrowRight, Check } from "lucide-react"
import { previousKeyFor } from "@/lib/ingest/apply-ritual"
import { isDone, isMissed } from "@/lib/completion-status"
import { itemTitle } from "@/lib/item-utils"
import { openItemDetailPopup } from "@/lib/points-ledger-nav"
import { ritualPushPatch } from "@/lib/ritual-push"
import { unfinishedTasksForRitual } from "@/lib/ritual-unfinished"
import { isPlacementPushed } from "@/lib/scheduling"
import { markMissedOpportunity } from "@/lib/services/completion-service"
import { withItemWriteSource } from "@/lib/item-write-source"
import type { Task } from "@/lib/types"

export type YesterdayRowState = "open" | "today" | "missed" | "done"

export function yesterdayRowState(task: Task, yesterdayKey: string): YesterdayRowState {
  if (isDone(task)) return "done"
  if (isMissed(task)) return "missed"
  if (isPlacementPushed(task, "day", yesterdayKey)) return "today"
  return "open"
}

/** Yesterday's undone rows for the morning of `dayKey`. Kept in place for the session. */
export function useYesterdayUndone(tasks: Task[], dayKey: string) {
  const yesterdayKey = useMemo(() => previousKeyFor("day", dayKey), [dayKey])
  const undone = useMemo(() => unfinishedTasksForRitual(tasks, "day", yesterdayKey), [tasks, yesterdayKey])
  const [seen, setSeen] = useState<string[]>([])
  useEffect(() => setSeen([]), [yesterdayKey])
  useEffect(() => {
    setSeen((prev) => {
      const add = undone.map((t) => t.id).filter((id) => !prev.includes(id))
      return add.length ? [...prev, ...add] : prev
    })
  }, [undone])
  const rows = useMemo(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]))
    const ids = [...seen, ...undone.map((t) => t.id).filter((id) => !seen.includes(id))]
    return ids.map((id) => byId.get(id)).filter((t): t is Task => !!t)
  }, [tasks, seen, undone])
  const openCount = rows.filter((t) => yesterdayRowState(t, yesterdayKey) === "open").length
  return { yesterdayKey, rows, openCount }
}

export function YesterdayStep({
  rows,
  yesterdayKey,
  updateTask,
}: {
  rows: Task[]
  yesterdayKey: string
  updateTask: (task: Task) => void
}) {
  const bringToday = (task: Task) => withItemWriteSource({ surface: "review" }, () => updateTask({ ...task, ...ritualPushPatch(task, "day", yesterdayKey) }))
  const openCount = rows.filter((t) => yesterdayRowState(t, yesterdayKey) === "open").length

  return (
    <section className="space-y-3">
      <p className="mr-lede">
        {rows.length === 0
          ? "Nothing left undone from yesterday."
          : openCount === 0
            ? "Every item from yesterday has a place."
            : `${openCount} left from yesterday. Bring each onto today, or call it missed.`}
      </p>
      {rows.length === 0 ? (
        <p className="rv-undone-empty">Clean slate.</p>
      ) : (
        <ol className="rv-undone">
          {rows.map((task, i) => {
            const state = yesterdayRowState(task, yesterdayKey)
            return (
              <li
                key={task.id}
                className="rv-undone-row"
                data-pulled={state !== "open" ? "true" : undefined}
                onClick={() => openItemDetailPopup(task.id)}
              >
                <span className="rv-undone-num" aria-hidden>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <button type="button" className="rv-undone-title rst-own" title={`Open ${itemTitle(task)}`}>
                  {itemTitle(task)}
                </button>
                {state === "open" ? (
                  <>
                    <button
                      type="button"
                      className="rk-cap rst-own"
                      aria-label={`Bring ${itemTitle(task)} onto today`}
                      onClick={(e) => {
                        e.stopPropagation()
                        bringToday(task)
                      }}
                    >
                      Today
                      <ArrowRight aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="rk-cap rst-own"
                      data-plastic="mod"
                      aria-label={`Mark ${itemTitle(task)} missed`}
                      onClick={(e) => {
                        e.stopPropagation()
                        withItemWriteSource({ surface: "review" }, () => markMissedOpportunity(task.id))
                      }}
                    >
                      Missed
                    </button>
                  </>
                ) : (
                  <span className="rv-undone-in">
                    <Check aria-hidden />
                    {state === "today" ? "Today" : state === "missed" ? "Missed" : "Done"}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
