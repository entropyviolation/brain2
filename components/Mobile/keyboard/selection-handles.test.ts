// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { freesSelectionDrag, hasLiveSelection, installSelectionHandles } from "@/components/Mobile/keyboard/selection-handles"

afterEach(() => {
  document.body.innerHTML = ""
  window.getSelection()?.removeAllRanges()
})

describe("hasLiveSelection", () => {
  it("is false for a caret in a textarea and true for a span in it", () => {
    const box = document.createElement("textarea")
    box.value = "Ada Lovelace wrote the first program"
    document.body.appendChild(box)
    box.focus()
    box.setSelectionRange(4, 4)
    expect(hasLiveSelection()).toBe(false)
    box.setSelectionRange(4, 12)
    expect(hasLiveSelection()).toBe(true)
  })

  it("sees text selected in the page", () => {
    const p = document.createElement("p")
    p.textContent = "Carl Jung kept a red book"
    document.body.appendChild(p)
    expect(hasLiveSelection()).toBe(false)
    const range = document.createRange()
    range.setStart(p.firstChild!, 0)
    range.setEnd(p.firstChild!, 4)
    window.getSelection()!.addRange(range)
    expect(hasLiveSelection()).toBe(true)
  })
})

describe("freesSelectionDrag", () => {
  it("frees one finger with a selection, never a pinch or a plain scroll", () => {
    expect(freesSelectionDrag(1, true)).toBe(true)
    expect(freesSelectionDrag(2, true)).toBe(false)
    expect(freesSelectionDrag(1, false)).toBe(false)
  })
})

describe("installSelectionHandles", () => {
  it("keeps a handle drag from the scroll lock on the document", () => {
    const p = document.createElement("p")
    p.textContent = "Marilyn Monroe read Joyce"
    document.body.appendChild(p)
    const lock = vi.fn()
    document.addEventListener("touchmove", lock)
    const off = installSelectionHandles()
    const move = () => {
      const event = new Event("touchmove", { bubbles: true, cancelable: true })
      Object.defineProperty(event, "touches", { value: [{}] })
      p.dispatchEvent(event)
    }
    move()
    expect(lock).toHaveBeenCalledTimes(1)
    const range = document.createRange()
    range.setStart(p.firstChild!, 0)
    range.setEnd(p.firstChild!, 7)
    window.getSelection()!.addRange(range)
    move()
    expect(lock).toHaveBeenCalledTimes(1)
    off()
    move()
    expect(lock).toHaveBeenCalledTimes(2)
    document.removeEventListener("touchmove", lock)
  })
})
