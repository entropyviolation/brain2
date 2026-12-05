/**
 * components/inbox/hooks/use-inbox-chords.ts
 * Window chord listener for the idea pile.
 * Off while a nested dialog is open, on the Links tab, and in an editable field, except L on the search field.
 * The walk sheet keeps them: with `walkId` set, the selection keys act on the idea on the sheet,
 * J / ↓ skips, K / ↑ steps back, C / Enter goes to the name field, Y saves the sheet,
 * and W walks the checks again from here. Select keys still work on the checks behind.
 */
"use client"

import { useEffect, type Dispatch, type SetStateAction } from "react"
import { INBOX_CHORDS, isInboxEditableTarget, toggleSelectedId, type InboxPartition } from "@/lib/inbox-batch"
import type { Task } from "@/lib/types"

type BatchMode = "list" | "deadline" | "merge-confirm" | "merge-plan" | "delete-confirm" | "select-n" | null

export function useInboxChords({
  open,
  chordsBlocked,
  walkId,
  walkBack,
  handleSkip,
  saveWalk,
  partition,
  selectedIds,
  focusId,
  moveFocus,
  setSelectedIds,
  inboxIdList,
  actionPool,
  setSelectCount,
  setBatchMode,
  selectUnsorted,
  cycleSlice,
  inboxTasks,
  handleClarifyTask,
  startWalk,
  batchTargets,
  openApplyList,
  setPendingDeleteIds,
  applyClarifySelection,
  applyTransferToLog,
  completeSelection,
  movePartition,
  openBulkEdit,
  pileTasks,
}: {
  open: boolean
  /** A dialog is up that owns the keys (the walk sheet does not count). */
  chordsBlocked: boolean
  /** The idea on the walk sheet, or null at rest. */
  walkId: string | null
  walkBack: () => void
  handleSkip: () => void
  saveWalk: () => void
  partition: InboxPartition
  selectedIds: string[]
  focusId: string | null
  moveFocus: (delta: number) => void
  setSelectedIds: Dispatch<SetStateAction<string[]>>
  inboxIdList: string[]
  actionPool: { length: number }
  setSelectCount: Dispatch<SetStateAction<string>>
  setBatchMode: (mode: BatchMode) => void
  selectUnsorted: () => void
  cycleSlice: () => void
  inboxTasks: Task[]
  handleClarifyTask: (task: Task) => void
  startWalk: (fromId?: string | null) => void
  batchTargets: { length: number }
  openApplyList: () => void
  setPendingDeleteIds: Dispatch<SetStateAction<string[]>>
  applyClarifySelection: (ids?: string[]) => void
  applyTransferToLog: (ids?: string[]) => void
  completeSelection: (ids?: string[]) => void
  movePartition: (toMonkey: boolean, ids?: string[]) => void
  openBulkEdit: (ids?: string[]) => void
  pileTasks: Task[]
}) {
  useEffect(() => {
    if (!open || chordsBlocked || partition === "links") return
    // On the walk, the idea on the sheet is the selection for every action key.
    const acts = walkId ? [walkId] : selectedIds
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // A menu or select on the walk sheet already used this key.
      if (e.defaultPrevented) return
      const key = e.key
      // Search ideas would otherwise take "l" and hide titles that lack that letter.
      // With a selection, L is Apply list — the same opener as the foot button.
      const applyListChord = key === "l" || (key === "L" && !e.shiftKey)
      const searchStealingApplyList =
        applyListChord &&
        selectedIds.length > 0 &&
        e.target instanceof HTMLElement &&
        Boolean(e.target.closest(".inbox-search"))
      if (isInboxEditableTarget(e.target) && !searchStealingApplyList) return
      const go = (list: readonly string[]) => list.includes(key)
      if (go(INBOX_CHORDS.next)) {
        e.preventDefault()
        if (walkId) handleSkip()
        else moveFocus(1)
      } else if (go(INBOX_CHORDS.prev)) {
        e.preventDefault()
        if (walkId) walkBack()
        else moveFocus(-1)
      } else if (go(INBOX_CHORDS.toggle) || (key === " " && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault()
        if (focusId) setSelectedIds((ids) => toggleSelectedId(ids, focusId))
      } else if (go(INBOX_CHORDS.selectAll)) {
        e.preventDefault()
        setSelectedIds(inboxIdList)
      } else if (go(INBOX_CHORDS.deselectAll)) {
        e.preventDefault()
        setSelectedIds([])
      } else if (go(INBOX_CHORDS.selectN)) {
        e.preventDefault()
        if (actionPool.length > 0) {
          setSelectCount("")
          setBatchMode("select-n")
        }
      } else if (go(INBOX_CHORDS.selectUnsorted)) {
        e.preventDefault()
        selectUnsorted()
      } else if (go(INBOX_CHORDS.slice)) {
        e.preventDefault()
        cycleSlice()
      } else if (go(INBOX_CHORDS.clarify)) {
        if (e.target instanceof HTMLButtonElement && key === "Enter") return
        e.preventDefault()
        if (walkId) {
          document.getElementById("inbox-idea-name")?.focus()
          return
        }
        const task = inboxTasks.find((item) => item.id === focusId)
        if (task) handleClarifyTask(task)
      } else if (go(INBOX_CHORDS.walk)) {
        e.preventDefault()
        // On the sheet, W walks the checks again from here; with none checked it stays put.
        if (walkId && selectedIds.length === 0) return
        startWalk(walkId ?? focusId)
      } else if (go(INBOX_CHORDS.applyList) || (key === "L" && !e.shiftKey)) {
        e.preventDefault()
        if (batchTargets.length) openApplyList()
      } else if (go(INBOX_CHORDS.applyDeadline)) {
        e.preventDefault()
        if (batchTargets.length) setBatchMode("deadline")
      } else if (go(INBOX_CHORDS.merge)) {
        e.preventDefault()
        if (selectedIds.length >= 2) setBatchMode("merge-confirm")
      } else if (go(INBOX_CHORDS.deleteSelection)) {
        e.preventDefault()
        if (acts.length > 0) {
          setPendingDeleteIds(acts)
          setBatchMode("delete-confirm")
        }
      } else if (go(INBOX_CHORDS.markClarified)) {
        e.preventDefault()
        // Y files the sheet as it stands, typed name and picked lists included.
        if (walkId) saveWalk()
        else if (acts.length > 0) applyClarifySelection(acts)
      } else if (go(INBOX_CHORDS.complete)) {
        e.preventDefault()
        if (acts.length > 0) completeSelection(acts)
      } else if (go(INBOX_CHORDS.transferLog)) {
        e.preventDefault()
        if (acts.length > 0) applyTransferToLog(acts)
      } else if (go(INBOX_CHORDS.toMonkey) && partition === "inbox") {
        e.preventDefault()
        if (acts.length > 0) movePartition(true, acts)
      } else if (go(INBOX_CHORDS.toInbox) && partition === "monkey") {
        e.preventDefault()
        if (acts.length > 0) movePartition(false, acts)
      } else if (go(INBOX_CHORDS.bulkEdit)) {
        e.preventDefault()
        if (acts.length > 0) openBulkEdit(acts)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // Intentional: chords read latest closure each time the list/focus changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chordsBlocked, walkId, inboxTasks, inboxIdList, focusId, selectedIds, batchTargets, partition, pileTasks, actionPool])
}
