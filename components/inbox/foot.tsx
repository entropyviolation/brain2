/**
 * Scoreboard and foot keys for the idea pile.
 * The scoreboard counts this sitting: cleared, points, and what is left, with a meter that fills
 * as the pile walks toward zero. A gain flashes "+N" over the points well.
 * Rendered when the pile has ideas. An empty visible slice adds `inbox-foot-empty`.
 */
"use client"

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { InboxPartition } from "@/lib/inbox-batch"

const METER_CELLS = 16

/** "+N" for the last points gain; a new key per gain restarts the flash. */
function usePointsPop(points: number) {
  const last = useRef(points)
  const [pop, setPop] = useState<{ id: number; delta: number } | null>(null)
  useEffect(() => {
    const delta = points - last.current
    last.current = points
    if (delta > 0) setPop((prev) => ({ id: (prev?.id ?? 0) + 1, delta }))
  }, [points])
  return pop
}

export function InboxFoot({
  inboxTasks,
  pileCount,
  sitting,
  partition,
  selectedIds,
  allSelected,
  inboxIdList,
  setSelectedIds,
  setSelectCount,
  setBatchMode,
  bareCount,
  selectUnsorted,
  cycleSlice,
  slice,
  openApplyList,
  applyClarifySelection,
  applyTransferToLog,
  completeSelection,
  movePartition,
  openBulkEdit,
  setPendingDeleteIds,
  startWalk,
  focusId,
  openHelper,
}: {
  inboxTasks: { id: string }[]
  pileCount: number
  sitting: { handled: number; points: number }
  partition: InboxPartition
  selectedIds: string[]
  allSelected: boolean
  inboxIdList: string[]
  setSelectedIds: Dispatch<SetStateAction<string[]>>
  setSelectCount: Dispatch<SetStateAction<string>>
  setBatchMode: (mode: "list" | "deadline" | "merge-confirm" | "merge-plan" | "delete-confirm" | "select-n" | null) => void
  bareCount: number
  selectUnsorted: () => void
  cycleSlice: () => void
  slice: "all" | "bare" | "dated"
  openApplyList: () => void
  applyClarifySelection: () => void
  applyTransferToLog: () => void
  completeSelection: () => void
  movePartition: (toMonkey: boolean) => void
  openBulkEdit: () => void
  setPendingDeleteIds: Dispatch<SetStateAction<string[]>>
  startWalk: (fromId?: string | null) => void
  focusId: string | null
  openHelper: () => void
}) {
  const pop = usePointsPop(sitting.points)
  const total = sitting.handled + pileCount
  const lit = total > 0 ? Math.round((sitting.handled / total) * METER_CELLS) : 0
  return (
    <div className={`inbox-foot${inboxTasks.length === 0 ? " inbox-foot-empty" : ""}`}>
      <div className="inbox-score" data-live={sitting.handled > 0 ? "true" : undefined}>
        <span className="inbox-score-cell" title="Ideas handled this sitting">
          <b>Cleared</b>
          <i className="inbox-crt-count">{sitting.handled}</i>
        </span>
        <span className="inbox-score-cell" title="Points this sitting">
          <b>Pts</b>
          <i className="inbox-crt-count">{sitting.points}</i>
          {pop ? (
            <em key={pop.id} className="inbox-score-pop" aria-hidden="true">
              +{pop.delta}
            </em>
          ) : null}
        </span>
        <span className="inbox-score-cell" title="Ideas still in this pile">
          <b>Left</b>
          <i className="inbox-crt-count">{pileCount}</i>
        </span>
        <span
          className="inbox-score-meter"
          role="meter"
          aria-label="Sitting progress toward an empty pile"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={sitting.handled}
        >
          {Array.from({ length: METER_CELLS }, (_, i) => (
            <span key={i} data-lit={i < lit ? "true" : undefined} />
          ))}
        </span>
        <p className="inbox-foot-meta">
          {partition === "inbox" ? <span className="inbox-score-bonus">Zero bonus 50</span> : null}
          {selectedIds.length > 0 ? <span className="inbox-score-sel">· {selectedIds.length} selected</span> : null}
        </p>
      </div>
      {inboxTasks.length === 0 ? null : (
      <div className="inbox-foot-actions">
        {!allSelected && inboxIdList.length > 0 && (
          <Button variant="outline" onClick={() => setSelectedIds(inboxIdList)} title="Select every visible idea (A)">
            <i className="inbox-keycap">A</i>Select all
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            setSelectCount("")
            setBatchMode("select-n")
          }}
          title="Pick a number of ideas at random (N)"
        >
          <i className="inbox-keycap">N</i>Select N
        </Button>
        {bareCount > 0 && (
          <Button variant="outline" onClick={selectUnsorted} title="Select ideas that are only a name (S)">
            <i className="inbox-keycap">S</i>Select unsorted
          </Button>
        )}
        {selectedIds.length > 0 && (
          <Button variant="outline" onClick={() => setSelectedIds([])} title="Clear the selection (U)">
            <i className="inbox-keycap">U</i>Deselect
          </Button>
        )}
        <Button variant="outline" onClick={openHelper} title="Inbox helper: suggest lists, duplicates and questions for the checked ideas, or all in view">
          <Sparkles className="h-3 w-3" />Inbox helper
        </Button>
        <Button variant="outline" onClick={cycleSlice} title="Cycle All, Dated, Bare (/)">
          <i className="inbox-keycap">/</i>
          {slice === "dated" ? "Dated" : slice === "bare" ? "Bare" : "All"}
        </Button>
        {selectedIds.length > 0 && (
          <>
            <Button variant="outline" onClick={openApplyList} title="Apply a list (L)">
              <i className="inbox-keycap">L</i>Apply list
            </Button>
            <Button variant="outline" onClick={() => setBatchMode("deadline")} title="Set a due day (D)">
              <i className="inbox-keycap">D</i>Due
            </Button>
            <Button variant="outline" onClick={() => applyClarifySelection()} title="File the selection onto its lists, or All Items (Y)">
              <i className="inbox-keycap">Y</i>File
            </Button>
            <Button
              variant="outline"
              onClick={() => applyTransferToLog()}
              title="Put the selection on the Tracking log at each idea's original time (T)"
            >
              <i className="inbox-keycap">T</i>Transfer to log
            </Button>
            <Button
              variant="outline"
              onClick={() => movePartition(partition !== "monkey")}
              title={partition === "monkey" ? "Send the selection to Inbox (I)" : "Send the selection to Monkey brain (B)"}
            >
              <i className="inbox-keycap">{partition === "monkey" ? "I" : "B"}</i>
              {partition === "monkey" ? "To inbox" : "Monkey brain"}
            </Button>
            <Button variant="outline" onClick={() => openBulkEdit()} title="Edit the selection as bulk-add text (E)">
              <i className="inbox-keycap">E</i>Bulk edit
            </Button>
            <Button
              variant="outline"
              onClick={() => completeSelection()}
              title="Mark the selected ideas completed (F)"
            >
              <i className="inbox-keycap">F</i>Mark completed
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setPendingDeleteIds(selectedIds)
                setBatchMode("delete-confirm")
              }}
              title="Delete the selected ideas (#)"
            >
              <i className="inbox-keycap">#</i>Delete
            </Button>
          </>
        )}
        {selectedIds.length >= 2 && (
          <Button variant="outline" onClick={() => setBatchMode("merge-confirm")} title="Merge the selection (M)">
            <i className="inbox-keycap">M</i>Merge
          </Button>
        )}
        {inboxIdList.length > 0 && (
          <Button
            onClick={() => startWalk(focusId)}
            className="gap-2"
            title={selectedIds.length > 0 ? "Walk the checked ideas (W)" : "Walk from the caret (W)"}
          >
            <i className="inbox-keycap">W</i>
            {selectedIds.length > 0 ? "Walk selected" : "Walk"}
          </Button>
        )}
      </div>
      )}
    </div>
  )
}
