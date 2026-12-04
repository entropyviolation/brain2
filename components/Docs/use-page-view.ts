/**
 * components/Docs/use-page-view.ts — Sheets for the full-screen editor
 *
 * In **Pages** view the page column is drawn as paper sheets (`PageSetup`).
 * The editable surface stays one contenteditable; a block that would cross a
 * sheet's bottom margin gets extra top margin from a generated stylesheet, so
 * the saved HTML never changes. Lists and quotes taller than a sheet are laid
 * out item by item. A table or a paragraph taller than a sheet runs on.
 *
 * Measured with `getBoundingClientRect` and divided by the column zoom: the
 * column carries CSS `zoom`, and Chromium 128+ reports zoomed boxes.
 */
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { paginate, sheetPx, type Box, type PageLayout, type PageSetup, type PageZoom } from "@/lib/doc-page-setup"

/** Local px between two sheets. */
export const SHEET_GAP = 20
/** Visual px of grey canvas around the column. */
export const CANVAS_PAD = 28

const ROOT = ".docs-surface[data-paged]"
const CONTAINERS = new Set(["UL", "OL", "BLOCKQUOTE", "DIV", "SECTION", "ASIDE"])

interface Block {
  box: Box
  sel: string
  mt: number
  prevMb: number
}

function collect(parent: Element, parentSel: string, origin: number, z: number, area: number, out: Block[], depth: number) {
  let prev: HTMLElement | null = null
  Array.from(parent.children).forEach((node, i) => {
    const el = node as HTMLElement
    const sel = `${parentSel} > :nth-child(${i + 1})`
    const cs = window.getComputedStyle(el)
    if (cs.display === "none" || cs.display.startsWith("inline") || cs.position === "absolute") return
    const r = el.getBoundingClientRect()
    const box: Box = {
      top: (r.top - origin) / z,
      height: r.height / z,
      breakBefore: prev?.classList.contains("docs-page-break") ?? false,
    }
    if (box.height > area && depth < 3 && CONTAINERS.has(el.tagName) && el.children.length > 0) {
      collect(el, sel, origin, z, area, out, depth + 1)
    } else {
      out.push({
        box,
        sel,
        mt: parseFloat(cs.marginTop) || 0,
        prevMb: prev ? parseFloat(window.getComputedStyle(prev).marginBottom) || 0 : 0,
      })
    }
    prev = el
  })
}

export function usePageView({
  on,
  layout,
  setup,
  zoom,
  surfaceRef,
  canvasRef,
  tick,
}: {
  /** Full screen is open. */
  on: boolean
  layout: PageLayout
  setup: PageSetup
  zoom: PageZoom
  surfaceRef: RefObject<HTMLDivElement | null>
  canvasRef: RefObject<HTMLDivElement | null>
  /** Changes when the page text changes. */
  tick: unknown
}): { pages: number; current: number; z: number; sheet: { w: number; h: number; margin: number }; pitch: number } {
  const sheet = sheetPx(setup)
  const pitch = sheet.h + SHEET_GAP
  const [fitZ, setFitZ] = useState(1)
  const [pages, setPages] = useState(1)
  const [current, setCurrent] = useState(1)
  const styleRef = useRef<HTMLStyleElement | null>(null)
  const z = on ? (zoom === "fit" ? fitZ : zoom) : 1
  const paged = on && layout === "pages"

  // Fit width follows the canvas.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!on || !canvas) return
    const measure = () => {
      const room = canvas.clientWidth - CANVAS_PAD * 2
      if (room <= 0) return
      setFitZ(Math.round(Math.min(1.5, Math.max(0.4, room / sheet.w)) * 100) / 100)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [on, canvasRef, sheet.w])

  // One stylesheet per editor for the pushes.
  useEffect(() => {
    if (!paged) return
    const style = document.createElement("style")
    style.setAttribute("data-docs-paging", "")
    document.head.appendChild(style)
    styleRef.current = style
    return () => {
      style.remove()
      styleRef.current = null
    }
  }, [paged])

  const frame = useRef(0)
  const runRef = useRef<() => void>(() => {})
  runRef.current = () => {
    const surface = surfaceRef.current
    const style = styleRef.current
    if (!paged || !surface || !style) {
      setPages(1)
      return
    }
    style.textContent = ""
    const origin = surface.getBoundingClientRect().top
    const blocks: Block[] = []
    collect(surface, ROOT, origin, z, sheet.h - sheet.margin * 2, blocks, 0)
    const out = paginate(
      blocks.map((b) => b.box),
      sheet.h,
      sheet.margin,
      pitch,
    )
    const rules: string[] = []
    out.pushes.forEach((push, index) => {
      const b = blocks[index]
      if (!b) return
      const top = Math.max(b.mt, b.prevMb) + push
      rules.push(`${b.sel} { margin-top: ${Math.round(top * 100) / 100}px !important; }`)
    })
    style.textContent = rules.join("\n")
    setPages(out.pages)
  }

  useLayoutEffect(() => {
    runRef.current()
  }, [paged, z, sheet.w, sheet.h, sheet.margin, tick])

  // Images and fonts change heights after the text does.
  useEffect(() => {
    const surface = surfaceRef.current
    if (!paged || !surface) return
    const schedule = () => {
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => runRef.current())
    }
    surface.addEventListener("load", schedule, true)
    surface.addEventListener("input", schedule)
    void document.fonts?.ready.then(schedule)
    const ro = new ResizeObserver(schedule)
    ro.observe(surface)
    return () => {
      cancelAnimationFrame(frame.current)
      surface.removeEventListener("load", schedule, true)
      surface.removeEventListener("input", schedule)
      ro.disconnect()
    }
  }, [paged, surfaceRef])

  // The sheet under the upper third of the window.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!paged || !canvas) {
      setCurrent(1)
      return
    }
    const onScroll = () => {
      const y = canvas.scrollTop - CANVAS_PAD + canvas.clientHeight * 0.35
      setCurrent(Math.min(pages, Math.max(1, Math.floor(y / (pitch * z)) + 1)))
    }
    onScroll()
    canvas.addEventListener("scroll", onScroll, { passive: true })
    return () => canvas.removeEventListener("scroll", onScroll)
  }, [paged, canvasRef, pages, pitch, z])

  return { pages: paged ? pages : 1, current, z, sheet, pitch }
}
