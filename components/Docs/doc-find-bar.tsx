/**
 * components/Docs/doc-find-bar.tsx — Cmd/Ctrl+F find (and replace) in the open document.
 *
 * Google Docs shape: a small box floats at the top right of the page with the
 * query, "2 of 7", up / down, and close. **Aa** matches case. The replace row
 * stays folded until the **Replace** key or Cmd/Ctrl+Shift+H opens it.
 *
 * Matches are painted with the CSS Custom Highlight API (`CSS.highlights`),
 * so the page HTML is never touched by finding. Replace types over the match
 * with `insertText`, so Cmd+Z undoes it and the page saves as if typed.
 */
"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react"
import { ChevronDown, ChevronUp, Replace, X } from "lucide-react"

const ALL = "docs-find"
const CURRENT = "docs-find-current"
/** Match paint: cool blue-grey, never yellow. Kept here, not in the .css file,
 *  because the build's CSS parser rejects `::highlight()`. */
const PAINT_CSS = `::highlight(${ALL}){background-color:rgba(120,150,190,.32)}::highlight(${CURRENT}){background-color:rgba(40,90,160,.85);color:#fff}`
const BLOCK_TAGS = new Set(["P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "TD", "TH"])

type HighlightRegistry = { set: (k: string, v: unknown) => void; delete: (k: string) => void }
type HighlightCtor = new (...ranges: Range[]) => unknown

function registry(): { reg: HighlightRegistry; Highlight: HighlightCtor } | null {
  if (typeof window === "undefined") return null
  const reg = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights
  const Highlight = (globalThis as { Highlight?: HighlightCtor }).Highlight
  return reg && Highlight ? { reg, Highlight } : null
}

function clearPaint() {
  const r = registry()
  r?.reg.delete(ALL)
  r?.reg.delete(CURRENT)
}

function blockOf(node: Node, root: HTMLElement): Node {
  let el: Node | null = node.parentNode
  while (el && el !== root) {
    if (el instanceof HTMLElement && BLOCK_TAGS.has(el.tagName)) return el
    el = el.parentNode
  }
  return root
}

/** Every case-insensitive match of `query` in the page text, as DOM ranges.
 *  A match never crosses from one block (paragraph, list item, heading) into the next. */
export function findRanges(root: HTMLElement, query: string, opts: { matchCase?: boolean } = {}): Range[] {
  const q = opts.matchCase ? query : query.toLocaleLowerCase()
  if (!q) return []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  const starts: number[] = []
  let flat = ""
  let lastBlock: Node | null = null
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text
    const block = blockOf(t, root)
    if (lastBlock && block !== lastBlock) flat += "\u0000"
    lastBlock = block
    nodes.push(t)
    starts.push(flat.length)
    flat += t.data
  }
  const hay = opts.matchCase ? flat : flat.toLocaleLowerCase()
  const at = (pos: number, end: boolean): [Text, number] => {
    // Last node whose start is <= pos (for an end, < pos so it lands inside).
    let lo = 0
    let hi = nodes.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (end ? starts[mid] < pos : starts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return [nodes[lo], pos - starts[lo]]
  }
  const out: Range[] = []
  for (let i = hay.indexOf(q); i !== -1; i = hay.indexOf(q, i + q.length)) {
    const [sn, so] = at(i, false)
    const [en, eo] = at(i + q.length, true)
    const r = document.createRange()
    r.setStart(sn, so)
    r.setEnd(en, eo)
    out.push(r)
  }
  return out
}

function scrollIntoSurface(range: Range, surface: HTMLElement) {
  if (typeof range.getBoundingClientRect !== "function") return
  // Full screen scrolls the canvas around the page, not the page.
  const scroller = (surface.closest(".docs-canvas.is-on") as HTMLElement | null) ?? surface
  const r = range.getBoundingClientRect()
  const s = scroller.getBoundingClientRect()
  if (r.top >= s.top + 24 && r.bottom <= s.bottom - 24) return
  scroller.scrollTop += r.top - s.top - s.height / 3
}

export function DocFindBar({
  surfaceRef,
  seed,
  focusTick,
  replaceOpen: replaceOpenAtStart = false,
  canReplace = true,
  onClose,
}: {
  surfaceRef: RefObject<HTMLDivElement | null>
  /** Text to start with (the page selection when Cmd+F was pressed). */
  seed: string
  /** Bumps on every Cmd+F so a second press refocuses the box. */
  focusTick: number
  /** Open with the replace row showing (Cmd/Ctrl+Shift+H). */
  replaceOpen?: boolean
  /** A read-only page finds but never replaces. */
  canReplace?: boolean
  onClose: (current: Range | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(seed)
  const [replaceWith, setReplaceWith] = useState("")
  const [replaceOn, setReplaceOn] = useState(replaceOpenAtStart && canReplace)
  const [matchCase, setMatchCase] = useState(false)
  const [ranges, setRanges] = useState<Range[]>([])
  const [index, setIndex] = useState(0)
  const [version, setVersion] = useState(0)
  const [said, setSaid] = useState("")

  useEffect(() => {
    if (seed) setQuery(seed)
    const el = inputRef.current
    el?.focus()
    el?.select()
  }, [focusTick, seed])

  // Cmd+Shift+H on an open bar opens the replace row.
  useEffect(() => {
    if (replaceOpenAtStart && canReplace) setReplaceOn(true)
  }, [replaceOpenAtStart, canReplace, focusTick])

  // Re-find when the page changes under an open bar.
  useEffect(() => {
    const root = surfaceRef.current
    if (!root) return
    const mo = new MutationObserver(() => setVersion((v) => v + 1))
    mo.observe(root, { subtree: true, childList: true, characterData: true })
    return () => mo.disconnect()
  }, [surfaceRef])

  useLayoutEffect(() => {
    const root = surfaceRef.current
    if (!root) return
    const found = findRanges(root, query, { matchCase })
    setRanges(found)
    setIndex((i) => (found.length === 0 ? 0 : Math.min(i, found.length - 1)))
  }, [query, matchCase, version, surfaceRef])

  // A new query starts from the first match.
  useEffect(() => {
    setIndex(0)
    setSaid("")
  }, [query, matchCase])

  useEffect(() => {
    const r = registry()
    if (r) {
      if (ranges.length) {
        r.reg.set(ALL, new r.Highlight(...ranges))
        r.reg.set(CURRENT, new r.Highlight(ranges[index]))
      } else clearPaint()
    }
    const cur = ranges[index]
    if (cur && surfaceRef.current) scrollIntoSurface(cur, surfaceRef.current)
  }, [ranges, index, surfaceRef])

  useEffect(() => clearPaint, [])

  const step = useCallback(
    (d: 1 | -1) => {
      if (!ranges.length) return
      setIndex((i) => (i + d + ranges.length) % ranges.length)
    },
    [ranges.length],
  )

  const close = useCallback(() => {
    clearPaint()
    onClose(ranges[index] ?? null)
  }, [onClose, ranges, index])

  /** Type `text` over `range` in the page, the way a person would (undoable, saved). */
  const typeOver = (range: Range, text: string): boolean => {
    const surface = surfaceRef.current
    if (!surface) return false
    surface.focus({ preventScroll: true })
    const sel = window.getSelection()
    if (!sel) return false
    sel.removeAllRanges()
    sel.addRange(range)
    const ok = text ? document.execCommand("insertText", false, text) : document.execCommand("delete")
    if (!ok) {
      range.deleteContents()
      if (text) range.insertNode(document.createTextNode(text))
      surface.dispatchEvent(new Event("input", { bubbles: true }))
    }
    return true
  }

  const replaceOne = () => {
    const cur = ranges[index]
    if (!cur || !canReplace) return
    typeOver(cur, replaceWith)
    // The page re-finds on the mutation; the same index is now the next match.
    setSaid("Replaced 1")
    replaceRef.current?.focus()
  }

  const replaceAll = () => {
    if (!ranges.length || !canReplace) return
    const n = ranges.length
    // Last to first, so an earlier match's offsets never move under it.
    for (const r of [...ranges].reverse()) typeOver(r, replaceWith)
    setSaid(`Replaced ${n}`)
    replaceRef.current?.focus()
  }

  // Cmd/Ctrl+G and Shift+Cmd/Ctrl+G step from anywhere while the bar is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") {
        e.preventDefault()
        step(e.shiftKey ? -1 : 1)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [step])

  const count = query ? (ranges.length ? `${index + 1} of ${ranges.length}` : "0 of 0") : ""
  const onEsc = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault()
      close()
    }
  }

  return (
    <div
      className={replaceOn ? "docs-find is-replace" : "docs-find"}
      role="search"
      aria-label="Find in document"
      onMouseDown={(e) => {
        // Keys keep focus in the box; the page selection is not taken.
        if ((e.target as HTMLElement).closest("button")) e.preventDefault()
      }}
    >
      <style>{PAINT_CSS}</style>
      <div className="docs-find-row">
        <span className={query && !ranges.length ? "docs-find-well is-none" : "docs-find-well"}>
          <input
            ref={inputRef}
            className="docs-find-input"
            value={query}
            placeholder="Find in document"
            aria-label="Find in document"
            data-text-mirror="off"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                step(e.shiftKey ? -1 : 1)
              } else onEsc(e)
            }}
          />
          <span className="docs-find-count" aria-live="polite">
            {count}
          </span>
        </span>
        <button
          type="button"
          className="docs-find-key docs-find-case"
          aria-pressed={matchCase}
          title="Match case"
          onClick={() => setMatchCase((on) => !on)}
        >
          Aa
        </button>
        <button type="button" className="docs-find-key" title="Previous (Shift+Enter)" aria-label="Previous match" disabled={!ranges.length} onClick={() => step(-1)}>
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button type="button" className="docs-find-key" title="Next (Enter)" aria-label="Next match" disabled={!ranges.length} onClick={() => step(1)}>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        {canReplace ? (
          <button
            type="button"
            className="docs-find-key"
            aria-pressed={replaceOn}
            aria-expanded={replaceOn}
            title="Find and replace (Shift+Cmd+H)"
            aria-label="Find and replace"
            onClick={() => {
              setReplaceOn((on) => !on)
              requestAnimationFrame(() => (replaceOn ? inputRef : replaceRef).current?.focus())
            }}
          >
            <Replace className="h-3.5 w-3.5" />
          </button>
        ) : null}
        <button type="button" className="docs-find-key" title="Close (Esc)" aria-label="Close find" onClick={close}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {replaceOn ? (
        <div className="docs-find-row">
          <span className="docs-find-well">
            <input
              ref={replaceRef}
              className="docs-find-input"
              value={replaceWith}
              placeholder="Replace with"
              aria-label="Replace with"
              data-text-mirror="off"
              spellCheck={false}
              onChange={(e) => setReplaceWith(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  if (e.metaKey || e.ctrlKey) replaceAll()
                  else replaceOne()
                } else onEsc(e)
              }}
            />
            <span className="docs-find-count">{said}</span>
          </span>
          <button type="button" className="docs-find-key is-word" disabled={!ranges.length} title="Replace this match (Enter)" onClick={replaceOne}>
            Replace
          </button>
          <button type="button" className="docs-find-key is-word" disabled={!ranges.length} title="Replace every match (Cmd+Enter)" onClick={replaceAll}>
            All
          </button>
        </div>
      ) : null}
    </div>
  )
}
