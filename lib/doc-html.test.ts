import { describe, expect, it } from "vitest"
import {
  bodyToEditorHtml,
  escapeHtmlText,
  htmlWordCount,
  looksLikeHtml,
  sanitizeDocHtml,
  applyInlineStyleToSelection,
  applyInlineStyleToRange,
  clearInlineStyleIn,
  documentPreviewText,
} from "@/lib/doc-html"

describe("doc-html", () => {
  it("detects HTML vs markdown", () => {
    expect(looksLikeHtml("<p>Hi</p>")).toBe(true)
    expect(looksLikeHtml("# Title")).toBe(false)
  })

  it("converts legacy markdown bodies to HTML", () => {
    const html = bodyToEditorHtml("# Hello\n\n- one\n- two")
    expect(html).toContain("<h1>")
    expect(html).toContain("<ul>")
    expect(html).toContain("<li>")
  })

  it("passes through HTML bodies sanitized", () => {
    const html = bodyToEditorHtml('<p onclick="alert(1)">Hi<script>x</script></p>')
    expect(html).toContain("Hi")
    expect(html).not.toContain("onclick")
    expect(html).not.toContain("<script")
  })

  it("keeps safe images and strips dangerous src", () => {
    const ok = sanitizeDocHtml('<img src="data:image/png;base64,abc" alt="a" />')
    expect(ok).toContain("data:image/png")
    const bad = sanitizeDocHtml('<img src="javascript:alert(1)" />')
    expect(bad).not.toContain("javascript:")
  })

  it("counts words and escapes text", () => {
    expect(htmlWordCount("<p>one two</p>")).toBe(2)
    expect(escapeHtmlText(`<a & "b">`)).toContain("&lt;")
  })

  it("keeps a topic link, a table, and a checklist tick", () => {
    const html = sanitizeDocHtml(
      '<p><a class="docs-topic" href="#topic:Garden" data-topic="Garden">beds</a></p><table class="docs-table"><tbody><tr><td>a</td></tr></tbody></table><span class="docs-tick" contenteditable="false" data-checked="1"></span>',
    )
    expect(html).toContain('data-topic="Garden"')
    expect(html).toContain("<table")
    expect(html).toContain('data-checked="1"')
    expect(html).not.toContain('target="_blank"')
  })

  it("turns a markdown task and callout into editor blocks", () => {
    const html = bodyToEditorHtml("- [x] Water\n\n> [!note] Remember\n> The gate")
    expect(html).toContain('data-checked="1"')
    expect(html).toContain('data-callout="note"')
    expect(html).toContain("Remember")
  })

  it("turns a wiki token into a topic link, including one with no page yet", () => {
    const html = bodyToEditorHtml("See [[Compost|the heap]] and [[#Soil]].")
    expect(html).toContain('data-topic="Compost"')
    expect(html).toContain("the heap")
    expect(html).toContain('data-heading="Soil"')
  })

  it("keeps a callout, a highlight, and drops an embed preview", () => {
    const html = sanitizeDocHtml(
      '<blockquote class="docs-callout" data-callout="note"><p>Hi</p></blockquote><p><mark>sun</mark></p><aside class="docs-embed" data-topic="Garden"><span class="docs-embed-title">Garden</span><p class="docs-embed-body">preview</p></aside><a class="docs-topic is-unresolved" data-topic="Missing">Missing</a>',
    )
    expect(html).toContain('data-callout="note"')
    expect(html).toContain("<mark>")
    expect(html).not.toContain("docs-embed-body")
    expect(html).not.toContain("is-unresolved")
    expect(html).toContain('data-topic="Garden"')
  })

  it("keeps image width attributes", () => {
    const html = sanitizeDocHtml('<img src="data:image/png;base64,abc" width="320" alt="a" />')
    expect(html).toContain("width")
  })

  it("builds a truncated plain-text preview", () => {
    expect(documentPreviewText("<h1>Hello</h1><p>world</p>")).toBe("Hello world")
    expect(documentPreviewText("<p>abcdefghij</p>", 6)).toBe("abcdef…")
  })

  it("applies font to mixed heading and paragraph blocks without changing tags", () => {
    const root = document.createElement("div")
    document.body.appendChild(root)
    root.innerHTML = "<h1>Title</h1><p>Body text</p><h2>Sub</h2>"
    const h1 = root.querySelector("h1")!
    const h2 = root.querySelector("h2")!
    const range = document.createRange()
    range.setStart(h1.firstChild!, 0)
    range.setEnd(h2.firstChild!, 3)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)

    const ok = applyInlineStyleToSelection({ fontFamily: '"Roboto", sans-serif' })
    expect(ok).toBe(true)
    expect(root.querySelector("h1")?.tagName).toBe("H1")
    expect(root.querySelector("p")?.tagName).toBe("P")
    expect(root.querySelector("h2")?.tagName).toBe("H2")
    expect(root.querySelector("h1")?.innerHTML).toMatch(/font-family/i)
    expect(root.querySelector("p")?.innerHTML).toMatch(/font-family/i)
    expect(root.querySelector("h2")?.innerHTML).toMatch(/font-family/i)
    expect(root.querySelector("h1")?.textContent).toBe("Title")
    expect(root.querySelector("p")?.textContent).toBe("Body text")
    document.body.removeChild(root)
  })

  it("styles a kept range without a live selection", () => {
    const root = document.createElement("div")
    root.innerHTML = "<p>one two</p><h2>three</h2>"
    document.body.appendChild(root)
    window.getSelection()?.removeAllRanges()
    const range = document.createRange()
    range.selectNodeContents(root)
    const next = applyInlineStyleToRange(range, { fontSize: "20px" })
    expect(next?.collapsed).toBe(false)
    expect(root.querySelector("p")?.innerHTML).toMatch(/font-size: 20px/)
    expect(root.querySelector("h2")?.innerHTML).toMatch(/font-size: 20px/)
    document.body.removeChild(root)
  })

  it("clears one inline property across the document and unwraps bare spans", () => {
    const root = document.createElement("div")
    root.innerHTML =
      '<p><span style="font-family: Roboto">a</span><span style="font-family: Lora; font-size: 20px">b</span></p><h1 style="font-family: Lora">c</h1><font face="Arial">d</font>'
    clearInlineStyleIn(root, ["font-family"])
    expect(root.innerHTML).not.toMatch(/font-family|face=/)
    expect(root.querySelector("p")?.innerHTML).toBe('a<span style="font-size: 20px;">b</span>')
    expect(root.querySelector("h1")?.hasAttribute("style")).toBe(false)
    expect(root.textContent).toBe("abcd")
  })
})
