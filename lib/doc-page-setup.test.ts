import { describe, expect, it } from "vitest"
import {
  DEFAULT_PAGE_SETUP,
  formatPageSetup,
  pageCssRule,
  paginate,
  parsePageSetup,
  sheetPx,
  stepZoom,
} from "./doc-page-setup"
import { buildPrintableDocumentHtml } from "./doc-export"

describe("page setup", () => {
  it("round-trips and falls back on junk", () => {
    const setup = { paper: "a4", orientation: "landscape", margin: 0.5 } as const
    expect(parsePageSetup(formatPageSetup(setup))).toEqual(setup)
    expect(parsePageSetup("nope|sideways|99")).toEqual(DEFAULT_PAGE_SETUP)
    expect(parsePageSetup(undefined)).toEqual(DEFAULT_PAGE_SETUP)
  })

  it("letter is 816 × 1056 px with a 96 px margin", () => {
    expect(sheetPx(DEFAULT_PAGE_SETUP)).toEqual({ w: 816, h: 1056, margin: 96 })
    expect(sheetPx({ ...DEFAULT_PAGE_SETUP, orientation: "landscape" })).toMatchObject({ w: 1056, h: 816 })
  })

  it("prints on the same paper", () => {
    expect(pageCssRule(DEFAULT_PAGE_SETUP)).toBe("@page { size: 8.5in 11in; margin: 1in; }")
    const html = buildPrintableDocumentHtml({ title: "Ada", html: "<p>x</p>", page: DEFAULT_PAGE_SETUP })
    expect(html).toContain("size: 8.5in 11in")
    expect(html).not.toContain("max-width: 800px")
  })

  it("steps zoom", () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(2, 1)).toBe(2)
  })
})

describe("paginate", () => {
  // Sheet 1000 tall, margin 100, gap 20: text runs 100..900, then 1120..1920.
  const H = 1000
  const M = 100
  const P = 1020

  it("keeps blocks that fit on one sheet", () => {
    const out = paginate([{ top: 100, height: 300 }, { top: 400, height: 300 }], H, M, P)
    expect(out.pushes.size).toBe(0)
    expect(out.pages).toBe(1)
  })

  it("moves a block that crosses the bottom margin to the next sheet", () => {
    const out = paginate([{ top: 100, height: 600 }, { top: 700, height: 300 }], H, M, P)
    expect(out.pushes.get(1)).toBe(P + M - 700)
    expect(out.pages).toBe(2)
  })

  it("carries earlier pushes to later blocks", () => {
    const out = paginate(
      [
        { top: 100, height: 600 },
        { top: 700, height: 300 },
        { top: 1000, height: 100 },
      ],
      H,
      M,
      P,
    )
    // Block 1 now sits at 1120..1420, so block 2 follows at 1420 with no push.
    expect(out.pushes.has(2)).toBe(false)
  })

  it("lets a block taller than a sheet run on", () => {
    const out = paginate([{ top: 100, height: 1500 }], H, M, P)
    expect(out.pushes.size).toBe(0)
    expect(out.pages).toBe(2)
  })
  it("starts a new sheet after a page break", () => {
    const out = paginate([{ top: 100, height: 100 }, { top: 200, height: 100, breakBefore: true }], H, M, P)
    expect(out.pushes.get(1)).toBe(P + M - 200)
    expect(out.pages).toBe(2)
  })
})
