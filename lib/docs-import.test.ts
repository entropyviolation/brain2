/**
 * lib/docs-import.test.ts — A Drive export becomes a Docs page with its font
 */
import { describe, expect, it } from "vitest"
import { driveRowToHtml, filterImportRows, type ImportRow } from "./docs-import"
import { fontsInHtml } from "./google-fonts"

const row = (kind: "doc" | "sheet"): ImportRow => ({
  id: "abcdefgh123",
  title: "Ada notes",
  folder: "Lab",
  createdAt: "2026-11-01T10:00:00.000Z",
  modifiedAt: "2026-11-02T10:00:00.000Z",
  kind,
})

describe("driveRowToHtml", () => {
  it("keeps a Doc's main font as the page font and its bold runs", () => {
    const html = `<html><head><style>.c1{font-family:"Lora";font-weight:700}.c2{font-family:"Lora"}</style></head>
      <body><p class="c2"><span class="c1">Analytical</span><span class="c2"> engine notes</span></p></body></html>`
    const out = driveRowToHtml(row("doc"), { html })
    expect(out.font).toBe("Lora")
    expect(out.html).toMatch(/<(b|strong)>Analytical<\/(b|strong)>/)
  })

  it("reads a Sheet from its tabs, not from html", () => {
    const tab = `<style>.s0{background-color:#d9ead3}</style><table class="waffle"><tbody><tr><td class="s0">Ada</td></tr></tbody></table>`
    const out = driveRowToHtml(row("sheet"), { tabs: [{ name: "Sheet1", html: tab }] })
    expect(out.html).toContain("Ada")
    expect(out.html).toContain("docs-google-sheet")
  })
})

describe("fontsInHtml", () => {
  it("finds allow-listed families in inline styles", () => {
    expect(fontsInHtml(`<span style="font-family:&quot;Lora&quot;">a</span><span style="font-family: Nope">b</span>`)).toEqual(["Lora"])
  })
})

describe("filterImportRows", () => {
  const rows = [
    { id: "1", title: "Analytical Engine notes", folder: "Ada Lovelace", createdAt: "", modifiedAt: "", kind: "doc" },
    { id: "2", title: "Dream log", folder: "Carl Jung/Red Book", createdAt: "", modifiedAt: "", kind: "sheet" },
  ] as ImportRow[]
  it("matches every word across title and folder, any case", () => {
    expect(filterImportRows(rows, "").map((r) => r.id)).toEqual(["1", "2"])
    expect(filterImportRows(rows, "engine ada").map((r) => r.id)).toEqual(["1"])
    expect(filterImportRows(rows, "RED log").map((r) => r.id)).toEqual(["2"])
    expect(filterImportRows(rows, "engine red")).toEqual([])
  })
})
