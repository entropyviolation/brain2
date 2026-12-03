/**
 * components/Docs/TopicRail.tsx — Links, backlinks, and near pages for the open document
 */
"use client"

import type { ReactNode } from "react"
import type { DocText, TopicGraph } from "@/lib/doc-topics"
import { linksOut } from "@/lib/doc-topics"

export function TopicRail({
  docs,
  graph,
  docId,
  onOpen,
  onCreate,
}: {
  docs: readonly DocText[]
  graph: TopicGraph
  docId: string
  onOpen: (id: string) => void
  onCreate: (title: string) => void
}) {
  const out = linksOut(docs, docId)
  const back = graph.links
    .filter((link) => link.to === docId)
    .map((link) => ({ id: link.from, title: docs.find((d) => d.id === link.from)?.title?.trim() || "Untitled document" }))
  const near = graph.near.filter((n) => n.a === docId || n.b === docId)
    .map((n) => {
      const id = n.a === docId ? n.b : n.a
      return { id, title: docs.find((d) => d.id === id)?.title?.trim() || "Untitled document" }
    })
  if (out.length + back.length + near.length === 0) return null
  return (
    <div className="docs-rail" aria-label="Topics">
      <Rail label="Links" empty={out.length === 0}>
        {out.map((item) => (
          <button
            key={`${item.id ?? "new"}-${item.title}`}
            type="button"
            className={item.id ? "docs-rail-chip" : "docs-rail-chip is-name"}
            data-no95
            onClick={() => (item.id ? onOpen(item.id) : onCreate(item.title))}
          >
            {item.title}
          </button>
        ))}
      </Rail>
      <Rail label="From" empty={back.length === 0}>
        {back.map((item) => (
          <button key={item.id} type="button" className="docs-rail-chip" data-no95 onClick={() => onOpen(item.id)}>
            {item.title}
          </button>
        ))}
      </Rail>
      <Rail label="Near" empty={near.length === 0}>
        {near.map((item) => (
          <button key={item.id} type="button" className="docs-rail-chip" data-no95 onClick={() => onOpen(item.id)}>
            {item.title}
          </button>
        ))}
      </Rail>
    </div>
  )
}

function Rail({ label, empty, children }: { label: string; empty: boolean; children: ReactNode }) {
  if (empty) return null
  return (
    <div className="docs-rail-row">
      <span className="docs-rail-label">{label}</span>
      <div className="docs-rail-chips">{children}</div>
    </div>
  )
}
