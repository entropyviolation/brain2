/**
 * lib/google-export-html.test.ts — Sheet classes become inline styles
 */
import { describe, expect, it } from "vitest"
import { googleSheetToDocHtml } from "./google-export-html"

describe("googleSheetToDocHtml", () => {
  it("writes a sheet cell's class rule onto the cell", () => {
    const html = `<!doctype html><html><head><style>.s0{background-color:#fff2cc;font-family:Arial}</style></head>
      <body><table><tr><td class="s0">Ada</td></tr></table></body></html>`
    const { html: out } = googleSheetToDocHtml([{ name: "Sheet1", html }], {
      line: "Created Jan 2, 2020",
      href: "https://docs.google.com/spreadsheets/d/abc/edit",
      kind: "sheet",
      importId: "abc",
    })
    expect(out).toContain("background-color:#fff2cc")
    expect(out).toContain("docs-google-sheet")
    expect(out).toContain('data-import-id="abc"')
    expect(out).toContain("Created Jan 2, 2020")
    expect(out).toContain(">Ada<")
    expect(out).not.toContain("<style")
  })
})
