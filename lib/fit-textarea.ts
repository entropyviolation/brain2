/**
 * lib/fit-textarea.ts — A message box as tall as its words
 *
 * The box grows with each line up to its CSS `max-height`, then scrolls inside. While the caret is at the end
 * (typing on), the newest line stays in view. BIM chat's compose box uses it on the Mac and the iPhone.
 */
"use client"

import { useLayoutEffect, type RefObject } from "react"

/** Size `el` to its text (between its CSS min and max height) and keep the caret's line in view. */
export function fitTextarea(el: HTMLTextAreaElement): void {
  const style = getComputedStyle(el)
  const max = parseFloat(style.maxHeight)
  // `auto` first, so the box can shrink after a delete or a send.
  el.style.height = "auto"
  const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) || 0
  const want = el.scrollHeight + border
  const height = Number.isFinite(max) && max > 0 ? Math.min(want, max) : want
  el.style.height = `${height}px`
  el.style.overflowY = want > height ? "auto" : "hidden"
  let atEnd = true
  try {
    atEnd = el.selectionEnd == null || el.selectionEnd >= el.value.length
  } catch {
    atEnd = true
  }
  if (atEnd) el.scrollTop = el.scrollHeight
}

/** Refit on every change of `value` (typed, the deck, dictation, a send that empties it). */
export function useFitTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (el) fitTextarea(el)
  }, [ref, value])
}
