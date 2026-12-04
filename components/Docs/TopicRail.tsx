/**
 * components/Docs/TopicRail.tsx — Links, backlinks, and near pages for the open document
 *
 * From and Unlinked follow Obsidian's backlinks pane: a page chip per source,
 * and with **Context** on, the paragraphs that hold the mention. An unlinked
 * row has a **Link** key that turns the plain words in that page into a link
 * to this one (`onLinkMentionIn`).
 *
 * The whole rail folds behind one **Connections** key, and each row folds
 * behind its own label key. Both are kept per device (`brain2-docs-rail`).
 *
 * The **Topics** row is extracted, not typed: the topics this page's own words
 * make (`pageTopics`, the Network face's reading cut to one page). A topic key
 * finds its top word in the page.
 */
"use client"

import { createContext, useContext, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import type { DocText, MentionContext, TopicGraph } from "@/lib/doc-topics"
import { backlinkContexts, linksOut, unlinkedContexts } from "@/lib/doc-topics"
import { headingsInHtml, plainTitleMentions, tagsInHtml } from "@/lib/doc-wiki"
import { pageTopics } from "@/lib/text-network/page-topics"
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
  onFind,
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
  /** Find a word in the open page (a topic key). */
  onFind?: (word: string) => void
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
  // Extracted topics read the page a beat behind the keys, so typing stays quick.
  const topicHtml = useDeferredValue(self?.html ?? "")
  const topics = useMemo(() => pageTopics(topicHtml, { exclude: readNetworkHidden() }), [topicHtml])
  const out = linksOut(docs, docId)
  const back = graph.links
    .filter((link) => link.to === docId)
    .map((link) => ({ id: link.from, title: docs.find((d) => d.id === link.from)?.title?.trim() || "Untitled document" }))
  const near = graph.near.filter((n) => n.a === docId || n.b === docId)
    .map((n) => {
      const id = n.a === docId ? n.b : n.a
      return { id, title: docs.find((d) => d.id === id)?.title?.trim() || "Untitled document" }
    })
  const fold = useRailFold()
  const total = topics.length + out.length + back.length + near.length + headings.length + mentions.length + unlinked.length + tags.length
  if (total === 0) return null
  const counts: [string, number][] = [
    ["topics", topics.length],
    ["links", out.length],
    ["from", back.length],
    ["near", near.length],
    ["outline", headings.length],
    ["mentions", mentions.length],
    ["unlinked", unlinked.length],
    ["tags", tags.length],
  ]
  const summary = counts.filter(([, n]) => n > 0).map(([name, n]) => `${n} ${name}`).join(" · ")
  return (
    <div className={fold.state.closed ? "docs-rail is-closed" : "docs-rail"} aria-label="Connections">
      <div className="docs-rail-head">
        <button
          type="button"
          className="docs-rail-chip docs-rail-fold"
          data-no95
          aria-expanded={!fold.state.closed}
          title={
            fold.state.closed
              ? "Show this page's extracted topics, links, backlinks and near pages"
              : "Hide the connections rail"
          }
          onClick={fold.toggleAll}
        >
          {fold.state.closed ? <ChevronRight className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
          Connections
        </button>
        {fold.state.closed ? <span className="docs-rail-summary">{summary}</span> : null}
      </div>
      {fold.state.closed ? null : (
      <RailFold.Provider value={fold}>
      <Rail label="Topics" empty={topics.length === 0} hint="Extracted from this page's own words: clusters of words that sit together (the Network reading)">
        {topics.map((topic) => (
          <button
            key={topic.id}
            type="button"
            className="docs-rail-chip docs-rail-topic"
            data-no95
            title={`${topic.label}: ${Math.round(topic.influence * 100)}% of the page's meaning runs through it. Find "${topic.words[0]}" in the page.`}
            onClick={() => onFind?.(topic.words[0]!)}
          >
            {topic.label}
            <span className="docs-rail-share">{Math.round(topic.influence * 100)}%</span>
          </button>
        ))}
      </Rail>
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
                  className="docs-rail-chip docs-rail-link is-mod"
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
      </RailFold.Provider>
      )}
    </div>
  )
}

const RAIL_KEY = "brain2-docs-rail"
/** Words hidden in the Network face (`TextNetwork.tsx`) stay out of the rail's topics too. */
const NETWORK_HIDDEN_KEY = "brain2-text-network-hidden"

function readNetworkHidden(): string[] {
  if (typeof window === "undefined") return []
  try {
    const v = JSON.parse(window.localStorage.getItem(NETWORK_HIDDEN_KEY) || "[]")
    return Array.isArray(v) ? v.filter((w): w is string => typeof w === "string") : []
  } catch {
    return []
  }
}
type FoldState = { closed: boolean; rows: string[] }

function readFold(): FoldState {
  if (typeof window === "undefined") return { closed: false, rows: [] }
  try {
    const raw = JSON.parse(window.localStorage.getItem(RAIL_KEY) || "{}") as Partial<FoldState>
    return { closed: raw.closed === true, rows: Array.isArray(raw.rows) ? raw.rows.filter((r) => typeof r === "string") : [] }
  } catch {
    return { closed: false, rows: [] }
  }
}

/** Fold state for the rail and each row, kept per device. */
function useRailFold() {
  const [state, setState] = useState<FoldState>({ closed: false, rows: [] })
  useEffect(() => setState(readFold()), [])
  const save = (next: FoldState) => {
    setState(next)
    try {
      window.localStorage.setItem(RAIL_KEY, JSON.stringify(next))
    } catch {
      /* private mode: fold for this visit only */
    }
  }
  return {
    state,
    toggleAll: () => save({ ...state, closed: !state.closed }),
    toggleRow: (label: string) =>
      save({ ...state, rows: state.rows.includes(label) ? state.rows.filter((r) => r !== label) : [...state.rows, label] }),
  }
}

const RailFold = createContext<ReturnType<typeof useRailFold> | null>(null)

function Rail({ label, empty, hint, children }: { label: string; empty: boolean; hint?: string; children: ReactNode }) {
  const fold = useContext(RailFold)
  if (empty) return null
  const folded = fold?.state.rows.includes(label) ?? false
  return (
    <div className={folded ? "docs-rail-row is-folded" : "docs-rail-row"}>
      <button
        type="button"
        className="docs-rail-chip docs-rail-label"
        data-no95
        aria-expanded={!folded}
        title={`${folded ? "Show" : "Hide"} ${label}${hint ? `. ${hint}` : ""}`}
        onClick={() => fold?.toggleRow(label)}
      >
        {folded ? <ChevronRight className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
        {label}
      </button>
      {folded ? null : <div className="docs-rail-chips">{children}</div>}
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
              <button type="button" className="docs-rail-chip docs-rail-link is-mod" data-no95 onClick={() => onLink(item.id)}>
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
