/**
 * components/Docs/TopicRail.tsx — Links, backlinks, and near pages for the open document
 *
 * From and Unlinked follow Obsidian's backlinks pane: a page chip per source,
 * and with **Context** on, the paragraphs that hold the mention. An unlinked
 * row has a **Link** key that turns the plain words in that page into a link
 * to this one (`onLinkMentionIn`).
 */
"use client"

import { useMemo, useState, type ReactNode } from "react"
import type { DocText, MentionContext, TopicGraph } from "@/lib/doc-topics"
import { backlinkContexts, linksOut, unlinkedContexts } from "@/lib/doc-topics"
import { headingsInHtml, plainTitleMentions, tagsInHtml } from "@/lib/doc-wiki"
import "./doc-graph.css"

export function TopicRail({
  docs,
  graph,
  docId,
  onOpen,
  onCreate,
  onHeading,
  onLinkMentions,
  onLinkMentionIn,
  onTag,
}: {
  docs: readonly DocText[]
  graph: TopicGraph
  docId: string
  onOpen: (id: string) => void
  onCreate: (title: string) => void
  onHeading?: (heading: string) => void
  onLinkMentions?: () => void
  /** Link the plain mentions of this page inside page `id`. */
  onLinkMentionIn?: (id: string) => void
  onTag?: (tag: string) => void
}) {
  const [context, setContext] = useState(false)
  const self = docs.find((doc) => doc.id === docId)
  const headings = self ? headingsInHtml(self.html) : []
  const mentions = self
    ? plainTitleMentions(self.html, docs.map((doc) => doc.title), self.title)
    : []
  const unlinked = useMemo(() => unlinkedContexts(docs, docId), [docs, docId])
  const backCtx = useMemo(() => (context ? backlinkContexts(docs, docId) : []), [context, docs, docId])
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
        {context ? (
          <ContextList items={backCtx} onOpen={onOpen} />
        ) : (
          back.map((item) => (
            <button key={item.id} type="button" className="docs-rail-chip" data-no95 onClick={() => onOpen(item.id)}>
              {item.title}
            </button>
          ))
        )}
        <ContextKey on={context} onToggle={() => setContext((on) => !on)} />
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
        {context ? (
          <ContextList items={unlinked} onOpen={onOpen} onLink={onLinkMentionIn} />
        ) : (
          unlinked.map((item) => (
            <span key={item.id} className="docs-rail-pair">
              <button type="button" className="docs-rail-chip is-name" data-no95 onClick={() => onOpen(item.id)}>
                {item.title}
              </button>
              {onLinkMentionIn ? (
                <button
                  type="button"
                  className="docs-rail-chip docs-rail-link"
                  data-no95
                  title={`Link the plain mentions in “${item.title}”`}
                  onClick={() => onLinkMentionIn(item.id)}
                >
                  Link
                </button>
              ) : null}
            </span>
          ))
        )}
        {back.length === 0 ? <ContextKey on={context} onToggle={() => setContext((on) => !on)} /> : null}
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

function ContextKey({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="docs-rail-chip docs-rail-toggle"
      data-no95
      aria-pressed={on}
      title={on ? "Show page names only" : "Show the paragraphs that hold each mention"}
      onClick={onToggle}
    >
      Context
    </button>
  )
}

function ContextList({
  items,
  onOpen,
  onLink,
}: {
  items: readonly MentionContext[]
  onOpen: (id: string) => void
  onLink?: (id: string) => void
}) {
  return (
    <ul className="docs-rail-context">
      {items.map((item) => (
        <li key={item.id}>
          <div className="docs-rail-context-head">
            <button type="button" className="docs-rail-chip" data-no95 onClick={() => onOpen(item.id)}>
              {item.title}
            </button>
            <span className="docs-rail-count">{item.count === 1 ? "1 place" : `${item.count} places`}</span>
            {onLink ? (
              <button type="button" className="docs-rail-chip docs-rail-link" data-no95 onClick={() => onLink(item.id)}>
                Link
              </button>
            ) : null}
          </div>
          {item.snippets.map((text, i) => (
            <p key={i} className="docs-rail-snippet">
              {text}
            </p>
          ))}
        </li>
      ))}
    </ul>
  )
}
