/**
 * components/Docs/doc-outline.tsx — Headings of the open page, beside the sheet
 *
 * The full-screen editor's outline, Google Docs' "Document outline". One
 * keycap per Title / Heading / Subheading, indented by level. A key scrolls
 * the canvas to that heading. The hide key folds the outline away (View menu
 * brings it back).
 */
"use client"

import { useEffect, useState, type RefObject } from "react"
import { PanelLeftClose } from "lucide-react"

interface Heading {
  level: number
  text: string
}

export function DocOutline({
  surfaceRef,
  tick,
  onHide,
}: {
  surfaceRef: RefObject<HTMLDivElement | null>
  /** Changes when the page text changes. */
  tick: unknown
  onHide: () => void
}) {
  const [heads, setHeads] = useState<Heading[]>([])

  useEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const next = Array.from(surface.querySelectorAll("h1, h2, h3")).map((el) => ({
      level: Number(el.tagName.slice(1)),
      text: (el.textContent || "").trim(),
    }))
    setHeads((prev) =>
      prev.length === next.length && prev.every((h, i) => h.level === next[i]!.level && h.text === next[i]!.text) ? prev : next,
    )
  }, [surfaceRef, tick])

  const jump = (index: number) => {
    const el = surfaceRef.current?.querySelectorAll("h1, h2, h3")[index]
    el?.scrollIntoView({ block: "start", behavior: "smooth" })
  }

  return (
    <aside className="docs-outline" aria-label="Outline">
      <div className="docs-outline-head">
        <span className="docs-outline-title">Outline</span>
        <button
          type="button"
          className="docs-tool docs-cap"
          data-no95
          title="Hide outline"
          aria-label="Hide outline"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onHide}
        >
          <PanelLeftClose className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {heads.length === 0 ? (
        <p className="docs-outline-empty">Headings you add show here.</p>
      ) : (
        <ol className="docs-outline-list">
          {heads.map((h, i) => (
            <li key={`${i}-${h.text}`} style={{ paddingLeft: (h.level - 1) * 12 }}>
              <button
                type="button"
                className={`docs-tool docs-cap docs-outline-key is-h${h.level}`}
                data-no95
                title={h.text}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => jump(i)}
              >
                {h.text || "Untitled heading"}
              </button>
            </li>
          ))}
        </ol>
      )}
    </aside>
  )
}
