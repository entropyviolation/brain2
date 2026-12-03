/**
 * components/Mobile/keyboard/selection-handles.ts — Let iOS selection handles move inside a dialog.
 *
 * A modal dialog (Radix, so BIM Chat and every pop-up) locks page scroll with `react-remove-scroll`. That lock
 * cancels every `touchmove` that no box under the finger could scroll that way. A selection handle is dragged
 * mostly sideways over plain text, so each drag was cancelled, and WebKit then dropped the handle: the first
 * long-press selected, but neither edge would move.
 *
 * While some text is selected, a one-finger `touchmove` is stopped at the window, before the lock sees it. The
 * move is not cancelled, so the handle (or the selection's loupe) follows the finger. The page behind stays
 * still: the lock's `overflow: hidden` on the body still holds.
 */

/** True when the page or the focused field holds a selection longer than a caret. */
export function hasLiveSelection(doc: Document = document): boolean {
  const active = doc.activeElement
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
    try {
      if (active.selectionStart != null && active.selectionEnd != null && active.selectionStart !== active.selectionEnd) return true
    } catch {
      // Number, email and other inputs throw on selectionStart.
    }
  }
  const sel = doc.getSelection?.()
  return !!sel && !sel.isCollapsed && sel.rangeCount > 0 && sel.toString().length > 0
}

/** Whether this touchmove should skip the dialog's scroll lock: one finger, with text selected. */
export function freesSelectionDrag(touches: number, liveSelection: boolean): boolean {
  return touches === 1 && liveSelection
}

/** Install once for the page. Returns the uninstall. */
export function installSelectionHandles(win: Window = window): () => void {
  const onMove = (event: TouchEvent) => {
    if (freesSelectionDrag(event.touches.length, hasLiveSelection(win.document))) event.stopImmediatePropagation()
  }
  // Capture on the window runs before the lock's listener on the document and React's on the root.
  win.addEventListener("touchmove", onMove, { capture: true, passive: true })
  return () => win.removeEventListener("touchmove", onMove, { capture: true })
}
