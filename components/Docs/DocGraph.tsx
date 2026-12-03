/**
 * components/Docs/DocGraph.tsx — Docs as a graph of topic names
 *
 * A filled orb is a document. A hollow ring is a `[[name]]` with no page yet.
 * A solid edge is a link someone wrote. A dashed edge is a near neighbor from
 * the term index. Positions settle from a fixed circle, so the same vault
 * draws the same picture.
 */
"use client"

import { useMemo, useState } from "react"
import { orbFor } from "@/components/Icons"
import type { TopicGraph } from "@/lib/doc-topics"

function layout(graph: TopicGraph): Map<string, { x: number; y: number }> {
  const ids = graph.nodes.map((n) => n.id)
  const pos = new Map<string, { x: number; y: number }>()
  const n = Math.max(ids.length, 1)
  ids.forEach((id, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2
    const ring = n > 28 ? 30 + (i % 3) * 6 : 36
    pos.set(id, { x: 50 + Math.cos(a) * ring, y: 50 + Math.sin(a) * ring * 0.92 })
  })
  const edges = [
    ...graph.links.map((l) => [l.from, l.to] as const),
    ...graph.near.map((l) => [l.a, l.b] as const),
  ]
  for (let iter = 0; iter < 36; iter++) {
    const disp = new Map(ids.map((id) => [id, { x: 0, y: 0 }]))
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = pos.get(ids[i]!)!
        const b = pos.get(ids[j]!)!
        let dx = a.x - b.x
        let dy = a.y - b.y
        const d2 = dx * dx + dy * dy || 0.2
        const f = 22 / d2
        dx *= f
        dy *= f
        disp.get(ids[i]!)!.x += dx
        disp.get(ids[i]!)!.y += dy
        disp.get(ids[j]!)!.x -= dx
        disp.get(ids[j]!)!.y -= dy
      }
    }
    for (const [from, to] of edges) {
      const a = pos.get(from)
      const b = pos.get(to)
      if (!a || !b) continue
      const dx = (b.x - a.x) * 0.045
      const dy = (b.y - a.y) * 0.045
      disp.get(from)!.x += dx
      disp.get(from)!.y += dy
      disp.get(to)!.x -= dx
      disp.get(to)!.y -= dy
    }
    for (const id of ids) {
      const p = pos.get(id)!
      const d = disp.get(id)!
      p.x = Math.max(8, Math.min(92, p.x + d.x * 0.12))
      p.y = Math.max(10, Math.min(90, p.y + d.y * 0.12))
    }
  }
  return pos
}

export function DocGraph({
  graph,
  focusId,
  onOpen,
  onCreate,
}: {
  graph: TopicGraph
  focusId?: string | null
  onOpen: (id: string) => void
  onCreate: (title: string) => void
}) {
  const pos = useMemo(() => layout(graph), [graph])
  const [hover, setHover] = useState<string | null>(null)
  const active = hover ?? focusId ?? null
  const caption = graph.nodes.find((n) => n.id === active)

  if (graph.nodes.length === 0) {
    return <p className="docs-graph-empty">No documents.</p>
  }

  return (
    <div className="docs-graph">
      <svg className="docs-graph-svg" viewBox="0 0 100 100" role="img" aria-label="Document graph">
        {graph.near.map((e) => {
          const a = pos.get(e.a)
          const b = pos.get(e.b)
          if (!a || !b) return null
          return <line key={`n-${e.a}-${e.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="docs-graph-near" />
        })}
        {graph.links.map((e) => {
          const a = pos.get(e.from)
          const b = pos.get(e.to)
          if (!a || !b) return null
          return <line key={`l-${e.from}-${e.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="docs-graph-link" />
        })}
      </svg>
      {graph.nodes.map((node) => {
        const p = pos.get(node.id)
        if (!p) return null
        const on = node.id === active
        return (
          <button
            key={node.id}
            type="button"
            className={node.kind === "doc" ? "docs-graph-node" : "docs-graph-node is-name"}
            style={{ left: `${p.x}%`, top: `${p.y}%` }}
            data-no95
            aria-label={node.title}
            aria-pressed={on}
            onMouseEnter={() => setHover(node.id)}
            onMouseLeave={() => setHover((id) => (id === node.id ? null : id))}
            onFocus={() => setHover(node.id)}
            onBlur={() => setHover((id) => (id === node.id ? null : id))}
            onClick={() => (node.kind === "doc" ? onOpen(node.id) : onCreate(node.title))}
          >
            {node.kind === "doc" ? <img src={orbFor(node.id)} alt="" width={22} height={22} /> : <span className="docs-graph-ring" />}
          </button>
        )
      })}
      <p className="docs-graph-caption">{caption ? caption.title : "Solid line, a link. Dashed line, near in words."}</p>
    </div>
  )
}
