/**
 * lib/doc-page-setup.ts — Paper size, orientation, and margins for a Docs page
 *
 * A page setup is kept on the note as one attribute (`NOTE_ATTR.pageSetup`,
 * "letter|portrait|1"). The full-screen editor draws the sheets from it, and
 * Save as PDF prints on the same paper. View choices that belong to the
 * screen, not the document (Pages or Scroll, zoom, outline), are kept per
 * device in localStorage (`brain2-docs-view`).
 */

export const CSS_PX_PER_IN = 96

export type PaperId = "letter" | "legal" | "tabloid" | "executive" | "statement" | "a3" | "a4" | "a5" | "b5"
export type Orientation = "portrait" | "landscape"

export interface Paper {
  id: PaperId
  label: string
  /** Size in inches, portrait. */
  w: number
  h: number
  /** How the size reads in a menu. */
  dims: string
}

const MM = 1 / 25.4

export const PAPERS: readonly Paper[] = [
  { id: "letter", label: "Letter", w: 8.5, h: 11, dims: "8.5 × 11 in" },
  { id: "legal", label: "Legal", w: 8.5, h: 14, dims: "8.5 × 14 in" },
  { id: "tabloid", label: "Tabloid", w: 11, h: 17, dims: "11 × 17 in" },
  { id: "executive", label: "Executive", w: 7.25, h: 10.5, dims: "7.25 × 10.5 in" },
  { id: "statement", label: "Statement", w: 5.5, h: 8.5, dims: "5.5 × 8.5 in" },
  { id: "a3", label: "A3", w: 297 * MM, h: 420 * MM, dims: "297 × 420 mm" },
  { id: "a4", label: "A4", w: 210 * MM, h: 297 * MM, dims: "210 × 297 mm" },
  { id: "a5", label: "A5", w: 148 * MM, h: 210 * MM, dims: "148 × 210 mm" },
  { id: "b5", label: "B5", w: 176 * MM, h: 250 * MM, dims: "176 × 250 mm" },
]

/** Margins in inches, all four sides. */
export const MARGINS: readonly { id: string; label: string; inches: number }[] = [
  { id: "narrow", label: "Narrow", inches: 0.5 },
  { id: "moderate", label: "Moderate", inches: 0.75 },
  { id: "normal", label: "Normal", inches: 1 },
  { id: "wide", label: "Wide", inches: 1.5 },
]

export interface PageSetup {
  paper: PaperId
  orientation: Orientation
  /** Inches, all four sides. */
  margin: number
}

export const DEFAULT_PAGE_SETUP: PageSetup = { paper: "letter", orientation: "portrait", margin: 1 }

export function paperOf(id: PaperId): Paper {
  return PAPERS.find((p) => p.id === id) ?? PAPERS[0]!
}

export function parsePageSetup(raw: unknown): PageSetup {
  if (typeof raw !== "string" || !raw) return DEFAULT_PAGE_SETUP
  const [paper, orientation, margin] = raw.split("|")
  const m = Number(margin)
  return {
    paper: PAPERS.some((p) => p.id === paper) ? (paper as PaperId) : DEFAULT_PAGE_SETUP.paper,
    orientation: orientation === "landscape" ? "landscape" : "portrait",
    margin: Number.isFinite(m) && m >= 0 && m <= 3 ? m : DEFAULT_PAGE_SETUP.margin,
  }
}

export function formatPageSetup(setup: PageSetup): string {
  return `${setup.paper}|${setup.orientation}|${setup.margin}`
}

/** Sheet size in inches after orientation. */
export function sheetInches(setup: PageSetup): { w: number; h: number } {
  const p = paperOf(setup.paper)
  return setup.orientation === "landscape" ? { w: p.h, h: p.w } : { w: p.w, h: p.h }
}

/** Sheet and margin in CSS px at zoom 1. */
export function sheetPx(setup: PageSetup): { w: number; h: number; margin: number } {
  const { w, h } = sheetInches(setup)
  return {
    w: Math.round(w * CSS_PX_PER_IN),
    h: Math.round(h * CSS_PX_PER_IN),
    margin: Math.round(setup.margin * CSS_PX_PER_IN),
  }
}

/** `@page` rule for the print window, so Save as PDF lands on the same paper. */
export function pageCssRule(setup: PageSetup): string {
  const { w, h } = sheetInches(setup)
  return `@page { size: ${round(w)}in ${round(h)}in; margin: ${setup.margin}in; }`
}

/** One line for a status bar: "Letter · 8.5 × 11 in · portrait". */
export function pageSetupLabel(setup: PageSetup): string {
  const p = paperOf(setup.paper)
  return `${p.label} · ${p.dims}${setup.orientation === "landscape" ? " · landscape" : ""}`
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000
}

/* ---------- Screen view, per device ---------- */

/** Pages: print view, sheet by sheet. Scroll: one long page, Notion style. */
export type PageLayout = "pages" | "scroll"
/** A number is a fixed zoom; "fit" fits the sheet to the window width. */
export type PageZoom = number | "fit"

export interface DocsView {
  layout: PageLayout
  zoom: PageZoom
  outline: boolean
  toolbar: boolean
  full: boolean
  /** Full screen only: show the Connections rail and the Day / Week Log bar above the page. */
  rail: boolean
}

export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2] as const

const VIEW_KEY = "brain2-docs-view"
export const DEFAULT_DOCS_VIEW: DocsView = { layout: "scroll", zoom: "fit", outline: true, toolbar: true, full: false, rail: false }

export function readDocsView(): DocsView {
  if (typeof window === "undefined") return DEFAULT_DOCS_VIEW
  try {
    const raw = JSON.parse(window.localStorage.getItem(VIEW_KEY) || "{}") as Partial<DocsView>
    const zoom = raw.zoom === "fit" || (typeof raw.zoom === "number" && raw.zoom >= 0.25 && raw.zoom <= 3) ? raw.zoom : DEFAULT_DOCS_VIEW.zoom
    return {
      layout: raw.layout === "pages" ? "pages" : "scroll",
      zoom,
      outline: raw.outline !== false,
      toolbar: raw.toolbar !== false,
      full: raw.full === true,
      rail: raw.rail === true,
    }
  } catch {
    return DEFAULT_DOCS_VIEW
  }
}

export function writeDocsView(view: DocsView): void {
  try {
    window.localStorage.setItem(VIEW_KEY, JSON.stringify(view))
  } catch {
    /* private mode: keep it for this visit */
  }
}

/** Next zoom step up or down from the current zoom. */
export function stepZoom(current: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > current + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]!
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) ?? ZOOM_STEPS[0]!
}

/* ---------- Pagination (pure; the DOM pass feeds it measured boxes) ---------- */

export interface Box {
  /** Top of the block in page-column px, before any push. */
  top: number
  height: number
  /** A page break sits right before this block: it starts a new sheet. */
  breakBefore?: boolean
}

export interface Paging {
  /** Index → px to add above that block so it starts a new sheet. */
  pushes: Map<number, number>
  pages: number
}

/**
 * Lay blocks onto sheets. A block that would cross a sheet's bottom margin
 * moves to the top of the next sheet, like Google Docs' keep-together. A block
 * taller than one sheet's text area is left to run on (it cannot be split).
 * `pitch` is sheet height plus the gap between sheets.
 */
export function paginate(boxes: readonly Box[], sheetH: number, margin: number, pitch: number): Paging {
  const pushes = new Map<number, number>()
  const area = sheetH - margin * 2
  let shift = 0
  let bottom = margin
  boxes.forEach((box, index) => {
    if (box.height <= 0) return
    let top = box.top + shift
    const page = Math.max(0, Math.floor((top - margin + 1) / pitch))
    const textTop = page * pitch + margin
    const textBottom = page * pitch + sheetH - margin
    const fits = box.height <= area
    if (box.breakBefore && top > textTop + 0.5) {
      const push = (page + 1) * pitch + margin - top
      pushes.set(index, push)
      shift += push
      top += push
    } else if (fits && top + box.height > textBottom + 0.5 && top > textTop + 0.5) {
      const push = (page + 1) * pitch + margin - top
      pushes.set(index, push)
      shift += push
      top += push
    } else if (top >= textBottom) {
      // Starts in the bottom margin or the gap: move it down even if it is tall.
      const push = (page + 1) * pitch + margin - top
      if (push > 0) {
        pushes.set(index, push)
        shift += push
        top += push
      }
    }
    bottom = Math.max(bottom, top + box.height)
  })
  const pages = Math.max(1, Math.floor((bottom - 1) / pitch) + 1)
  return { pushes, pages }
}
