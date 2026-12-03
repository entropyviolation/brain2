/**
 * components/ItemDetail/draft/useItemDetailAutosave.ts — Save the draft as you edit
 *
 * Item detail saves on its own. Every draft write (`setTask`, or a keystroke
 * through `touchDraft`) restarts a short idle timer. When it runs out and the
 * draft differs from the stored item, the draft goes through `commitDraft`
 * like Save Changes, but keeps the undo history so Cmd/Ctrl+Z still walks
 * back (an undone step is then saved too). Save Changes and Cmd/Ctrl+S still
 * save at once. `paused` holds the timer while the unsaved prompt is open, so
 * Discard still means discard; the timer restarts when the prompt closes.
 */
"use client"

import { useEffect, useRef } from "react"
import type { Task } from "@/lib/types"
import type { ItemDetailDraft } from "@/components/ItemDetail/draft/useItemDetailDraft"

/** Idle time after the last edit before the draft is written. */
export const ITEM_DETAIL_AUTOSAVE_MS = 800

export function useItemDetailAutosave(
  draft: Pick<ItemDetailDraft, "getDraft" | "isDraftDirty" | "subscribeDraft" | "commitDraft">,
  { enabled = true, paused = false }: { enabled?: boolean; paused?: boolean } = {},
): void {
  const { getDraft, isDraftDirty, subscribeDraft, commitDraft } = draft
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!enabled || paused) return

    const clear = () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const flush = () => {
      timerRef.current = null
      if (!isDraftDirty()) return
      const next: Task | null = getDraft()
      if (next) commitDraft(next, undefined, { keepHistory: true })
    }
    const schedule = () => {
      clear()
      if (isDraftDirty()) timerRef.current = setTimeout(flush, ITEM_DETAIL_AUTOSAVE_MS)
    }

    schedule()
    const unsubscribe = subscribeDraft(schedule)
    return () => {
      unsubscribe()
      clear()
    }
  }, [enabled, paused, getDraft, isDraftDirty, subscribeDraft, commitDraft])
}
