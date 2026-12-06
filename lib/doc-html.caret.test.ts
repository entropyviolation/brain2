import { describe, expect, it } from "vitest"
import { CARET_MARK, applyInlineStyleToRange, rangeCoversAll, sanitizeDocHtml } from "@/lib/doc-html"

describe("caret styles", () => {
  it("font then size at one caret make one span", () => {
    const root = document.createElement("div")
    root.innerHTML = "<p>Hi</p>"
    const r = document.createRange()
    r.setStart(root.querySelector("p")!.firstChild!, 2)
    r.collapse(true)
    const next = applyInlineStyleToRange(r, { fontFamily: "Lora" })!
    applyInlineStyleToRange(next, { fontSize: "20px" })
    expect(root.querySelectorAll("span")).toHaveLength(1)
    expect(root.querySelector("span")!.getAttribute("style")).toMatch(/Lora.*20px|20px.*Lora/)
  })

  it("save drops the caret mark and an unused caret span", () => {
    expect(sanitizeDocHtml(`<p>Hi<span style="font-size: 20px">${CARET_MARK}</span></p>`)).toBe("<p>Hi</p>")
    expect(sanitizeDocHtml(`<p><span style="font-size: 20px">${CARET_MARK}Yo</span></p>`)).toBe('<p><span style="font-size: 20px">Yo</span></p>')
  })

  it("knows a select-all range", () => {
    const root = document.createElement("div")
    root.innerHTML = "<p>One</p><p>Two</p>"
    const all = document.createRange()
    all.selectNodeContents(root)
    expect(rangeCoversAll(root, all)).toBe(true)
    const part = document.createRange()
    part.selectNodeContents(root.querySelector("p")!)
    expect(rangeCoversAll(root, part)).toBe(false)
  })
})
