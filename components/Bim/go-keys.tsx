/**
 * components/Bim/go-keys.tsx — Page keys under a BIM line
 *
 * A line with `go` draws one keycap per page (`lib/bim-go.ts`). A press takes the app there; the BIM key folds the
 * console into its dock so the page is in view (`bim-key.tsx`). A line with `goNow` ("take me to goals") goes once,
 * on its own, the first time it shows, and only while it is fresh: reopening an old chat never moves you. `openItemId`
 * opens that item’s popup the same way (`OpenItemNow`).
 */
"use client"

import { useEffect } from "react"
import { BIM_PAGES, foldBim, goToPage, type BimGo, type BimPageId } from "@/lib/bim-go"
import { openItemDetailPopup } from "@/lib/points-ledger-nav"
import "./onboard-card.css"

/** Lines that already went somewhere on their own, this page load. */
const wentNow = new Set<string>()
/** A `goNow` line older than this is history, not a request. */
const FRESH_MS = 60_000

export function GoKeys({ go }: { go: BimGo[] }) {
  if (!go.length) return null
  return (
    <div className="ob-go" role="group" aria-label="Go to a page">
      {go.map((g) => (
        <button key={`${g.page}-${g.opsId ?? ""}-${g.label ?? ""}`} type="button" data-no95 className="ob-go-key" title={`Go to ${BIM_PAGES[g.page].label}`} onClick={() => goToPage(g.page, g.opsId ? { opsId: g.opsId } : {})}>
          {g.label ?? `${BIM_PAGES[g.page].label} ⇱`}
        </button>
      ))}
    </div>
  )
}

/** Opens the item popup once for this line, when the line is new, and draws a key to open it again. */
export function OpenItemNow({ lineId, itemId, at, keyed = true }: { lineId: string; itemId: string; at: string; keyed?: boolean }) {
  useEffect(() => {
    if (wentNow.has(lineId) || Date.now() - new Date(at).getTime() > FRESH_MS) return
    const id = window.setTimeout(() => {
      if (wentNow.has(lineId)) return
      wentNow.add(lineId)
      openItemDetailPopup(itemId)
      foldBim()
    }, 350)
    return () => window.clearTimeout(id)
  }, [lineId, itemId, at])
  // An item card under the line draws its own "Open item" key; two read as a bug (2026-12-02).
  if (!keyed) return null
  return (
    <div className="ob-go" role="group" aria-label="Open the item">
      <button type="button" data-no95 className="ob-go-key" title="Open the item" onClick={() => { openItemDetailPopup(itemId); foldBim() }}>
        Open item ⇱
      </button>
    </div>
  )
}

/** Goes to `page` once for this line, when the line is new. Draws nothing. */
export function GoNow({ lineId, page, at }: { lineId: string; page: BimPageId; at: string }) {
  useEffect(() => {
    if (wentNow.has(lineId) || Date.now() - new Date(at).getTime() > FRESH_MS) return
    // A moment later, so the reply paints before the console folds away. Marked when it fires, so a remount
    // (React's dev double effect, a tab switch) neither skips it nor goes twice.
    const id = window.setTimeout(() => {
      if (wentNow.has(lineId)) return
      wentNow.add(lineId)
      goToPage(page)
    }, 350)
    return () => window.clearTimeout(id)
  }, [lineId, page, at])
  return null
}
