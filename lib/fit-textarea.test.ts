// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { fitTextarea } from "./fit-textarea"

function box(scrollHeight: number, maxHeight: string, value: string): HTMLTextAreaElement {
  const el = document.createElement("textarea")
  el.style.maxHeight = maxHeight
  el.value = value
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => scrollHeight })
  document.body.append(el)
  return el
}

describe("fitTextarea", () => {
  it("grows to the words under the cap, with no inner scroll", () => {
    const el = box(90, "200px", "three\nlines\nhere")
    fitTextarea(el)
    expect(el.style.height).toBe("90px")
    expect(el.style.overflowY).toBe("hidden")
  })

  it("stops at the cap, scrolls inside, and shows the newest line while typing at the end", () => {
    const el = box(500, "200px", "a long message")
    el.setSelectionRange(el.value.length, el.value.length)
    fitTextarea(el)
    expect(el.style.height).toBe("200px")
    expect(el.style.overflowY).toBe("auto")
    expect(el.scrollTop).toBe(500)
  })

  it("leaves the scroll alone while the caret is mid-text", () => {
    const el = box(500, "200px", "a long message")
    el.setSelectionRange(2, 2)
    el.scrollTop = 0
    fitTextarea(el)
    expect(el.scrollTop).toBe(0)
  })
})
