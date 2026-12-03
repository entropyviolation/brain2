/**
 * components/Docs/TopicRail.tsx — Links, backlinks, and near pages for the open document
 */
"use client"

import type { ReactNode } from "react"
import type { DocText, TopicGraph } from "@/lib/doc-topics"
import { linksOut } from "@/lib/doc-topics"
import { headingsInHtml, plainTitleMentions, tagsInHtml, unlinkedMentions } from "@/lib/doc-wiki"

export function TopicRail({
  docs,
  graph,
  docId,
  onOpen,
  onCreate,
  onHeading,
  onLinkMentions,
  onTag,
}: {
  docs: readonly DocText[]
  graph: TopicGraph
  docId: string
  onOpen: (id: string) => void
  onCreate: (title: string) => void
  onHeading?: (heading: string) => void
  onLinkMentions?: () => void
  onTag?: (tag: string) => void
}) {
  const self = docs.find((doc) => doc.id === docId)
  const headings = self ? headingsInHtml(self.html) : []
  const mentions = self
    ? plainTitleMentions(self.html, docs.map((doc) => doc.title), self.title)
    : []
  const unlinked = unlinkedMentions(docs, docId)
  const tags = self ? tagsInHtml(self.html) : []
  const out = linksOut(docs, docId)
  const back = graph.links
    .filter((link) => link.to === docId)
    .map((link) => ({ id: link.from, title: docs.find((d) => d.id === link.from)?.title?.trim() || "Untitled document" }))
  const near = graph.near.filter((n) => n.a === docId || n.b === docId)
    .map((n) => {
      const id = n.a === docId ? n.b : n.a
      return { id, title: docs.find((d) => d.id === id)?.title?.trim() || "Untitled document" }
    })
  if (out.length + back.length + near.length + headings.length + mentions.length + unlinked.length + tags.length === 0) return null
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
      <Rail label="Outline" empty={headings.length === 0}>
        {headings.map((heading, index) => (
          <button
            key={`${heading.level}-${heading.text}-${index}`}
            type="button"
            className="docs-rail-chip"
            data-no95
            style={{ marginLeft: Math.max(0, heading.level - 1) * 8 }}
            onClick={() => onHeading?.(heading.text)}
          >
            {heading.text}
          </button>
        ))}
      </Rail>
      <Rail label="Mentions" empty={mentions.length === 0}>
        {mentions.map((title) => (
          <button key={title} type="button" className="docs-rail-chip" data-no95 onClick={() => onCreate(title)}>
            {title}
          </button>
        ))}
        {onLinkMentions ? (
          <button type="button" className="docs-rail-chip is-name" data-no95 onClick={onLinkMentions}>
            Link
          </button>
        ) : null}
      </Rail>
      <Rail label="Unlinked" empty={unlinked.length === 0}>
        {unlinked.map((item) => (
          <button key={item.id} type="button" className="docs-rail-chip is-name" data-no95 onClick={() => onOpen(item.id)}>
            {item.title}
          </button>
        ))}
      </Rail>
      <Rail label="Tags" empty={tags.length === 0}>
        {tags.map((tag) => (
          <button key={tag} type="button" className="docs-rail-chip" data-no95 onClick={() => onTag?.(tag)}>
            {`#${tag}`}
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
