/**
 * components/Reviews/RegretLog.tsx — Every missed opportunity, with its regret over time
 *
 * One window lists every task that is (or was) a missed opportunity. Each row
 * shows when it was missed, why (if given), the latest regret (0-100), and
 * every earlier reading with its date. A new reading appends to
 * `Task.missRegretLog` (`logMissRegret`); nothing is overwritten, so a 20
 * logged today and a 90 a year later both stay. A reading can be removed.
 * Opened from `RegretLogButton` (To Do Missed well, desk Show tray, phone More).
 */
"use client"

import { useMemo, useState, type ButtonHTMLAttributes } from "react"
import { format } from "date-fns"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { RegretInput } from "@/components/Reviews/RegretInput"
import { useTaskStore } from "@/lib/task-store"
import { missReasonAsText } from "@/lib/blocked-reason"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import {
  canLogMissRegret,
  latestMissRegret,
  logMissRegret,
  removeMissRegretEntry,
} from "@/lib/services/completion-service"
import type { MissRegretEntry, Task } from "@/lib/types"
import { cn } from "@/lib/utils"
import { withItemWriteSource } from "@/lib/item-write-source"

function missedDateOf(task: Task): Date | null {
  if (!task.missedAt) return null
  const d = task.missedAt instanceof Date ? task.missedAt : new Date(task.missedAt)
  return isNaN(d.getTime()) ? null : d
}

function day(at: string | Date): string {
  const d = typeof at === "string" ? new Date(at) : at
  return isNaN(d.getTime()) ? "" : format(d, "d MMM yyyy")
}

/** Readings oldest first. */
export function regretHistory(task: Pick<Task, "missRegretLog">): MissRegretEntry[] {
  return [...(task.missRegretLog ?? [])].sort((a, b) => a.at.localeCompare(b.at))
}

/**
 * Tasks the Regret log shows: missed now, or carrying readings. Scored ones
 * first by their latest regret, highest first; then unscored, newest miss first.
 */
export function regretLogRows(tasks: Task[]): Task[] {
  const rows = tasks.filter(canLogMissRegret)
  const missedMs = (t: Task) => missedDateOf(t)?.getTime() ?? 0
  return rows.sort((a, b) => {
    const la = latestMissRegret(a)
    const lb = latestMissRegret(b)
    if (la && lb && la.value !== lb.value) return lb.value - la.value
    if (la && !lb) return -1
    if (!la && lb) return 1
    return missedMs(b) - missedMs(a)
  })
}

function RegretRow({ task, onTaskClick }: { task: Task; onTaskClick?: (taskId: string) => void }) {
  const [draft, setDraft] = useState<number | undefined>(undefined)
  const title = itemTitleOrUntitled(task)
  const history = regretHistory(task)
  const latest = history[history.length - 1]
  const missed = missedDateOf(task)
  const reason = missReasonAsText(task.missReason)

  const log = () => {
    if (draft === undefined) return
    withItemWriteSource({ surface: "review" }, () => logMissRegret(task.id, draft))
    setDraft(undefined)
  }

  return (
    <li className="space-y-1 border-b border-border py-2 last:border-b-0" data-regret-task={task.id}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {onTaskClick ? (
            <button
              type="button"
              className="truncate text-left text-sm font-semibold underline-offset-2 hover:underline"
              onClick={() => onTaskClick(task.id)}
            >
              {title}
            </button>
          ) : (
            <div className="truncate text-sm font-semibold">{title}</div>
          )}
          <div className="text-xs text-muted-foreground">
            {missed ? `Missed ${day(missed)}` : "No longer missed"}
            {reason ? ` · ${reason}` : ""}
          </div>
        </div>
        <div className="text-right" aria-label={latest ? `Latest regret ${latest.value}` : "No regret logged"}>
          <div className="text-lg font-semibold tabular-nums leading-none">{latest ? latest.value : "—"}</div>
          <div className="text-[10px] text-muted-foreground">{latest ? day(latest.at) : "not logged"}</div>
        </div>
      </div>
      {history.length > 0 ? (
        <ol className="flex flex-wrap gap-1" aria-label={`Regret history for ${title}`}>
          {history.map((e) => (
            <li key={e.at} className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-xs">
              <span className="tabular-nums font-semibold">{e.value}</span>
              <span className="text-muted-foreground">{day(e.at)}</span>
              <button
                type="button"
                className="px-0.5 text-muted-foreground hover:text-foreground"
                aria-label={`Remove regret ${e.value} from ${day(e.at)}`}
                title="Remove this reading"
                onClick={() => removeMissRegretEntry(task.id, e.at)}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="flex items-center gap-2">
        <RegretInput
          className="flex-1"
          label={`Regret now for ${title}`}
          value={draft}
          onChange={setDraft}
          onEnter={log}
        />
        <Button type="button" size="sm" variant="outline" disabled={draft === undefined} onClick={log}>
          Log
        </Button>
      </div>
    </li>
  )
}

export function RegretLogDialog({
  open,
  onOpenChange,
  onTaskClick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onTaskClick?: (taskId: string) => void
}) {
  const tasks = useTaskStore((state) => state.tasks)
  const [query, setQuery] = useState("")
  const rows = useMemo(() => regretLogRows(tasks), [tasks])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? rows.filter((t) => itemTitleOrUntitled(t).toLowerCase().includes(q)) : rows
  }, [rows, query])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[120] max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto"
        overlayClassName="z-[120]"
        data-ui-name="Regret log"
        data-ui-help="Every missed opportunity. Log how much you regret it, 0 to 100, as often as you like; each reading keeps its date."
      >
        <DialogHeader>
          <DialogTitle>Regret log</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Every missed opportunity. Log how much you regret it now, 0 to 100. Earlier readings stay with their dates.
        </p>
        {rows.length > 0 ? (
          <input
            type="search"
            placeholder="Find a missed opportunity"
            aria-label="Find a missed opportunity"
            className="w-full rounded border border-input bg-background px-2 py-1 text-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : null}
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing has been marked a missed opportunity yet.</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No missed opportunity matches.</p>
        ) : (
          <ul aria-label="Missed opportunities">
            {shown.map((task) => (
              <RegretRow
                key={task.id}
                task={task}
                onTaskClick={
                  onTaskClick
                    ? (id) => {
                        onOpenChange(false)
                        onTaskClick(id)
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** A key that opens the Regret log. Owns its own open state. */
export function RegretLogButton({
  className,
  label = "Regret log",
  onTaskClick,
  onOpened,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type" | "className"> & {
  className?: string
  label?: string
  onTaskClick?: (taskId: string) => void
  onOpened?: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        {...rest}
        type="button"
        className={cn(className)}
        title="Every missed opportunity, with regret logged over time"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
          onOpened?.()
        }}
      >
        {label}
      </button>
      <RegretLogDialog open={open} onOpenChange={setOpen} onTaskClick={onTaskClick} />
    </>
  )
}
