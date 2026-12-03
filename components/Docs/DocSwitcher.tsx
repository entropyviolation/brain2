/**
 * components/Docs/DocSwitcher.tsx — Open a page by name, or create it
 *
 * Cmd/Ctrl+O. A name with no page yet is still a choice: Enter creates it.
 */
"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"

export function DocSwitcher({
  open,
  docs,
  onOpen,
  onCreate,
  onClose,
}: {
  open: boolean
  docs: readonly { id: string; title: string }[]
  onOpen: (id: string) => void
  onCreate: (title: string) => void
  onClose: () => void
}) {
  const titleId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const [hi, setHi] = useState(0)

  useEffect(() => {
    if (!open) return
    setQuery("")
    setHi(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  const q = query.trim().toLowerCase()
  const picks = useMemo(() => {
    const seen = new Set<string>()
    const out: { id: string; title: string }[] = []
    for (const doc of docs) {
      const title = doc.title.trim() || "Untitled document"
      const key = title.toLowerCase()
      if (seen.has(key)) continue
      if (q && !key.includes(q)) continue
      seen.add(key)
      out.push({ id: doc.id, title })
      if (out.length >= 12) break
    }
    return out
  }, [docs, q])
  const exact = picks.some((doc) => doc.title.toLowerCase() === q)
  const showCreate = Boolean(q) && !exact
  const count = picks.length + (showCreate ? 1 : 0)

  useEffect(() => {
    setHi(0)
  }, [query])

  if (!open) return null

  const choose = (index: number) => {
    if (showCreate && index === picks.length) {
      onCreate(query.trim())
      return
    }
    const doc = picks[index]
    if (doc) onOpen(doc.id)
  }

  return (
    <div className="docs-link-overlay" onMouseDown={onClose}>
      <div
        className="docs-link-dialog docs-switcher"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="docs-link-title" id={titleId}>
          Open
        </div>
        <div className="docs-link-body">
          <input
            ref={inputRef}
            className="docs-field"
            value={query}
            aria-label="Document title"
            placeholder="Document title"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault()
                onClose()
                return
              }
              if (count === 0) return
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                setHi((index) => (e.key === "ArrowDown" ? (index + 1) % count : (index + count - 1) % count))
                return
              }
              if (e.key === "Enter") {
                e.preventDefault()
                choose(hi)
              }
            }}
          />
          <div className="docs-switcher-list" role="listbox">
            {picks.map((doc, index) => (
              <button
                key={doc.id}
                type="button"
                role="option"
                aria-selected={hi === index}
                className="docs-wiki-row"
                onMouseEnter={() => setHi(index)}
                onClick={() => choose(index)}
              >
                {doc.title}
              </button>
            ))}
            {showCreate ? (
              <button
                type="button"
                role="option"
                aria-selected={hi === picks.length}
                className="docs-wiki-row is-new"
                onMouseEnter={() => setHi(picks.length)}
                onClick={() => choose(picks.length)}
              >
                {`Create "${query.trim()}"`}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
